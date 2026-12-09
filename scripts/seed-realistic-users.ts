/**
 * Demo customers for the testing phase (owner, 9 Dec): 12 fictional Pakistani brand and agency users, so the app and the
 * staff console look in use. Owner's choice: users only, real-looking work addresses, no photos, and one payment (no
 * campaigns, searches or messages). Every name and company is made up. Email notifications are off for all of them and
 * nobody can sign in as them (no Supabase Auth account), so MUSHIN never writes to these addresses.
 *
 *   - 9 active 14-day trials (1,000 credits each, untouched)
 *   - 2 trials that started 17 and 19 days ago (they end at the next daily billing job, like any other trial)
 *   - 1 Starter customer (owner, 9 Dec: trial from 4 Dec, paid one month by bank transfer, $17, plan given 8 Dec at
 *     7:15 pm) with the plan's 5,000 monthly credits. No receipt row: it needs a receipt picture, which is never made up.
 *
 * Every credit grant is written with the date it happened (trial on joining, plan when given), under the same source
 * reference the billing code uses, so the billing code then sets up the trial without granting it twice. The ledger is
 * append-only, so dates must be right when written.
 * Real accounts are never read or changed: everything is keyed by the seed's own addresses.
 *
 *   DATABASE_URL=… node --import tsx scripts/seed-realistic-users.ts [--apply] [--remove] [--ca prod-ca-2021.crt] [--set-role postgres]
 * Dry run by default. Run it again: users that already exist are skipped. --remove deletes every demo account.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import postgres from "postgres";
import { createLogger } from "@mushin/core";
import { LEGAL_VERSION } from "@mushin/contracts";
import { sql } from "drizzle-orm";
import { createDatabase, createDbProviderCallSink } from "@mushin/db";
import { createPayments } from "@mushin/integrations";
import { createBillingService, noAccessCache } from "../apps/api/src/modules/billing/index";
import * as billingRepo from "../apps/api/src/modules/billing/repository";
import * as identity from "../apps/api/src/modules/identity/repository";

/** The first seed's addresses (removed on 9 Dec); --remove still finds any left. */
const OLD_DEMO_DOMAIN = "demo.mushiniq.com";
const DAY = 86_400_000;

type Persona = { first: string; last: string; email: string; company: string; city: string; joinedDaysAgo: number; kind: "trial" | "paid" };
/** Fictional people and companies (any likeness to a real brand is unintended). */
export const PERSONAS: Persona[] = [
  { first: "Hira", last: "Siddiqui", email: "hira@noorandclay.pk", company: "Noor & Clay Skincare", city: "Lahore", joinedDaysAgo: 5, kind: "paid" },
  { first: "Bilal", last: "Chaudhry", email: "bilal.chaudhry@threadline.pk", company: "Threadline Apparel", city: "Lahore", joinedDaysAgo: 2, kind: "trial" },
  { first: "Ayesha", last: "Malik", email: "ayesha@saffrontable.com.pk", company: "Saffron Table Foods", city: "Karachi", joinedDaysAgo: 4, kind: "trial" },
  { first: "Usman", last: "Qureshi", email: "usman.q@margalladigital.com", company: "Margalla Digital", city: "Islamabad", joinedDaysAgo: 6, kind: "trial" },
  { first: "Zainab", last: "Raza", email: "zainab@kesarboutique.pk", company: "Kesar Boutique", city: "Karachi", joinedDaysAgo: 1, kind: "trial" },
  { first: "Hamza", last: "Sheikh", email: "hamza@pixelbazaar.pk", company: "Pixelbazaar Agency", city: "Lahore", joinedDaysAgo: 9, kind: "trial" },
  { first: "Mahnoor", last: "Abbasi", email: "mahnoor.abbasi@gulposhhome.com", company: "Gulposh Home", city: "Islamabad", joinedDaysAgo: 11, kind: "trial" },
  { first: "Danish", last: "Iqbal", email: "danish@tezgadgets.pk", company: "Tez Gadgets", city: "Karachi", joinedDaysAgo: 3, kind: "trial" },
  { first: "Sana", last: "Javed", email: "sana@chaikhanacafe.pk", company: "Chai Khana Cafe", city: "Lahore", joinedDaysAgo: 7, kind: "trial" },
  { first: "Farhan", last: "Butt", email: "farhan.butt@ravileather.com", company: "Ravi Leather Co.", city: "Lahore", joinedDaysAgo: 12, kind: "trial" },
  { first: "Iqra", last: "Hashmi", email: "iqra@bloomcollective.pk", company: "Bloom Collective", city: "Karachi", joinedDaysAgo: 17, kind: "trial" },
  { first: "Taimur", last: "Khan", email: "taimur@northlinemedia.pk", company: "Northline Media", city: "Islamabad", joinedDaysAgo: 19, kind: "trial" },
];
/** Owner, 9 Dec: she sent the receipt about 6 pm on 8 Dec and the plan was given after 7 pm. */
const PAID_AT = new Date("2026-12-08T19:15:00+05:00");

