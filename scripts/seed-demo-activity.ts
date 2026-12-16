/**
 * Activity for explicitly flagged demo customers: searches, profiles opened, contacts revealed, lists, campaigns
 * and outreach logged by hand. The production run must pass its intended cutoff with --until.
 * Every credit spent is written the way the app writes it (a committed reservation, its reserve and spend lines, the
 * lot lowered), so balances still equal the ledger. Creators come from the live catalogue (active, not hidden, not a
 * possible minor); reveals only pick creators with contact details. Nothing is sent: outreach is the "logged by hand"
 * kind (wp.outreach_events), never an email, approach or queued message.
 *
 *   DIRECT_URL=… node --import tsx scripts/seed-demo-activity.ts [--apply] [--until 2026-12-14T17:00:00+05:00] [--ca prod-ca-2021.crt] [--set-role postgres]
 * Dry run by default. Only wp.users.is_demo accounts are eligible; a workspace that already has searches is skipped.
 */
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import postgres from "postgres";
import { PERSONAS } from "./seed-realistic-users";

const { values } = parseArgs({ options: { apply: { type: "boolean", default: false }, ca: { type: "string" }, "set-role": { type: "string" }, until: { type: "string", default: "2026-12-14T17:00:00+05:00" } } });
const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error("DIRECT_URL (or DATABASE_URL for local use) is required");
const caPem = values.ca ? readFileSync(values.ca, "utf8") : null;
const sql = postgres(url, { max: 1, ssl: caPem ? { ca: caPem } : url.includes("localhost") ? false : "require", onnotice: () => {} });
const UNTIL = new Date(values.until);
if (!Number.isFinite(UNTIL.getTime())) throw new Error("--until must be a valid timestamp");
const MIN = 60_000;
const DAY = 86_400_000;
/** Listed prices; a search charges a random whole number from SEARCH_MIN up to its listed price, as the app does (0127). */
const COST = { search_existing: 200, reveal_contact: 5 } as const;
const SEARCH_MIN = 50;

/** What each business looks for, its campaigns, and how much of its credits it uses (fictional, like the personas). */
const PLAN: Record<string, { niches: string[]; platform: "instagram" | "tiktok" | "youtube" | "mixed"; campaigns: string[]; lists: string[]; client?: string; searches: number; reveals: number }> = {
  Rizwan: { niches: ["Beauty", "Lifestyle", "Wellness"], platform: "instagram", campaigns: ["Winter skincare launch", "Glow serum seeding", "Wedding season gifting"], lists: ["Skincare shortlist", "Micro creators to try"], searches: 13, reveals: 22 },
  Bilal: { niches: ["Fashion", "Lifestyle"], platform: "instagram", campaigns: ["Winter drop lookbook"], lists: ["Menswear picks"], searches: 3, reveals: 6 },
  Ayesha: { niches: ["Food"], platform: "mixed", campaigns: ["Ready-meal recipe series"], lists: ["Home cooks", "Food reviewers"], searches: 4, reveals: 7 },
  Usman: { niches: ["Tech", "Finance", "Business & Ecommerce"], platform: "mixed", campaigns: ["App launch for a retail client"], lists: ["Tech explainers"], client: "Retail client (app launch)", searches: 3, reveals: 5 },
  Zainab: { niches: ["Fashion", "Bridal"], platform: "instagram", campaigns: [], lists: ["Bridal looks"], searches: 2, reveals: 3 },
  Hamza: { niches: ["Comedy", "Entertainment"], platform: "mixed", campaigns: ["Snack brand comedy skits"], lists: ["Funny ones", "Backup options"], client: "Snack brand (agency client)", searches: 4, reveals: 8 },
  Mahnoor: { niches: ["Lifestyle", "Arts & Design"], platform: "instagram", campaigns: ["Home decor winter edit"], lists: ["Decor and home"], searches: 3, reveals: 4 },
  Danish: { niches: ["Tech", "Gaming"], platform: "youtube", campaigns: ["Earbuds unboxing round"], lists: ["Unboxing channels"], searches: 3, reveals: 6 },
  Sana: { niches: ["Food", "Travel"], platform: "instagram", campaigns: ["Cafe tasting week"], lists: ["Lahore food pages"], searches: 2, reveals: 5 },
  Farhan: { niches: ["Fashion", "Lifestyle"], platform: "instagram", campaigns: ["Leather jackets winter"], lists: ["Style creators"], searches: 4, reveals: 6 },
  Iqra: { niches: ["Beauty", "Wellness"], platform: "instagram", campaigns: ["Self-care box"], lists: ["Wellness voices"], searches: 4, reveals: 8 },
  Taimur: { niches: ["Travel", "Entertainment", "Sports"], platform: "youtube", campaigns: ["Northern areas travel series"], lists: ["Travel vloggers", "Sports pages"], client: "Tourism client (agency)", searches: 4, reveals: 9 },
};

