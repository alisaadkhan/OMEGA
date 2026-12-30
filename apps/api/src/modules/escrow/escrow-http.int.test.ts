import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@mushin/core";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { buildTestApp, noGuards } from "../../test-support/app";
import { createPlatformModule } from "../platform/index";
import { staffToken } from "../staff/test-fixtures";
import { registerDealRoutes } from "./routes";
import { registerEscrowStaffRoutes } from "./staff-routes";
import { escrowHarness, PNG } from "./test-fixtures";

// Stage 3 HTTP layer: Idempotency-Key replays, staff roles and two-factor on every /_omega_ escrow decision, the payout
// re-authentication rule, and the receipt upload checks. The signed-in person comes from a test header.
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

type Person = { userId: string; workspaceId: string; email: string; signedInAt: number; role?: "owner" | "admin" | "member" };

async function setup() {
  const h = escrowHarness(db);
  const platform = createPlatformModule({ db, ttlHours: 24 });
  const people = new Map<string, Person>();
  const app = await buildTestApp({
    guards: {
      ...noGuards(),
      customer: async (req) => {
        const p = people.get(String(req.headers["x-test-user"] ?? ""));
        if (!p) throw new AppError("UNAUTHENTICATED", "Authentication required");
        req.customer = { userId: p.userId, email: p.email, fullName: null, aal: "aal1", signedInAt: p.signedInAt } as never;
        // No workspace = no brand role (29 Dec): the brand guard refuses, as the real one does for a creator-only person.
        if (!p.workspaceId) throw new AppError("FORBIDDEN", "This account doesn't use MUSHIN as a brand yet.", { reason: "brand_not_enabled" });
        req.tenant = { userId: p.userId, workspaceId: p.workspaceId, requestId: "req-escrow", role: p.role ?? "owner" };
      },
      // The account guard: signed in, no workspace needed (creator-side routes).
      account: async (req) => {
        const p = people.get(String(req.headers["x-test-user"] ?? ""));
        if (!p) throw new AppError("UNAUTHENTICATED", "Authentication required");
        req.customer = { userId: p.userId, email: p.email, fullName: null, aal: "aal1", signedInAt: p.signedInAt } as never;
        req.tenant = null as never;
      },
      idempotent: platform.requireIdempotencyKey,
    },
    modules: [
      platform.module,
      h.staffModule.module,
      { name: "escrow", register: (a, guards) => { registerDealRoutes(a, guards, { db, deals: h.deals, payouts: h.payouts }); registerEscrowStaffRoutes(a, { db, payouts: h.payouts, jobs: h.jobs, requireStaff: h.staffModule.requireStaff, clock: h.clock }); } },
    ],
  });
  const as = (name: string, p: Omit<Person, "signedInAt">, minutesAgo = 1) => {
    people.set(name, { ...p, signedInAt: Math.floor(Date.now() / 1000) - minutesAgo * 60 });
    return (key?: string) => ({ "x-test-user": name, ...(key ? { "idempotency-key": key } : {}) });
  };
  const staffAs = async (role: "support" | "admin" | "super_admin", twoFactor = true) => {
    const id = await h.staffer(role);
    const token = twoFactor ? await staffToken(h.tokens, id, role) : await h.tokens.signAccess({ staffId: id, role, factors: [] });
    return { id, headers: { authorization: `Bearer ${token}` } };
  };
  return { h, app, as, staffAs };
}

