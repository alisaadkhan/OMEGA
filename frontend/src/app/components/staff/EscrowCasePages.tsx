import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { escrowPolicySchema, staffDisputeListSchema, staffReviewListSchema, type EscrowPolicy, type StaffDisputeList } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { breakdown, DISPUTE_REASONS, percent, rupees, rupeesToMinor } from "../orders/deal-copy";
import { ReasonBox } from "./EscrowPages";
import { Badge, Card, CardTitle, DataTable, Drawer, Empty, PageHeader, Pills, errText, fmtWhen } from "./kit";

/**
 * /_omega_ Disputes, Reviews & Moderation and Marketplace Policy (Stage 3, spec D.5). Resolving a dispute and the policy
 * are the CEO's with two-factor; review moderation is Admin's. Every number still waiting for the founder is flagged.
 */
const ok = z.object({}).passthrough();
const btn = "rounded-xl px-3.5 py-2 text-sm font-bold disabled:opacity-40";
const field = "w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-600/20";

type Dispute = StaffDisputeList["disputes"][number];
function DisputeDrawer({ d, commissionBps, taxBps, onClose }: { d: Dispute; commissionBps: number; taxBps: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [resolution, setResolution] = useState<"full_release" | "full_refund" | "split">("split");
  const [share, setShare] = useState("");
  const [ref, setRef] = useState("");
  const [reason, setReason] = useState("");
  const resolve = useMutation({
    mutationFn: () => adminRequest(`/admin/v1/escrow/disputes/${d.id}/resolve`, ok, { method: "POST", body: { resolution, reason: reason.trim(), ...(resolution === "split" ? { creatorShareMinor: rupeesToMinor(share) ?? 0 } : {}), ...(resolution !== "full_release" ? { refundReference: ref.trim() } : {}) } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin", "escrow"] }); onClose(); },
  });
  const shareMinor = rupeesToMinor(share) ?? 0;
  const split = breakdown(shareMinor, commissionBps, taxBps);
  const validShare = resolution !== "split" || (shareMinor > 0 && shareMinor < d.order.grossMinor);
  const can = reason.trim().length >= 3 && validShare && (resolution === "full_release" || ref.trim().length >= 3) && !resolve.isPending && d.status === "open";
  return (
    <Drawer eyebrow="Dispute" title={d.order.title} sub={`${d.order.brand} → ${d.order.creator} · opened by the ${d.openedBy} ${fmtWhen(d.createdAt)}`} onClose={onClose}>
      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
        <p className="font-semibold text-slate-900">{DISPUTE_REASONS.find(([k]) => k === d.reason)?.[1] ?? d.reason}</p>
        <p className="mt-1 whitespace-pre-wrap text-slate-700">{d.details}</p>
        <p className="mt-2 text-xs text-slate-500">Order total {rupees(d.order.grossMinor)} · creator's full share {rupees(d.order.netMinor)}</p>
      </section>
      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Deliveries</h3>
        {d.evidence.deliverables.length === 0 ? <p className="text-xs text-slate-500">Nothing was delivered.</p> : (
          <ol className="space-y-2">{d.evidence.deliverables.map((x, i) => (
            <li key={i} className="rounded-xl border border-slate-200 p-3"><p className="text-[11px] text-slate-500">{fmtWhen(x.at)}</p><p className="whitespace-pre-wrap">{x.note}</p>
              {x.links.map((l) => <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" className="block break-all text-xs text-[#0E7490] underline">{l}</a>)}</li>
          ))}</ol>
        )}
      </section>
      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Workroom messages (last 50)</h3>
        <ol className="max-h-64 space-y-1.5 overflow-y-auto">{d.evidence.messages.map((m, i) => <li key={i} className="rounded-lg bg-slate-50 px-3 py-2"><span className="font-semibold capitalize">{m.actor}</span> <span className="text-[11px] text-slate-500">{fmtWhen(m.at)}</span><p className="whitespace-pre-wrap">{m.text}</p></li>)}</ol>
      </section>
      {d.status === "open" ? (
        <section className="space-y-3">
          <Pills<"full_release" | "full_refund" | "split"> label="Resolution" value={resolution} onChange={setResolution} options={[{ id: "full_release", label: "Pay the creator" }, { id: "full_refund", label: "Refund the brand" }, { id: "split", label: "Split" }]} />
          {resolution === "split" && (
            <div className="space-y-2">
              <label className="block"><span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Creator's share of the order total (Rs)</span>
                <input value={share} onChange={(e) => setShare(e.target.value)} inputMode="decimal" className={field} placeholder="10,000" /></label>
              {shareMinor > 0 && <p className="text-xs text-slate-700">Creator receives {rupees(split.netMinor)} (commission {rupees(split.commissionMinor)} only on their share{split.taxMinor ? `, tax ${rupees(split.taxMinor)}` : ""}); the brand is refunded {rupees(Math.max(0, d.order.grossMinor - shareMinor))}.</p>}
              {!validShare && share && <p className="text-xs font-semibold text-rose-700">The share must be more than zero and less than the order total.</p>}
            </div>
          )}
          {resolution !== "full_release" && <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={200} placeholder="Refund transfer reference (send it first)" aria-label="Refund transfer reference" className={field} />}
          <ReasonBox value={reason} onChange={setReason} placeholder="What you decided and why, from the brief, deliveries and messages" label="Decision (shown to both sides, kept in the audit log)" />
          {resolve.error && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(resolve.error)}</p>}
          <div className="flex justify-end"><button type="button" disabled={!can} onClick={() => resolve.mutate()} className={`${btn} bg-[#0E7490] text-white hover:bg-[#155e75]`}>Resolve dispute</button></div>
        </section>
      ) : <p className="rounded-xl bg-slate-50 p-3 text-sm">Resolved: {d.resolution?.replace(/_/g, " ")}{d.creatorShareMinor ? ` (creator share ${rupees(d.creatorShareMinor)})` : ""}.</p>}
    </Drawer>
  );
}

export function EscrowDisputesPage() {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [open, setOpen] = useState<Dispute | null>(null);
  const q = useQuery({ queryKey: ["admin", "escrow", "disputes", status], queryFn: () => adminRequest(`/admin/v1/escrow/disputes?status=${status}`, staffDisputeListSchema), refetchInterval: 60_000 });
  const policy = useQuery({ queryKey: ["admin", "escrow", "policy"], queryFn: () => adminRequest("/admin/v1/escrow/policy", escrowPolicySchema) });
  const list = q.data?.disputes ?? [];
  return (
    <div>
      <PageHeader eyebrow="Marketplace" title="Disputes" sub="Funds stay held until you decide: pay the creator, refund the brand, or split it. Read the brief, the deliveries and the messages first." />
      <Card label="Disputes">
        <CardTitle title="Disputes" right={<Pills<"open" | "resolved"> label="Dispute status" value={status} onChange={setStatus} options={[{ id: "open", label: "Open" }, { id: "resolved", label: "Resolved" }]} />} />
        {q.isError ? <p className="p-4 text-sm text-rose-700">{errText(q.error)}</p> : list.length === 0 ? <Empty title="No disputes" /> : (
          <DataTable head={["Order", "Brand → creator", "Total", "Opened by", "Opened"]} minWidth={720}>
            {list.map((d) => (
              <tr key={d.id} onClick={() => setOpen(d)} onKeyDown={(e) => e.key === "Enter" && setOpen(d)} tabIndex={0} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 focus:bg-cyan-50 focus:outline-none">
                <td className="px-4 py-3 font-semibold text-slate-900">{d.order.title}</td>
                <td className="px-4 py-3 text-slate-600">{d.order.brand} → {d.order.creator}</td>
                <td className="px-4 py-3 tabular-nums">{rupees(d.order.grossMinor)}</td>
                <td className="px-4 py-3 capitalize">{d.openedBy}</td>
                <td className="px-4 py-3 text-slate-500 tabular-nums">{fmtWhen(d.createdAt)}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      {open && <DisputeDrawer d={open} commissionBps={policy.data?.commissionBps ?? 0} taxBps={policy.data?.taxBps ?? 0} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function EscrowReviewsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<"visible" | "flagged" | "hidden">("flagged");
  const [direction, setDirection] = useState<"all" | "brand" | "creator">("all");
  const [reason, setReason] = useState<Record<string, string>>({});
  const q = useQuery({ queryKey: ["admin", "escrow", "reviews", status, direction], queryFn: () => adminRequest(`/admin/v1/escrow/reviews?status=${status}&direction=${direction}`, staffReviewListSchema), refetchInterval: 60_000 });
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: "hide" | "show" }) => adminRequest(`/admin/v1/escrow/reviews/${v.id}/decision`, ok, { method: "POST", body: { decision: v.decision, reason: (reason[v.id] ?? "").trim() } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "escrow", "reviews"] }),
  });
  const list = q.data?.reviews ?? [];
  return (
    <div>
      <PageHeader eyebrow="Marketplace" title="Reviews & Moderation" sub="Reviews exist only for completed MUSHIN orders and are never edited, only hidden or shown again. Contact details in them were already hidden and sent to Contact Sharing, where the two-warning rule applies." />
      <Card label="Reviews">
        <CardTitle title="Reviews" right={<div className="flex flex-wrap gap-2"><Pills<"all" | "brand" | "creator"> label="Written by" value={direction} onChange={setDirection} options={[{ id: "all", label: "Both sides" }, { id: "brand", label: "Brand → creator" }, { id: "creator", label: "Creator → brand" }]} /><Pills<"visible" | "flagged" | "hidden"> label="Review status" value={status} onChange={setStatus} options={[{ id: "flagged", label: "Reported" }, { id: "visible", label: "Shown" }, { id: "hidden", label: "Hidden" }]} /></div>} />
        {list.length === 0 ? <Empty title="No reviews" /> : (
          <ul className="divide-y divide-slate-100">{list.map((r) => (
            <li key={r.id} className="space-y-2 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-slate-900">{r.orderTitle}</span><Badge tone="slate">by the {r.by}</Badge><span className="tabular-nums text-amber-700" role="img" aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span><span className="text-xs text-slate-500">{fmtWhen(r.createdAt)}</span></div>
              {r.comment && <p className="whitespace-pre-wrap text-slate-700">{r.comment}</p>}
              {r.reply && <p className="whitespace-pre-wrap border-l-2 border-slate-200 pl-2 text-xs text-slate-600"><span className="font-semibold">Reply:</span> {r.reply}</p>}
              {!r.revealed && <p className="text-xs text-slate-500">Sealed: the other side has not seen it yet.</p>}
              {r.flags.length > 0 && <ul className="text-xs text-rose-700">{r.flags.map((f, i) => <li key={i}>Reported: {f.reason.replace(/_/g, " ")}{f.note ? ` — ${f.note}` : ""} ({fmtWhen(f.at)})</li>)}</ul>}
              {r.moderationReason && <p className="text-xs text-slate-500">Last decision: {r.moderationReason}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <input value={reason[r.id] ?? ""} onChange={(e) => setReason({ ...reason, [r.id]: e.target.value })} maxLength={500} placeholder="Reason (kept in the audit log)" aria-label="Reason" className={`${field} max-w-sm`} />
                <button type="button" disabled={(reason[r.id] ?? "").trim().length < 3 || decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: status === "hidden" ? "show" : "hide" })} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>{status === "hidden" ? "Restore" : "Hide review"}</button>
                {status === "flagged" && <button type="button" disabled={(reason[r.id] ?? "").trim().length < 3 || decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: "show" })} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>Keep shown</button>}
              </div>
            </li>
          ))}</ul>
        )}
        {decide.error && <p className="p-4 text-xs font-semibold text-rose-700" role="alert">{errText(decide.error)}</p>}
      </Card>
    </div>
  );
}

const POLICY_FIELDS: { key: Exclude<keyof EscrowPolicy, "liveMoney" | "refundPolicy" | "paymentMode" | "founderConfirmedAt" | "requiresFounderConfirmation">; label: string; unit: string }[] = [
  { key: "commissionBps", label: "MUSHIN commission", unit: "basis points (1000 = 10%)" },
  { key: "taxBps", label: "Tax withholding", unit: "basis points (0 until the tax review)" },
  { key: "autoReleaseHours", label: "Auto-approve after delivery", unit: "hours (48–168)" },
  { key: "clearanceWindowHours", label: "Clearing before payout", unit: "hours (0–720)" },
  { key: "unclaimedExpiryDays", label: "Hold for an unclaimed creator", unit: "days (1–60)" },
  { key: "payoutCooldownHours", label: "Security wait after a payout method changes", unit: "hours (24–336)" },
];

export function EscrowPolicyPage({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "escrow", "policy"], queryFn: () => adminRequest("/admin/v1/escrow/policy", escrowPolicySchema) });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const done = (p: EscrowPolicy) => { qc.setQueryData(["admin", "escrow", "policy"], p); setDraft({}); setReason(""); };
  const save = useMutation({
    mutationFn: () => adminRequest("/admin/v1/escrow/policy", escrowPolicySchema, { method: "PUT", body: { reason: reason.trim(), ...Object.fromEntries(Object.entries(draft).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)])) } }),
    onSuccess: done,
  });
  const confirm = useMutation({ mutationFn: () => adminRequest("/admin/v1/escrow/policy/confirm", escrowPolicySchema, { method: "POST", body: { reason: reason.trim() } }), onSuccess: done });
  const p = q.data;
  if (!p) return <p className="text-sm text-slate-500" role="status">{q.isError ? errText(q.error) : "Loading the policy…"}</p>;
  const pending = new Set(p.requiresFounderConfirmation);
  return (
    <div>
      <PageHeader eyebrow="Marketplace" title="Marketplace Policy" sub="The numbers every escrow order uses. Each is frozen into an order when it is created, so a change never alters a live order." />
      <p className={`mb-6 rounded-2xl p-4 text-sm font-semibold ${p.liveMoney ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`} role="status">
        Live money is {p.liveMoney ? "ON" : "OFF"}. {p.liveMoney ? "Numbers cannot change while it is on." : "No deposit, payout or refund can happen. Turning it on is a separate founder-approved database step, after the founder confirms the numbers below; no button here does it."}
      </p>
      <Card label="Policy numbers">
        <CardTitle title="Policy numbers" sub={p.founderConfirmedAt ? `Founder confirmed ${fmtWhen(p.founderConfirmedAt)}` : "Not confirmed by the founder yet"} />
        <DataTable head={["Setting", "Current", "Status", canEdit ? "New value" : ""]} minWidth={720}>
          {POLICY_FIELDS.map((f) => (
            <tr key={f.key} className="border-t border-slate-100">
              <td className="px-4 py-3"><span className="font-semibold text-slate-900">{f.label}</span><span className="block text-[11px] text-slate-500">{f.unit}</span></td>
              <td className="px-4 py-3 tabular-nums">{p[f.key] === null ? "Not set" : f.key.endsWith("Bps") ? `${percent(p[f.key] ?? 0)} (${p[f.key]})` : p[f.key]}</td>
              <td className="px-4 py-3">{pending.has(f.key) ? <Badge tone="amber">REQUIRES_FOUNDER_CONFIRMATION</Badge> : <Badge tone="emerald">Confirmed</Badge>}</td>
              <td className="px-4 py-3">{canEdit && !p.liveMoney && <input value={draft[f.key] ?? ""} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value.replace(/[^0-9]/g, "") })} inputMode="numeric" aria-label={`New ${f.label}`} className={`${field} w-28`} />}</td>
            </tr>
          ))}
          <tr className="border-t border-slate-100"><td className="px-4 py-3 font-semibold text-slate-900">Refund rule</td><td className="px-4 py-3">Full refund before work starts</td><td className="px-4 py-3">{pending.has("refundPolicy") ? <Badge tone="amber">REQUIRES_FOUNDER_CONFIRMATION</Badge> : <Badge tone="emerald">Confirmed</Badge>}</td><td /></tr>
          <tr className="border-t border-slate-100"><td className="px-4 py-3 font-semibold text-slate-900">Payment rail</td><td className="px-4 py-3">Manual bank transfer, verified by staff</td><td className="px-4 py-3"><Badge tone="slate">Only rail available</Badge></td><td /></tr>
        </DataTable>
        {canEdit && !p.liveMoney && (
          <div className="space-y-3 p-4">
            <ReasonBox value={reason} onChange={setReason} placeholder="Why, e.g. Founder decision in the 26 Dec review" />
            {(save.error || confirm.error) && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(save.error ?? confirm.error)}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={reason.trim().length < 3 || Object.values(draft).every((v) => !v.trim()) || save.isPending} onClick={() => save.mutate()} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>Save numbers</button>
              <button type="button" disabled={reason.trim().length < 3 || p.commissionBps === null || confirm.isPending || Object.values(draft).some((v) => v.trim())} onClick={() => confirm.mutate()} className={`${btn} bg-[#0E7490] text-white hover:bg-[#155e75]`}>Founder confirms these numbers</button>
            </div>
            <p className="text-xs text-slate-500">Changing any number clears the founder's confirmation. Confirming does not turn live money on.</p>
          </div>
        )}
      </Card>
    </div>
  );
}