export const emailOf = (p: Persona) => p.email;
const DEMO_EMAILS = PERSONAS.map(emailOf);
/** Stable ids from the address, so a second run finds the same rows ("v2": the 9 Dec rebuild; removed accounts keep theirs). */
const idOf = (email: string, what: string) => {
  const h = createHash("sha256").update(`mushin-demo:v2:${what}:${email}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

type Tx = Parameters<Parameters<ReturnType<typeof createDatabase>["withWorkspace"]>[1]>[0];
/** A credit grant dated when it happened: the lot and its ledger line, as the billing engine writes them. */
async function grantAt(tx: Tx, workspaceId: string, g: { source: "trial" | "monthly"; amount: number; expiresAt: Date; sourceRef: string; note: string; at: Date }) {
  const at = g.at.toISOString();
  const [lot] = await tx.execute<{ id: string }>(sql`insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at, created_at, updated_at)
    values (${workspaceId}, ${g.source}, ${g.amount}, ${g.amount}, ${g.expiresAt.toISOString()}::timestamptz, ${at}::timestamptz, ${at}::timestamptz) returning id`);
  if (!lot) throw new Error("credit lot insert returned no id");
  await tx.execute(sql`insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, source_ref, note, created_at)
    values (${workspaceId}, ${g.amount}, 'grant', ${lot.id}, ${g.sourceRef}, ${g.note}, ${at}::timestamptz)`);
  await billingRepo.scheduleJob(tx, workspaceId, "expire_lots", g.expiresAt);
}

async function main() {
  const { values } = parseArgs({ options: { apply: { type: "boolean", default: false }, remove: { type: "boolean", default: false }, ca: { type: "string" }, "set-role": { type: "string" } } });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL");
  const caPem = values.ca ? readFileSync(values.ca, "utf8") : null;
  const owner = postgres(url, { max: 1, ssl: caPem ? { ca: caPem } : url.includes("localhost") ? false : "require", onnotice: () => {} });
  // A temporary login (Supabase CLI) owns nothing: --set-role postgres switches this one session (max 1 connection).
  const setRole = values["set-role"];
  if (setRole) {
    if (!/^[a-z_]+$/.test(setRole)) throw new Error("--set-role must be a plain role name");
    await owner.unsafe(`set role ${setRole}`);
  }
  const logger = createLogger({ level: "warn", name: "seed-demo-users" });
  const db = createDatabase(url, { max: 2, applicationName: "mushin-seed-demo-users", caPem });
  let clock = new Date();
  const billing = createBillingService({
    db,
    payments: createPayments({ mode: "mock", webhookSecret: "demo-seed-never-used", publicApiUrl: "http://localhost" } as never, { sink: createDbProviderCallSink(db), logger }),
    cache: noAccessCache,
    logger,
    now: () => clock,
  });
  try {
    const existing = new Set((await owner<{ email: string }[]>`select email from wp.users where email = any(${DEMO_EMAILS})`).map((r) => r.email));
    if (values.remove) {
      // As a real account deletion (platform.delete_account): workspaces erased, the person anonymised. Workspaces are
      // never hard-deleted (audit BIL-05), so the credit history and payment record stay, as for every deleted account.
      // Matched by the seed's own addresses only.
      const users = await owner<{ id: string }[]>`select id from wp.users where email = any(${DEMO_EMAILS}) or email like ${`%@${OLD_DEMO_DOMAIN}`}`;
      console.log(`Remove: ${users.length} demo users and their workspaces.${values.apply ? "" : " Dry run: add --apply."}`);
      if (values.apply) {
        await owner.begin(async (tx) => {
          for (const u of users) {
            // The demo bank plan ends first: a running paid plan blocks account deletion.
            await tx`update wp.subscriptions s set status = 'canceled', current_period_end = now(), next_credit_grant_at = null, cancel_at_period_end = false
              from wp.workspaces w where w.id = s.workspace_id and w.owner_user_id = ${u.id} and s.paddle_subscription_id like 'bank:%'`;
            const [r] = await tx<{ v: { deleted: boolean; reason?: string } }[]>`select platform.delete_account(${u.id}::uuid) v`;
            if (!r?.v.deleted) throw new Error(`could not remove ${u.id}: ${r?.v.reason ?? "unknown"}`);
          }
        });
        console.log("Removed.");
      }
      return;
    }
    const todo = PERSONAS.filter((p) => !existing.has(emailOf(p)));
    for (const p of PERSONAS) console.log(`${existing.has(emailOf(p)) ? "exists " : "create "} ${emailOf(p).padEnd(40)} ${p.company.padEnd(24)} ${p.city.padEnd(10)} ${p.kind === "paid" ? "Starter, paid by bank" : p.joinedDaysAgo > 14 ? "trial (ended)" : "trial"}`);
    if (!values.apply) {
      console.log("Dry run: nothing changed. Add --apply.");
      return;
    }
    for (const p of todo) {
      const email = emailOf(p);
      const userId = idOf(email, "user");
      const workspaceId = idOf(email, "workspace");
      const joined = new Date(Date.now() - p.joinedDaysAgo * DAY - Math.floor(Math.random() * 8 * 3_600_000));
      clock = joined;
      await db.withTenant({ userId, workspaceId }, async (tx) => {
        await identity.lockUser(tx, userId);
        await identity.upsertUser(tx, { id: userId, email, displayName: `${p.first} ${p.last}` });
        // Email off before anything is raised for them: notices for the trial, plan and payment are never emailed.
        await tx.execute(sql`update wp.users set preferences = coalesce(preferences, '{}'::jsonb) || '{"emailNotifications": false}'::jsonb where id = ${userId}`);
        await identity.insertWorkspace(tx, { id: workspaceId, name: p.company, ownerUserId: userId });
        await identity.insertMember(tx, { workspaceId, userId, role: "owner" });
        if (await identity.claimTrial(tx, userId)) {
          // The trial's credits dated the day they joined; startTrial then finds the grant and only sets up the trial.
          const settings = await billingRepo.getSettings(tx);
          const ends = new Date(joined.getTime() + settings.trialDays * DAY);
          await grantAt(tx, workspaceId, { source: "trial", amount: settings.trialCredits, expiresAt: ends, sourceRef: `trial:${workspaceId}`, note: "Free trial credits", at: joined });
          await billing.startTrial(tx, workspaceId);
        }
      });
      if (p.kind === "paid") {
        // One month of Starter ($17) paid by bank transfer, recorded as staff approval and applyManualPlan record it
        // (bank-transfer.ts, jobs.ts), dated when the plan was given.
        clock = PAID_AT;
        await db.withWorkspace(workspaceId, async (tx) => {
          const plan = await billingRepo.getPlan(tx, "explorer");
          if (!plan) throw new Error("starter plan missing");
          const paymentId = await billingRepo.insertPayment(tx, {
            workspaceId, paddleTransactionId: `bank:${idOf(email, "payment")}`, kind: "subscription", amountMinor: plan.displayMonthlyMinor, currency: plan.displayCurrency, status: "completed", invoiceUrl: null, checkoutId: null,
          });
          if (!paymentId) throw new Error("payment already recorded");
          const ref = `bank:${idOf(email, "subscription")}`;
          const periodEnd = new Date(PAID_AT);
          periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
          await billingRepo.upsertSubscription(tx, workspaceId, {
            planId: plan.id, billingInterval: "year", status: "active", currentPeriodStart: PAID_AT, currentPeriodEnd: periodEnd, trialEndsAt: null,
            nextCreditGrantAt: null, paddleSubscriptionId: ref, paddleCustomerId: null, cancelAtPeriodEnd: true, scheduledPlanId: null, scheduledInterval: null,
          });
          await grantAt(tx, workspaceId, { source: "monthly", amount: plan.monthlyCredits, expiresAt: periodEnd, sourceRef: `monthly:${ref}:${PAID_AT.toISOString()}:${plan.id}:year`, note: `${plan.name} monthly credits`, at: PAID_AT });
          await billingRepo.scheduleJob(tx, workspaceId, "comp_period_end", periodEnd);
        });
      }
      // The dates the rows would have had, and the owner's settings: terms accepted, email confirmed, emails off, photo.
      const paidAt = PAID_AT;
      await owner.begin(async (tx) => {
        await tx`update wp.users set created_at = ${joined}, updated_at = ${joined}, trial_granted_at = ${joined}, email_confirmed_at = ${joined}, email_confirmed_for = ${email},
          legal_accepted_at = ${joined}, legal_version = ${LEGAL_VERSION}, avatar_url = null,
          preferences = coalesce(preferences, '{}'::jsonb) || '{"emailNotifications": false}'::jsonb where id = ${userId}`;
        await tx`update wp.workspaces set created_at = ${joined}, updated_at = ${joined} where id = ${workspaceId}`;
        await tx`update wp.workspace_members set created_at = ${joined}, updated_at = ${joined} where workspace_id = ${workspaceId}`;
        await tx`update wp.subscriptions set created_at = ${joined} where workspace_id = ${workspaceId}`;
        await tx`update wp.credit_lots set created_at = ${joined}, updated_at = ${joined} where workspace_id = ${workspaceId} and source = 'trial'`;
        if (p.kind === "paid") {
          await tx`update wp.subscriptions set updated_at = ${paidAt} where workspace_id = ${workspaceId}`;
          await tx`update wp.payments set created_at = ${paidAt}, updated_at = ${paidAt} where workspace_id = ${workspaceId}`;
          await tx`update wp.credit_lots set created_at = ${paidAt}, updated_at = ${paidAt} where workspace_id = ${workspaceId} and source = 'monthly'`;
        }
        await tx`update wp.notifications set email_status = 'skipped' where user_id = ${userId} and email_status in ('pending', 'sending')`;
        // Staff alerts the sign-up and plan raised: not sent for demo users (staff would be emailed about them).
        await tx`delete from staff.notifications where created_at > now() - interval '1 hour' and (body like ${`%${email}%`} or title like ${`%${email}%`} or body like ${`%${p.company}%`} or title like ${`%${p.company}%`})`;
      });
      console.log(`created ${email}`);
    }
    // The ledger must add up for every demo workspace: granted minus spent and expired equals the balance of live lots.
    const check = await owner<{ email: string; ledger: number; lots: number }[]>`
      select u.email, coalesce((select sum(l.amount) from wp.credit_ledger l where l.workspace_id = w.id), 0)::int ledger,
             coalesce((select sum(t.remaining) from wp.credit_lots t where t.workspace_id = w.id), 0)::int lots
      from wp.users u join wp.workspaces w on w.owner_user_id = u.id where u.email = any(${DEMO_EMAILS}) order by u.email`;
    for (const r of check) console.log(`${r.ledger === r.lots ? "ok  " : "DIFF"} ${r.email.padEnd(40)} ledger ${r.ledger} = lots ${r.lots}`);
    if (check.some((r) => r.ledger !== r.lots)) process.exitCode = 3;
  } finally {
    await owner.end();
    await db.close();
  }
}

// Runs only when started directly, so other scripts can import the personas.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
