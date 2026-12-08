import { sql } from "drizzle-orm";
import {
  BANK_PROOF_MAX_BYTES,
  bankProofSchema,
  staffBankProofSchema,
  type BankProof,
  type BankTransferSubmit,
  type PlanId,
  type StaffBankProof,
  type StaffBankProofDecision,
} from "@mushin/contracts";
import { AppError, type TenantContext } from "@mushin/core";
import type { TenantTx } from "@mushin/db";
import type { createCreditEngine } from "./engine";
import type { BillingDeps } from "./deps";
import * as repo from "./repository";
import { isManual, isPaying } from "./subscription-status";

/**
 * Pay by bank transfer (owner, 8 Dec). The customer pays MUSHIN's bank account and sends a photo of the receipt; staff
 * look at it and approve or reject. The amount is the server's shown (PKR) price at submission. Approving gives the plan
 * (a "bank:" subscription that ends at its period end; see applyManualPlan) or the top-up credits, records the payment
 * once, and the customer is told by the payment and plan notifications. Nothing here reaches the payment provider.
 */
type ImageType = "image/jpeg" | "image/png" | "image/webp";
const BILLING_ROLES = new Set<TenantContext["role"]>(["owner", "admin"]);

/** The image's real type from its first bytes; null for anything else (HTML, SVG, PDF, executables...). */
export function sniffImage(b: Uint8Array): ImageType | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, j) => b[i + j] === x);
  if (b.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (b.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (b.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

type ProofRow = {
  id: string; kind: "subscription" | "topup"; plan_id: string | null; plan_name: string | null; billing_interval: "month" | "year" | null;
  topup_pack_id: string | null; pack_credits: number | null; amount_minor: string | number; currency: string; payer_reference: string | null;
  note: string | null; status: "pending" | "approved" | "rejected"; decision_note: string | null; decided_at: Date | string | null; created_at: Date | string;
};
const iso = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString());
const toApi = (r: ProofRow): BankProof =>
  bankProofSchema.parse({
    id: r.id, kind: r.kind, planId: r.plan_id, planName: r.plan_name, interval: r.billing_interval, packId: r.topup_pack_id, packCredits: r.pack_credits,
    amountMinor: Number(r.amount_minor), currency: r.currency, payerReference: r.payer_reference, note: r.note, status: r.status,
    decisionNote: r.decision_note, decidedAt: iso(r.decided_at), createdAt: iso(r.created_at),
  });

export function createBankTransfers(x: {
  deps: BillingDeps;
  engine: ReturnType<typeof createCreditEngine>;
  applyManualPlan: (tx: TenantTx, input: { workspaceId: string; planId: PlanId; months: number; source: "comp" | "bank" }) => Promise<unknown>;
}) {
  const { deps, engine } = x;
  const tenant = (c: TenantContext) => ({ userId: c.userId, workspaceId: c.workspaceId });

  async function submit(ctx: TenantContext, body: BankTransferSubmit): Promise<BankProof> {
    if (!BILLING_ROLES.has(ctx.role)) throw new AppError("FORBIDDEN", "Only the team owner or an admin can manage billing");
    const bytes = Buffer.from(body.imageBase64, "base64");
    if (bytes.length < 1 || bytes.length > BANK_PROOF_MAX_BYTES) throw new AppError("VALIDATION_FAILED", "The receipt photo can be at most 2.5 MB.", { reason: "too_large" });
    const type = sniffImage(bytes);
    if (!type) throw new AppError("VALIDATION_FAILED", "Attach a photo of the receipt (JPG, PNG or WebP).", { reason: "not_an_image" });
    const pendingAlready = () => new AppError("CONFLICT", "A receipt is already waiting for review. We will let you know as soon as it is checked.", { reason: "proof_pending" });
    // Two receipts sent at the same moment: the one-pending-receipt index refuses the second; answer as for the check.
    const raced = (err: unknown) => ((err as { cause?: { code?: string } })?.cause?.code ?? (err as { code?: string })?.code) === "23505" ? pendingAlready() : err;
    return deps.db.withTenant(tenant(ctx), async (tx) => {
      let price: { amountMinor: number; currency: string };
      if (body.kind === "subscription") {
        const plan = body.planId ? await repo.getPlan(tx, body.planId) : null;
        if (!plan || !plan.active || !body.interval) throw new AppError("NOT_FOUND", "That plan is not available");
        if (body.interval === "year" && !(await repo.getSettings(tx)).annualBillingEnabled) {
          throw new AppError("VALIDATION_FAILED", "Annual billing is not available yet. Choose monthly billing.", { reason: "annual_billing_unavailable" });
        }
        // A plan paid by card changes through the card provider; a bank plan on top would charge twice (approval refuses it too).
        const sub = await repo.getSubscription(tx, ctx.workspaceId);
        if (sub && isPaying(sub) && !isManual(sub)) {
          throw new AppError("CONFLICT", "Your plan is paid by card. Change it with Change Plan, or cancel it first and then pay by bank transfer.", { reason: "card_plan_active" });
        }
        price = { amountMinor: body.interval === "year" ? plan.displayYearlyMonthlyMinor * 12 : plan.displayMonthlyMinor, currency: plan.displayCurrency };
      } else {
        // As with card top-ups: credits are bought on a plan, not during the free trial.
        if ((await repo.getSubscription(tx, ctx.workspaceId))?.status === "trialing") {
          throw new AppError("ENTITLEMENT_REQUIRED", "Credit top-ups are available once you choose a plan.", { reason: "trial_topup_blocked" });
        }
        const pack = body.packId ? await repo.getPack(tx, body.packId) : null;
        if (!pack) throw new AppError("NOT_FOUND", "That credit pack is not available");
        price = { amountMinor: pack.displayPriceMinor, currency: pack.displayCurrency };
      }
      const [pending] = await tx.execute<{ id: string }>(sql`select id from wp.payment_proofs where workspace_id = ${ctx.workspaceId} and status = 'pending'`);
      if (pending) throw pendingAlready();
      const [row] = await tx.execute<{ id: string }>(sql`
        insert into wp.payment_proofs (workspace_id, submitted_by, kind, plan_id, billing_interval, topup_pack_id, amount_minor, currency, payer_reference, note, image, image_type)
        values (${ctx.workspaceId}, ${ctx.userId}, ${body.kind}, ${body.kind === "subscription" ? (body.planId ?? null) : null}, ${body.kind === "subscription" ? (body.interval ?? null) : null},
          ${body.kind === "topup" ? (body.packId ?? null) : null}, ${price.amountMinor}, ${price.currency}, ${body.payerReference ?? null}, ${body.note ?? null}, ${bytes}, ${type})
        returning id`);
      const [r] = row ? await tx.execute<ProofRow>(sql`${PROOF_SELECT} where p.id = ${row.id}`) : [];
      if (!r) throw new Error("bank transfer receipt not stored");
      return toApi(r);
    }).catch((err: unknown) => { throw raced(err); });
  }

  async function listMine(ctx: TenantContext): Promise<BankProof[]> {
    // Payment history is billing data: owner or admin only, as for the ledger and invoices.
    if (!BILLING_ROLES.has(ctx.role)) throw new AppError("FORBIDDEN", "Only the team owner or an admin can manage billing");
    const rows = await deps.db.withTenant(tenant(ctx), (tx) => tx.execute<ProofRow>(sql`${PROOF_SELECT} where p.workspace_id = ${ctx.workspaceId} order by p.created_at desc limit 20`));
    return [...rows].map(toApi);
  }

  async function staffList(status: "pending" | "approved" | "rejected" | null): Promise<StaffBankProof[]> {
    const [row] = await deps.db.withSystem((tx) => tx.execute<{ v: unknown }>(sql`select platform.staff_payment_proofs(${status}, 200) v`));
    return staffBankProofSchema.array().parse(row?.v ?? []);
  }

  async function staffImage(id: string): Promise<{ workspaceId: string; bytes: Buffer; type: string }> {
    const [r] = await deps.db.withSystem((tx) => tx.execute<{ workspace_id: string; image: Buffer; image_type: string }>(sql`select * from platform.staff_payment_proof_image(${id})`));
    if (!r) throw new AppError("NOT_FOUND", "Receipt not found");
    return { workspaceId: r.workspace_id, bytes: Buffer.from(r.image), type: r.image_type };
  }

  /** Approve (gives the plan or credits and records the payment) or reject (the customer is told why). Once only. */
  async function decide(id: string, staffId: string, d: StaffBankProofDecision): Promise<{ workspaceId: string; status: "approved" | "rejected" }> {
    const [w] = await deps.db.withSystem((tx) => tx.execute<{ workspace_id: string }>(sql`select workspace_id from platform.staff_payment_proof_image(${id})`));
    if (!w) throw new AppError("NOT_FOUND", "Receipt not found");
    const ws = w.workspace_id;
    await deps.db.withWorkspace(ws, async (tx) => {
      const [p] = await tx.execute<{ status: string; kind: "subscription" | "topup"; plan_id: PlanId | null; billing_interval: "month" | "year" | null; topup_pack_id: string | null; amount_minor: string | number; currency: string }>(
        sql`select status, kind, plan_id, billing_interval, topup_pack_id, amount_minor, currency from wp.payment_proofs where id = ${id} and workspace_id = ${ws} for update`,
      );
      if (!p) throw new AppError("NOT_FOUND", "Receipt not found");
      if (p.status !== "pending") throw new AppError("CONFLICT", `This receipt was already ${p.status}.`);
      if (d.decision === "reject") {
        await tx.execute(sql`update wp.payment_proofs set status = 'rejected', decided_by_staff_id = ${staffId}, decided_at = now(), decision_note = ${d.note} where id = ${id}`);
        await tx.execute(sql`select platform.notify_account(${ws}, 'bank_transfer_rejected', 'Your bank transfer receipt was not accepted', ${d.note.slice(0, 900)}, '#/dashboard/billing', ${`payproof-rejected:${id}`})`);
        return;
      }
      const paymentId = await repo.insertPayment(tx, {
        workspaceId: ws, paddleTransactionId: `bank:${id}`, kind: p.kind, amountMinor: Number(p.amount_minor), currency: p.currency, status: "completed", invoiceUrl: null, checkoutId: null,
      });
      if (!paymentId) throw new AppError("CONFLICT", "This receipt was already recorded.");
      if (p.kind === "subscription") {
        if (!p.plan_id || !p.billing_interval) throw new AppError("CONFLICT", "This receipt names no plan.");
        await x.applyManualPlan(tx, { workspaceId: ws, planId: p.plan_id, months: p.billing_interval === "year" ? 12 : 1, source: "bank" });
      } else {
        const pack = p.topup_pack_id ? await repo.getPack(tx, p.topup_pack_id) : null;
        if (!pack) throw new AppError("NOT_FOUND", "That credit pack is no longer available");
        await engine.grant(tx, ws, { source: "topup", amount: pack.credits, expiresAt: null, sourceRef: `bank:${id}`, paymentId, note: "Credit top-up (bank transfer)" });
      }
      await tx.execute(sql`update wp.payment_proofs set status = 'approved', decided_by_staff_id = ${staffId}, decided_at = now(), decision_note = ${d.note ?? null}, payment_id = ${paymentId} where id = ${id}`);
    });
    await deps.cache.invalidate(ws);
    return { workspaceId: ws, status: d.decision === "approve" ? "approved" : "rejected" };
  }

  return { submit, listMine, staffList, staffImage, decide };
}
export type BankTransfers = ReturnType<typeof createBankTransfers>;

const PROOF_SELECT = sql`
  select p.id, p.kind, p.plan_id, pl.name plan_name, p.billing_interval, p.topup_pack_id, tp.credits pack_credits, p.amount_minor, p.currency,
    p.payer_reference, p.note, p.status, p.decision_note, p.decided_at, p.created_at
  from wp.payment_proofs p left join platform.plans pl on pl.id = p.plan_id left join platform.topup_packs tp on tp.id = p.topup_pack_id`;