describe("escrow routes", () => {
  it("a retried offer with the same Idempotency-Key creates one order and returns the same answer", async () => {
    const { h, app, as } = await setup();
    const ceo = await h.staffer();
    await h.liveMoney(ceo);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const brand = as("brand", { userId: br.b.userId, workspaceId: br.b.workspaceId, email: "brand@b.pk" });
    const body = h.offer(c.creatorId);
    // A plain member of the same workspace is refused before anything is written (owner or admin only).
    const member = as("member", { userId: br.b.userId, workspaceId: br.b.workspaceId, email: "member@b.pk", role: "member" });
    const refused = await app.inject({ method: "POST", url: "/v1/deals", headers: member(`offer-${randomUUID()}`), payload: body });
    expect([refused.statusCode, refused.json().error?.details?.reason]).toEqual([403, "role"]);
    expect(await ownerQuery(`select count(*)::int n from escrow.orders`)).toEqual([{ n: 0 }]);
    expect((await app.inject({ method: "POST", url: "/v1/deals", headers: brand(), payload: body })).statusCode).toBe(400);
    const key = `offer-${randomUUID()}`;
    const first = await app.inject({ method: "POST", url: "/v1/deals", headers: brand(key), payload: body });
    const again = await app.inject({ method: "POST", url: "/v1/deals", headers: brand(key), payload: body });
    expect([first.statusCode, again.statusCode, again.headers["idempotent-replayed"]]).toEqual([201, 201, "true"]);
    expect(again.json().order.id).toBe(first.json().order.id);
    expect(await ownerQuery(`select count(*)::int n from escrow.orders`)).toEqual([{ n: 1 }]);
    expect(first.json()).toMatchObject({ order: { status: "offer_sent", role: "brand" }, liveMoney: true });
    expect(first.json().depositReference).toMatch(/^MUSHIN-[0-9A-F]{10}$/);
  });

  it("Brand B and Creator B are refused on every order route of Brand A and Creator A, and nothing changes (Stage 4, scope 19.4)", async () => {
    const { h, app, as } = await setup();
    const ceo = await h.staffer();
    await h.liveMoney(ceo);
    const [brA, brB] = [await h.brand(), await h.brand()];
    const [cA, cB] = [await h.verifiedCreator(), await h.verifiedCreator()];
    const id = await h.deals.createOffer(brA.b, h.offer(cA.creatorId));
    await h.deals.accept(cA.who, id);
    await h.fund(brA.who, id, ceo);
    await h.deals.changeRequest(brA.who, id, { kind: "scope", description: "One more story", newDueDate: null, extraAmountMinor: 0 });
    const [change] = await ownerQuery<{ id: string }>(`select id from escrow.order_change_requests where order_id = '${id}'`);
    // Every action the routes register, with a body that passes validation, so the refusal comes from ownership.
    const body: Record<string, unknown> = {
      "fund-now": {}, cancel: {}, "refund-request": {}, approve: {}, revision: { note: "Please redo it" },
      deposit: { transferReference: "IBFT-424242", imageBase64: PNG.toString("base64") }, messages: { body: "Let me in" },
      dispute: { reason: "other", details: "Opening someone else's order" }, changes: { kind: "scope", description: "More" },
      review: { rating: 1, comment: "x" }, accept: {}, decline: { reason: "Not mine" }, start: {}, deliver: { note: "Here", links: [] },
      "review-reply": { reply: "Not my review" }, "review-flag": { reason: "other" },
    };
    const registered = [...readFileSync(new URL("./routes.ts", import.meta.url), "utf8").matchAll(/(?:brandStep|creatorStep|step)\("([a-z-]+)"|\/:id\/(deposit)`?"/g)].map((m) => m[1] ?? m[2]);
    expect(new Set(registered)).toEqual(new Set(Object.keys(body)));
    const state = () => ownerQuery(`select o.status, (select count(*) from escrow.order_events e where e.order_id = o.id)::int events,
      (select count(*) from escrow.deposit_submissions d where d.order_id = o.id)::int deposits, (select count(*) from escrow.order_disputes d where d.order_id = o.id)::int disputes,
      (select count(*) from escrow.order_reviews r where r.order_id = o.id)::int reviews, (select count(*) from escrow.order_change_requests c where c.order_id = o.id and c.status = 'open')::int open_changes,
      (select count(*) from escrow.ledger_postings p where p.order_id = o.id)::int postings from escrow.orders o where o.id = '${id}'`);
    const before = await state();
    const strangers = [
      as("brand-b", { userId: brB.b.userId, workspaceId: brB.b.workspaceId, email: "b@brand-b.pk" }),
      as("creator-b", { userId: cB.userId, workspaceId: cB.workspaceId, email: cB.email }),
    ];
    const answers: { url: string; status: number }[] = [];
    for (const headers of strangers) {
      for (const prefix of ["/v1/deals", "/v1/creator/deals"]) {
        const get = await app.inject({ method: "GET", url: `${prefix}/${id}`, headers: headers() });
        answers.push({ url: `GET ${prefix}/:id`, status: get.statusCode });
        const reviews = await app.inject({ method: "GET", url: `${prefix}/${id}/reviews`, headers: headers() });
        answers.push({ url: `GET ${prefix}/:id/reviews`, status: reviews.statusCode });
        for (const [path, payload] of [...Object.entries(body), [`changes/${change?.id}/answer`, { answer: "accept" }] as const]) {
          const r = await app.inject({ method: "POST", url: `${prefix}/${id}/${path}`, headers: headers(`iso-${randomUUID()}`), payload: payload as object });
          answers.push({ url: `POST ${prefix}/:id/${path.replace(change?.id ?? "-", ":changeId")}`, status: r.statusCode });
          expect(r.body).not.toContain(cA.creatorId);
        }
      }
    }
    // 2 strangers x 2 prefixes x (2 reads + 17 actions). Brand-only actions under /v1/creator/deals do not exist (404 too).
    expect(answers).toHaveLength(76);
    expect(answers.filter((a) => a.status !== 403 && a.status !== 404)).toEqual([]);
    expect(await state()).toEqual(before);
    expect((await app.inject({ method: "GET", url: `/v1/deals/${id}`, headers: as("brand-a", { userId: brA.b.userId, workspaceId: brA.b.workspaceId, email: "a@brand-a.pk" })() })).statusCode).toBe(200);
  });

  // Scope C.4.7 (0162): custom offer routes need a sign-in; the other team and the other creator see and change nothing.
  it("custom offers over HTTP: no sign-in 401; Brand B and Creator B get nothing; the brand accepts once (idempotent)", async () => {
    const { h, app, as } = await setup();
    await h.liveMoney(await h.staffer());
    const [brA, brB] = [await h.brand(), await h.brand()];
    const [cA, cB] = [await h.verifiedCreator(), await h.verifiedCreator()];
    const token = randomUUID().replace(/-/g, "").slice(0, 24);
    const [ap] = await ownerQuery<{ id: string }>(`insert into wp.approaches (workspace_id, creator_id, requested_by, reply_token, subject)
      values ('${brA.b.workspaceId}', '${cA.creatorId}', '${brA.b.userId}', '${token}', 'Launch') returning id`);
    const creatorA = as("creator-a", { userId: cA.userId, workspaceId: cA.workspaceId, email: cA.email });
    const creatorB = as("creator-b", { userId: cB.userId, workspaceId: cB.workspaceId, email: cB.email });
    const brandA = as("brand-a", { userId: brA.b.userId, workspaceId: brA.b.workspaceId, email: "a@brand-a.pk" });
    const brandB = as("brand-b", { userId: brB.b.userId, workspaceId: brB.b.workspaceId, email: "b@brand-b.pk" });
    const offer = { approachId: ap?.id, title: "Two reels", brief: "Two reels and a story for the launch.", amountMinor: 2_000_000, dueDays: 7 };
    const sent = await app.inject({ method: "POST", url: "/v1/creator/offers", headers: creatorA(`co-${randomUUID()}`), payload: offer });
    expect(sent.statusCode).toBe(201);
    const id = sent.json().offers[0].id as string;
    for (const [method, url] of [["GET", "/v1/creator/offers"], ["POST", "/v1/creator/offers"], ["POST", `/v1/creator/offers/${id}/withdraw`],
      ["GET", "/v1/deals/offers"], ["POST", `/v1/deals/offers/${id}/decline`], ["POST", `/v1/deals/offers/${id}/accept`]] as const) {
      expect((await app.inject({ method, url, headers: { "idempotency-key": randomUUID() }, ...(method === "POST" ? { payload: {} } : {}) })).statusCode, url).toBe(401);
    }
    expect((await app.inject({ method: "POST", url: "/v1/creator/offers", headers: creatorB(`co-${randomUUID()}`), payload: offer })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/v1/creator/offers/${id}/withdraw`, headers: creatorB(`w-${randomUUID()}`), payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/v1/creator/offers", headers: creatorB() })).json().offers).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/v1/deals/offers", headers: brandB() })).json().offers).toEqual([]);
    for (const path of ["decline", "accept"]) {
      expect((await app.inject({ method: "POST", url: `/v1/deals/offers/${id}/${path}`, headers: brandB(`b-${randomUUID()}`), payload: { acceptTerms: true } })).statusCode).toBe(404);
    }
    expect((await app.inject({ method: "POST", url: `/v1/deals/offers/${id}/accept`, headers: brandA(`a-${randomUUID()}`), payload: {} })).statusCode).toBe(400); // terms not ticked
    const key = `accept-${randomUUID()}`;
    const first = await app.inject({ method: "POST", url: `/v1/deals/offers/${id}/accept`, headers: brandA(key), payload: { acceptTerms: true } });
    const again = await app.inject({ method: "POST", url: `/v1/deals/offers/${id}/accept`, headers: brandA(key), payload: { acceptTerms: true } });
    expect([first.statusCode, again.statusCode, again.json().orderId]).toEqual([200, 200, first.json().orderId]);
    expect(await ownerQuery(`select count(*)::int n from escrow.orders`)).toEqual([{ n: 1 }]);
  });

  it("a deposit receipt must be an image; the brand's list shows only its own orders", async () => {
    const { h, app, as } = await setup();
    await h.liveMoney(await h.staffer());
    const br = await h.brand();
    const other = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    await h.deals.accept(c.who, id);
    const brand = as("brand", { userId: br.b.userId, workspaceId: br.b.workspaceId, email: "brand@b.pk" });
    const stranger = as("other", { userId: other.b.userId, workspaceId: other.b.workspaceId, email: "o@b.pk" });
    const send = (img: Buffer, k: string) => app.inject({ method: "POST", url: `/v1/deals/${id}/deposit`, headers: brand(k), payload: { transferReference: "IBFT-778899", imageBase64: img.toString("base64") } });
    const html = await send(Buffer.from("<html><script>alert(1)</script></html>"), "deposit-key-1");
    expect([html.statusCode, html.json().error.details.reason]).toEqual([400, "not_an_image"]);
    expect((await send(PNG, "deposit-key-2")).json().deposits).toHaveLength(1);
    expect((await send(PNG, "deposit-key-3")).statusCode).toBe(409);
    // Spec edge case 7: the same transfer reference (any letter case) cannot be sent again for another order.
    const second = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    await h.deals.accept(c.who, second);
    const reused = await app.inject({ method: "POST", url: `/v1/deals/${second}/deposit`, headers: brand("deposit-key-4"), payload: { transferReference: "ibft-778899", imageBase64: PNG.toString("base64") } });
    expect([reused.statusCode, reused.json().error.details.reason]).toEqual([409, "reference_used"]);
    expect((await app.inject({ method: "GET", url: "/v1/deals", headers: stranger() })).json().orders).toEqual([]);
    expect((await app.inject({ method: "GET", url: `/v1/deals/${id}`, headers: stranger() })).statusCode).toBe(404);
  });

  it("a creator with no brand workspace uses every creator-side deal route; the brand prefix still refuses them (29 Dec)", async () => {
    const { h, app, as } = await setup();
    const ceo = await h.staffer();
    await h.liveMoney(ceo);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    await h.deals.accept(c.who, id);
    await h.fund(br.who, id, ceo);
    const solo = as("solo-creator", { userId: c.userId, workspaceId: "", email: c.email });
    const post = (path: string, payload: object) => app.inject({ method: "POST", url: `/v1/creator/deals/${id}/${path}`, headers: solo(`k-${randomUUID()}`), payload });
    expect((await app.inject({ method: "GET", url: `/v1/creator/deals/${id}`, headers: solo() })).statusCode).toBe(200);
    const said = await post("messages", { body: "Draft goes up on Friday." });
    expect(said.statusCode, said.body).toBe(200);
    const asked = await post("changes", { kind: "deadline", reason: "Need two more days for the shoot.", proposedDeadline: new Date(Date.now() + 9 * 86_400_000).toISOString() });
    expect([200, 400, 409]).toContain(asked.statusCode);
    expect(asked.json().error?.details?.reason).not.toBe("brand_not_enabled");
    const disputed = await post("dispute", { reason: "other", details: "The brand changed the brief after funding." });
    expect([200, 400, 409]).toContain(disputed.statusCode);
    expect(disputed.json().error?.details?.reason).not.toBe("brand_not_enabled");
    const answered = await post(`changes/${randomUUID()}/answer`, { answer: "accept" });
    expect(answered.json().error?.details?.reason).not.toBe("brand_not_enabled");
    expect(answered.statusCode).not.toBe(403);
    const brandSide = await app.inject({ method: "POST", url: `/v1/deals/${id}/messages`, headers: solo(`k-${randomUUID()}`), payload: { body: "x" } });
    expect([brandSide.statusCode, brandSide.json().error?.details?.reason]).toEqual([403, "brand_not_enabled"]);
  });

  it("another creator cannot open the order, read its messages, post in it or see its money (spec section 11)", async () => {
    const { h, app, as } = await setup();
    const ceo = await h.staffer();
    await h.liveMoney(ceo);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const other = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    await h.deals.accept(c.who, id);
    await h.fund(br.who, id, ceo);
    await h.deals.message(c.who, id, "My rate for the extra story is Rs 9,000.");
    const mine = as("creator", { userId: c.userId, workspaceId: c.workspaceId, email: c.email });
    const theirs = as("other-creator", { userId: other.userId, workspaceId: other.workspaceId, email: other.email });
    const get = (url: string, headers: Record<string, string>) => app.inject({ method: "GET", url, headers });
    expect((await get(`/v1/creator/deals/${id}`, mine())).statusCode).toBe(200);
    expect((await get("/v1/creator/deals", mine())).json().orders.map((o: { id: string }) => o.id)).toEqual([id]);
    expect((await get(`/v1/creator/deals/${id}`, theirs())).statusCode).toBe(404);
    expect((await get(`/v1/deals/${id}`, theirs())).statusCode).toBe(404);
    expect((await get("/v1/creator/deals", theirs())).json().orders).toEqual([]);
    const post = await app.inject({ method: "POST", url: `/v1/creator/deals/${id}/message`, headers: theirs(`msg-${randomUUID()}`), payload: { body: "Let me in" } });
    expect(post.statusCode).toBe(404);
    expect((await get(`/v1/creator/deals/${id}`, mine())).json().timeline.map((e: { text: string }) => e.text).join(" ")).not.toContain("Let me in");
    const held = (await get("/v1/payouts", mine())).json().balances.heldMinor;
    const balances = (await get("/v1/payouts", theirs())).json().balances;
    expect(held).toBeGreaterThan(0);
    expect(balances).toEqual({ heldMinor: 0, pendingClearanceMinor: 0, availableMinor: 0, onHoldMinor: 0, paidMinor: 0 });
  });

  it("changing a payout method needs a sign-in in the last 15 minutes, starts the 72-hour cooldown and logs the alert", async () => {
    const { h, app, as } = await setup();
    const c = await h.verifiedCreator();
    const stale = as("stale", { userId: c.userId, workspaceId: c.workspaceId, email: c.email }, 60);
    const payload = { rail: "raast", accountIdentifier: "PK36 SCBL 0000 0011 2345 6702", accountTitle: "Real Creator" };
    const old = await app.inject({ method: "POST", url: "/v1/payouts/methods", headers: stale("payout-method-key-1"), payload });
    expect([old.statusCode, old.json().error.details.reason]).toEqual([403, "reauth_required"]);
    const fresh = as("fresh", { userId: c.userId, workspaceId: c.workspaceId, email: c.email });
    const ok = await app.inject({ method: "POST", url: "/v1/payouts/methods", headers: fresh("payout-method-key-2"), payload });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().method).toMatchObject({ rail: "raast", last4: "6702", verified: false, coolingDown: true });
    expect(JSON.stringify(ok.json())).not.toContain("1123456702");
    const [m] = await ownerQuery<{ hours: number }>(`select round(extract(epoch from cooldown_until - now()) / 3600)::int hours from escrow.payout_methods where creator_account_id = '${c.accountId}'`);
    expect(m?.hours).toBe(72);
    await app.inject({ method: "POST", url: "/v1/payouts/methods", headers: fresh("payout-method-key-3"), payload: { ...payload, accountIdentifier: "03001234567", rail: "jazzcash" } });
    expect(await ownerQuery(`select kind, delivery, recipient_hash is not null hashed from escrow.payout_method_events where creator_account_id = '${c.accountId}' order by created_at, kind`))
      .toEqual([{ kind: "added", delivery: "logged_only", hashed: true }, { kind: "added", delivery: "logged_only", hashed: true }, { kind: "revoked", delivery: "logged_only", hashed: true }]);
    // Somebody without a verified account cannot add one at all.
    const nb = (await h.brand()).b;
    const nobody = as("nobody", { userId: nb.userId, workspaceId: nb.workspaceId, email: "n@b.pk" });
    expect((await app.inject({ method: "POST", url: "/v1/payouts/methods", headers: nobody("payout-method-key-4"), payload })).statusCode).toBe(403);
  });

  it("/_omega_ escrow: Support cannot open it, Admin reads and moderates, money decisions are the CEO's with two-factor", async () => {
    const { h, app, staffAs } = await setup();
    const support = await staffAs("support");
    const admin = await staffAs("admin");
    const ceoNo2fa = await staffAs("super_admin", false);
    const ceo = await staffAs("super_admin");
    await h.liveMoney(ceo.id);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    await h.deals.accept(c.who, id);
    await h.deals.submitDeposit(br.who, id, { transferReference: "IBFT-55", bytes: PNG, type: "image/png" });
    expect((await app.inject({ method: "GET", url: "/admin/v1/escrow/deposits", headers: support.headers })).statusCode).toBe(403);
    const list = await app.inject({ method: "GET", url: "/admin/v1/escrow/deposits", headers: admin.headers });
    expect(list.statusCode).toBe(200);
    const sid = list.json().deposits[0].id as string;
    const receipt = await app.inject({ method: "GET", url: `/admin/v1/escrow/deposits/${sid}/receipt`, headers: admin.headers });
    expect([receipt.headers["content-type"], receipt.headers["cache-control"], receipt.headers["x-content-type-options"]]).toEqual(["image/png", "no-store", "nosniff"]);
    const decide = (headers: Record<string, string>) => app.inject({ method: "POST", url: `/admin/v1/escrow/deposits/${sid}/decision`, headers, payload: { decision: "verify", reason: "Matched on statement" } });
    expect((await decide(admin.headers)).statusCode).toBe(403);
    expect((await decide(ceoNo2fa.headers)).statusCode).toBe(403);
    expect((await decide(ceo.headers)).statusCode).toBe(200);
    expect((await decide(ceo.headers)).statusCode).toBe(409);
    expect(await ownerQuery(`select action, target_id from staff.audit_log where action like 'escrow.%' order by created_at`)).toEqual([{ action: "escrow.deposit.verified", target_id: id }]);
    const policy = await app.inject({ method: "PUT", url: "/admin/v1/escrow/policy", headers: admin.headers, payload: { commissionBps: 1200, reason: "Try" } });
    expect(policy.statusCode).toBe(403);
    const live = await app.inject({ method: "PUT", url: "/admin/v1/escrow/policy", headers: ceo.headers, payload: { commissionBps: 1200, reason: "Try while live" } });
    expect([live.statusCode, live.json().error.details.reason]).toEqual([409, "live_money_on"]);
    const recon = await app.inject({ method: "GET", url: "/admin/v1/escrow/ledger/reconcile", headers: admin.headers });
    expect(recon.json()).toMatchObject({ unbalanced: [], negativeHolds: [] });
    const timers = await app.inject({ method: "POST", url: "/admin/v1/escrow/timers/run", headers: admin.headers, payload: {} });
    expect(timers.json()).toMatchObject({ dryRun: true });
  });

  it("a policy change is the CEO's, is audited with the numbers before and after, and needs the founder's confirmation again (§21.3)", async () => {
    const { h, app, staffAs } = await setup();
    const ceo = await staffAs("super_admin");
    await h.liveMoney(ceo.id);
    await ownerQuery(`update escrow.policy_settings set live_money_enabled = false`);
    const r = await app.inject({ method: "PUT", url: "/admin/v1/escrow/policy", headers: ceo.headers, payload: { commissionBps: 1100, reason: "New rate agreed" } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ liveMoney: false, commissionBps: 1100, founderConfirmedAt: null });
    expect(await ownerQuery(`
      select staff_id = '${ceo.id}' by_ceo, metadata->>'reason' reason, metadata->'before'->>'commissionBps' before, metadata->'after'->>'commissionBps' after,
        metadata->'before'->>'founderConfirmedAt' is not null was_confirmed, metadata->'after'->>'founderConfirmedAt' is null now_unconfirmed
      from staff.audit_log where action = 'escrow.policy.updated'`))
      .toEqual([{ by_ceo: true, reason: "New rate agreed", before: "1000", after: "1100", was_confirmed: true, now_unconfirmed: true }]);
  });
});