/** Same activity on every run (seeded by the address). */
function rngFor(seed: string) {
  let a = createHash("sha256").update(seed).digest().readUInt32LE(0);
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), pick: <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T, hex: () => createHash("sha256").update(String(next())).digest("hex") };
}

/** A moment in Pakistan's daytime (10:00 to 23:00) on the day of `day`. */
const pkDaytime = (day: Date, r: ReturnType<typeof rngFor>) => {
  const pkMidnight = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) - 5 * 3_600_000;
  return new Date(pkMidnight + (10 * 60 + r.int(0, 13 * 60)) * MIN);
};

class DryRunDone extends Error {}
type Creator = { id: string; platform: "instagram" | "tiktok" | "youtube"; niche: string; followers: number; contactable: boolean };
type Lot = { id: string; remaining: number; from: Date; to: Date | null };

try {
  if (values["set-role"]) await sql.unsafe(`set role ${values["set-role"].replace(/[^a-z_]/g, "")}`);
  const catalogue = await sql<Creator[]>`
    select c.id, p.platform, c.niche_main niche, p.followers::int followers,
      exists (select 1 from gcp.creator_contacts k where k.creator_id = c.id and k.status in ('domain_ok', 'unverified')) contactable
    from gcp.creators c
    join lateral (select platform, followers from gcp.creator_profiles cp where cp.creator_id = c.id and cp.followers >= 10000 order by cp.followers desc limit 1) p on true
    where c.status = 'active' and not c.is_minor and c.hidden_at is null and c.trashed_at is null and c.exclusive_workspace_id is null and c.niche_main is not null`;
  console.log(`${catalogue.length} catalogue creators to draw from`);

  for (const persona of PERSONAS) {
    const plan = PLAN[persona.first];
    if (!plan) throw new Error(`no plan for ${persona.first}`);
    const [acct] = await sql<{ user_id: string; ws: string; joined: Date; trial_end: Date | null; status: string }[]>`
      select u.id user_id, w.id ws, u.created_at joined, s.trial_ends_at trial_end, s.status, u.is_demo
      from wp.users u join wp.workspaces w on w.owner_user_id = u.id join wp.subscriptions s on s.workspace_id = w.id
      where u.email = ${persona.email} and u.is_demo is true and lower(u.email) <> 'alisaad75878@gmail.com'`;
    if (!acct) {
      console.log(`skip  ${persona.email.padEnd(32)} not an active flagged demo account`);
      continue;
    }
    const [done] = await sql`select 1 from wp.search_events where workspace_id = ${acct.ws} limit 1`;
    if (done) {
      console.log(`skip  ${persona.email.padEnd(32)} already has activity`);
      continue;
    }
    const r = rngFor(persona.email);
    const end = new Date(Math.min(UNTIL.getTime(), acct.trial_end && acct.status === "trialing" ? acct.trial_end.getTime() - 2 * 3_600_000 : Infinity));
    const start = new Date(acct.joined.getTime() + 40 * MIN);
    const pool = catalogue.filter((c) => plan.niches.includes(c.niche) && (plan.platform === "mixed" || c.platform === plan.platform));
    if (pool.length < 10) throw new Error(`too few creators for ${persona.first} (${pool.length})`);

    // Search moments, spread over the days the account was in use, in time order.
    const days = Math.max(1, Math.floor((end.getTime() - start.getTime()) / DAY));
    const moments: Date[] = [];
    for (let i = 0; i < plan.searches; i++) {
      const d = pkDaytime(new Date(start.getTime() + Math.floor(((i + r.next() * 0.8) / plan.searches) * days) * DAY), r);
      moments.push(new Date(Math.min(Math.max(d.getTime(), start.getTime() + i * 7 * MIN), end.getTime() - 3 * 3_600_000)));
    }
    moments.sort((a, b) => a.getTime() - b.getTime());
    // Accounts still open on the last day use it then too (owner: "show they were using on 15 December").
    const lastDay = new Date(Math.min(pkDaytime(UNTIL, r).getTime(), UNTIL.getTime() - r.int(150, 600) * MIN));
    if (moments.length > 1 && lastDay < end && lastDay > (moments.at(-2) ?? start)) moments[moments.length - 1] = new Date(Math.min(lastDay.getTime(), end.getTime() - 2 * 3_600_000));

    const out = { searches: 0, views: 0, reveals: 0, lists: 0, members: 0, campaigns: 0, added: 0, outreach: 0, credits: 0 };
    const run = async (tx: postgres.TransactionSql) => {
      const lots = (await tx<{ id: string; remaining: number; created_at: Date; expires_at: Date | null }[]>`
        select id, remaining, created_at, expires_at from wp.credit_lots where workspace_id = ${acct.ws} and remaining > 0`).map<Lot>((l) => ({ id: l.id, remaining: l.remaining, from: l.created_at, to: l.expires_at }));
      /** One charge, as the billing engine writes it: a committed reservation, reserve and spend lines, lots lowered. */
      const spend = async (action: keyof typeof COST, at: Date, refType: string, refId: string, amount: number = COST[action]): Promise<string | null> => {
        const valid = lots.filter((l) => l.from <= at && (!l.to || l.to > at) && l.remaining > 0).sort((a, b) => (a.to?.getTime() ?? Infinity) - (b.to?.getTime() ?? Infinity));
        if (valid.reduce((s, l) => s + l.remaining, 0) < amount) return null;
        const rid = randomUUID();
        await tx`insert into wp.credit_reservations (id, workspace_id, amount, action, confirmed_cost, status, expires_at, ref_type, ref_id, committed_at, spend_scope, created_at, updated_at)
          values (${rid}, ${acct.ws}, ${amount}, ${action}, ${COST[action]}, 'committed', ${new Date(at.getTime() + 15 * MIN)}, ${refType}, ${refId}, ${at}, 'all', ${at}, ${at})`;
        await tx`insert into wp.credit_ledger (workspace_id, amount, kind, action, reservation_id, actor_user_id, created_at) values (${acct.ws}, ${amount}, 'reserve', ${action}, ${rid}, ${acct.user_id}, ${at})`;
        let left: number = amount;
        for (const l of valid) {
          if (left === 0) break;
          const take = Math.min(left, l.remaining);
          l.remaining -= take;
          left -= take;
          await tx`update wp.credit_lots set remaining = remaining - ${take} where id = ${l.id}`;
          await tx`insert into wp.credit_ledger (workspace_id, amount, kind, action, lot_id, reservation_id, actor_user_id, created_at) values (${acct.ws}, ${-take}, 'spend', ${action}, ${l.id}, ${rid}, ${acct.user_id}, ${at})`;
        }
        out.credits += amount;
        return rid;
      };

      // Lists and campaigns appear after the first search, as a person would make them.
      const first = moments[0] ?? start;
      const listIds: string[] = [];
      for (const [i, name] of plan.lists.entries()) {
        const id = randomUUID();
        const at = new Date(Math.min(first.getTime() + (25 + i * 3 * 60 * 24 * r.next()) * MIN, end.getTime()));
        await tx`insert into wp.lists (id, workspace_id, name, favorite, created_by, created_at, updated_at) values (${id}, ${acct.ws}, ${name}, ${i === 0}, ${acct.user_id}, ${at}, ${at})`;
        listIds.push(id);
        out.lists++;
      }
      const campaigns: { id: string; at: Date }[] = [];
      for (const [i, name] of plan.campaigns.entries()) {
        const id = randomUUID();
        const at = new Date(Math.max(start.getTime(), Math.min(first.getTime() - (i === 0 ? 20 * MIN : -i * r.int(2, 6) * DAY), end.getTime() - DAY)));
        const startDate = new Date(Math.min(at.getTime() + r.int(3, 10) * DAY, end.getTime()));
        const endDate = new Date(Math.min(startDate.getTime() + r.int(14, 30) * DAY, end.getTime()));
        await tx`insert into wp.campaigns (id, workspace_id, name, status, platform, client, objective, budget_minor, currency, start_date, end_date, created_by, created_at, updated_at)
          values (${id}, ${acct.ws}, ${name}, ${i === 0 ? "active" : r.pick(["active", "draft"])}, ${plan.platform}, ${plan.client ?? ""}, ${""}, ${r.int(15, 60) * 10_000 * 100}, 'PKR',
            ${startDate.toISOString().slice(0, 10)}, ${endDate.toISOString().slice(0, 10)}, ${acct.user_id}, ${at}, ${at})`;
        campaigns.push({ id, at });
        out.campaigns++;
      }

      let revealsLeft = plan.reveals;
      const seen = new Set<string>();
      for (const [i, at] of moments.entries()) {
        const niche = plan.niches[i % plan.niches.length] as string;
        const minFollowers = r.pick([10_000, 25_000, 50_000, 100_000]);
        const hits = pool.filter((c) => c.niche === niche && c.followers >= minFollowers);
        const results = hits.length > 0 ? hits : pool.filter((c) => c.niche === niche);
        const searchId = randomUUID();
        const price = r.int(SEARCH_MIN, COST.search_existing);
        if (!(await spend("search_existing", at, "catalog_search", searchId, price))) continue;
        const hash = r.hex();
        await tx`insert into wp.catalog_search_charges (id, workspace_id, user_id, search_hash, credits, charged_at) values (${searchId}, ${acct.ws}, ${acct.user_id}, ${hash}, ${price}, ${at})`;
        const hasText = r.next() < 0.4;
        await tx`insert into wp.search_events (workspace_id, user_id, backend, results, complete, charged, has_text, filter_count, niches, platform, min_followers, max_followers, created_at)
          values (${acct.ws}, ${acct.user_id}, 'postgres', ${Math.min(results.length, r.int(18, 60))}, true, true, ${hasText}, ${r.int(2, 4)}, ${[niche]}, ${plan.platform === "mixed" ? null : plan.platform}, ${minFollowers}, ${null}, ${at})`;
        out.searches++;
        // Opens a few profiles from the results, saves some, reveals contacts for the promising ones.
        let t = at.getTime();
        for (let v = 0, n = r.int(3, 6); v < n; v++) {
          const reachable = results.filter((x) => x.contactable);
          const c = reachable.length > 0 && r.next() < 0.5 ? r.pick(reachable) : r.pick(results);
          t += r.int(1, 6) * MIN;
          if (t > end.getTime()) break;
          await tx`insert into wp.creator_profile_views (workspace_id, user_id, creator_id, platform, viewed_at) values (${acct.ws}, ${acct.user_id}, ${c.id}, ${c.platform}, ${new Date(t)})`;
          out.views++;
          if (seen.has(c.id)) continue;
          seen.add(c.id);
          const list = listIds.length > 0 && r.next() < 0.6 ? r.pick(listIds) : null;
          if (list && t + MIN <= end.getTime()) {
            await tx`insert into wp.list_members (list_id, workspace_id, creator_id, added_by, added_at) values (${list}, ${acct.ws}, ${c.id}, ${acct.user_id}, ${new Date(t + MIN)}) on conflict do nothing`;
            out.members++;
          }
          // Saved for a campaign without contacting yet.
          const openCamps = campaigns.filter((k) => k.at.getTime() <= t);
          if ((!c.contactable || revealsLeft <= 0) && openCamps.length > 0 && r.next() < 0.3) {
            const addedAt = new Date(t + MIN);
            if (addedAt.getTime() > end.getTime()) continue;
            await tx`insert into wp.campaign_creators (campaign_id, workspace_id, creator_id, stage, priority, added_by, added_at, updated_at)
              values (${r.pick(openCamps).id}, ${acct.ws}, ${c.id}, 'identified', ${r.pick(["low", "med", "high"])}, ${acct.user_id}, ${addedAt}, ${addedAt}) on conflict do nothing`;
            out.added++;
          }
          if (!c.contactable || revealsLeft <= 0 || r.next() < 0.15) continue;
          const at2 = new Date(t + 2 * MIN);
          if (at2.getTime() > end.getTime()) continue;
          const rid = await spend("reveal_contact", at2, "creator", c.id);
          if (!rid) continue;
          await tx`insert into wp.contact_reveals (workspace_id, creator_id, revealed_by, ledger_reservation_id, created_at) values (${acct.ws}, ${c.id}, ${acct.user_id}, ${rid}, ${at2})`;
          revealsLeft--;
          out.reveals++;
          // A revealed creator usually goes into a campaign and is contacted (logged by hand, nothing sent).
          const camp = campaigns.filter((k) => k.at <= at2);
          if (camp.length === 0 || r.next() < 0.15) continue;
          const k = r.pick(camp);
          const outcome = r.pick(["attempted", "attempted", "replied", "no_response", "agreed", "declined"] as const);
          const stage = outcome === "agreed" ? "confirmed" : outcome === "replied" ? "negotiating" : "contacted";
          const fee = r.int(15, 120) * 1_000 * 100;
          const addedAt = new Date(Math.min(at2.getTime() + MIN, end.getTime()));
          const contactedAt = new Date(Math.max(addedAt.getTime(), Math.min(at2.getTime() + r.int(30, 60 * 30) * MIN, end.getTime())));
          const added = await tx`insert into wp.campaign_creators (campaign_id, workspace_id, creator_id, stage, outcome, content_status, priority, fee_minor, fee_kind, added_by, added_at, updated_at)
            values (${k.id}, ${acct.ws}, ${c.id}, ${stage}, ${outcome === "declined" ? "declined" : "open"}, ${outcome === "agreed" ? "content_pending" : "none"}, ${r.pick(["low", "med", "med", "high"])},
              ${fee}, ${outcome === "agreed" ? "agreed" : outcome === "replied" ? "quoted" : "estimated"}, ${acct.user_id}, ${addedAt}, ${contactedAt}) on conflict do nothing returning 1`;
          if (added.length === 0) continue;
          out.added++;
          const channel = c.platform === "youtube" ? r.pick(["email", "whatsapp"]) : r.pick([c.platform, "whatsapp", "email"]);
          await tx`insert into wp.outreach_events (workspace_id, campaign_id, creator_id, channel, outcome, occurred_at, logged_by, created_at)
            values (${acct.ws}, ${k.id}, ${c.id}, ${channel}, ${outcome}, ${contactedAt}, ${acct.user_id}, ${contactedAt})`;
          out.outreach++;
        }
      }
      const [check] = await tx<{ ledger: number; lots: number }[]>`
        select (select coalesce(sum(amount), 0) from wp.credit_ledger where workspace_id = ${acct.ws} and kind not in ('reserve', 'release'))::int ledger,
          (select coalesce(sum(remaining), 0) from wp.credit_lots where workspace_id = ${acct.ws})::int lots`;
      if (!check || check.ledger !== check.lots) throw new Error(`ledger ${check?.ledger} != lots ${check?.lots} for ${persona.email}`);
    };
    if (values.apply) await sql.begin(run);
    else await sql.begin(async (tx) => { await run(tx); throw new DryRunDone(); }).catch((e: unknown) => { if (!(e instanceof DryRunDone)) throw e; });
    console.log(`${values.apply ? "done " : "would"} ${persona.email.padEnd(32)} ${out.searches} searches, ${out.views} profiles, ${out.reveals} reveals, ${out.lists} lists/${out.members} saved, ${out.campaigns} campaigns/${out.added} creators, ${out.outreach} outreach, ${out.credits} credits (${moments[0]?.toISOString().slice(0, 10)} to ${moments.at(-1)?.toISOString().slice(0, 10)})`);
  }
  if (!values.apply) console.log("Dry run: nothing changed. Add --apply.");
} finally {
  await sql.end();
}
