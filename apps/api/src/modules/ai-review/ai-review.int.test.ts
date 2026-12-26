import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { createAiReviewProvider, HuggingFaceAiReviewProvider, type AiReviewProvider } from "@mushin/integrations";
import { buildTestApp } from "../../test-support/app";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { createStaffModule, createStaffTokens, type StaffRole } from "../staff/index";
import { staffToken } from "../staff/test-fixtures";
import { createAiReviewModule } from "./index";

const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

const TOKEN = "hf_" + "t".repeat(34);
const good = {
  summary: "Bio and handle agree.", extracted: [], matched: ["display_name"], missing: [], contradictions: [], riskIndicators: [],
  recommendation: "needs_human_review", confidence: 0.8,
};

async function setup(provider: AiReviewProvider) {
  const tokens = createStaffTokens("s".repeat(48));
  const staff = createStaffModule({ db, tokens, encryptionKey: TEST_KEY });
  const noop = async () => {};
  const app = await buildTestApp({
    guards: { customer: noop, idempotent: noop },
    modules: [staff.module, createAiReviewModule({ db, provider, requireStaff: staff.requireStaff })],
  });
  const as = async (role: StaffRole) => {
    const acct = await staff.createStaffAccount({ email: `${role}-${randomUUID().slice(0, 6)}@mushin.pk`, name: role, role });
    return { authorization: `Bearer ${await staffToken(tokens, acct.id, role)}` };
  };
  return { app, as };
}

function fakeHf() {
  const bodies: string[] = [];
  const fetch = (async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(good) } }] }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  const provider = new HuggingFaceAiReviewProvider({ token: TOKEN, model: "org/model", revision: null, tasks: ["creator_checks"], dailyCallCap: 10, minConfidence: 0.6, fetch });
  return { provider, bodies };
}

describe("staff AI review routes (CP-3)", () => {
  it("permission matrix: status for Admin and Super Admin, requests for every reviewer, nothing without a staff token", async () => {
    const off = createAiReviewProvider({ enabled: false, token: null, model: null, revision: null, tasks: [], dailyCallCap: 0, minConfidence: 0.6 });
    const { app, as } = await setup(off);
    const id = await addCreator(db, { displayName: "Matrix Creator", profiles: [{ followers: 20_000, bio: "Food" }] });
    const [support, admin, superAdmin] = [await as("support"), await as("admin"), await as("super_admin")];
    const status = (h?: Record<string, string>) => app.inject({ method: "GET", url: "/admin/v1/ai-review/status", ...(h ? { headers: h } : {}) });
    const ask = (h?: Record<string, string>) => app.inject({ method: "POST", url: `/admin/v1/ai-review/creators/${id}`, ...(h ? { headers: h } : {}) });

    expect((await status()).statusCode).toBe(401);
    expect((await ask()).statusCode).toBe(401);
    expect((await status({ authorization: "Bearer forged" })).statusCode).toBe(401);
    expect((await status(support)).statusCode).toBe(403);
    for (const h of [admin, superAdmin]) expect((await status(h)).json()).toMatchObject({ mode: "disabled", token: "missing", health: "off" });
    for (const h of [support, admin, superAdmin]) {
      const r = await ask(h);
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({ outcome: { kind: "manual", reason: "not_configured" }, advisoryOnly: true });
    }
    expect((await app.inject({ method: "POST", url: "/admin/v1/ai-review/creators/not-a-uuid", headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: `/admin/v1/ai-review/creators/${randomUUID()}`, headers: admin })).statusCode).toBe(404);
  });

  it("an enabled provider gives advice tied to the case, audits it without the evidence, and changes nothing on the creator", async () => {
    const { provider, bodies } = fakeHf();
    const { app, as } = await setup(provider);
    const id = await addCreator(db, { displayName: "Advice Creator", profiles: [{ followers: 30_000, bio: "Food vlogs, email me at chef@gmail.com" }] });
    const [before] = await ownerQuery<{ row: string }>(`select row_to_json(c)::text row from gcp.creators c where id = '${id}'`);
    const support = await as("support");

    const r = await app.inject({ method: "POST", url: `/admin/v1/ai-review/creators/${id}`, headers: support });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ advisoryOnly: true, outcome: { kind: "advisory", result: { recommendation: "needs_human_review" }, meta: { model: "org/model", caseId: id, task: "creator_checks" } } });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain("Advice Creator");
    expect(bodies[0]).not.toContain("chef@gmail.com");
    expect(JSON.stringify(r.json())).not.toContain(TOKEN);

    const [after] = await ownerQuery<{ row: string }>(`select row_to_json(c)::text row from gcp.creators c where id = '${id}'`);
    expect(after?.row).toBe(before?.row);
    const audit = await ownerQuery<{ action: string; target_id: string; metadata: Record<string, unknown> }>(
      `select action, target_id, metadata from staff.audit_log where action = 'ai_review.requested'`);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ target_id: id, metadata: { task: "creator_checks", outcome: "advisory", recommendation: "needs_human_review", model: "org/model" } });
    expect(JSON.stringify(audit[0]?.metadata)).not.toContain("Food vlogs");

    // Stage 4 (scope 20.9): a re-run after the case changed is a new entry next to the first, each tied to its case version.
    await ownerQuery(`update gcp.creators set city = 'Lahore', updated_at = updated_at + interval '1 second' where id = '${id}'`);
    const again = await app.inject({ method: "POST", url: `/admin/v1/ai-review/creators/${id}`, headers: support });
    const history = await ownerQuery<{ v: string }>(`select metadata->>'caseVersion' v from staff.audit_log where action = 'ai_review.requested' order by created_at`);
    expect(history.map((x) => x.v)).toEqual([r.json().outcome.meta.caseVersion, again.json().outcome.meta.caseVersion]);
    expect(new Set(history.map((x) => x.v)).size).toBe(2);
  });

  it("possible minors, hidden creators and reserved creators are never sent to the model", async () => {
    const { provider, bodies } = fakeHf();
    const { app, as } = await setup(provider);
    const minor = await addCreator(db, { displayName: "Minor Creator", profiles: [{ followers: 20_000, bio: "School vlogs" }] });
    const hidden = await addCreator(db, { displayName: "Hidden Creator", profiles: [{ followers: 20_000, bio: "Food" }] });
    const reserved = await addCreator(db, { displayName: "Reserved Creator", profiles: [{ followers: 20_000, bio: "Food" }] });
    await ownerQuery(`update gcp.creators set is_minor = true where id = '${minor}'`);
    await ownerQuery(`update gcp.creators set hidden_at = now(), hidden_reason = 'test' where id = '${hidden}'`);
    const ws = await createTestWorkspace();
    await ownerQuery(`update gcp.creators set exclusive_workspace_id = '${ws.workspaceId}', exclusive_until = now() + interval '30 days' where id = '${reserved}'`);
    const admin = await as("admin");

    for (const id of [minor, hidden, reserved]) {
      const r = await app.inject({ method: "POST", url: `/admin/v1/ai-review/creators/${id}`, headers: admin });
      expect(r.json()).toEqual({ outcome: { kind: "manual", reason: "protected_case" }, advisoryOnly: true });
    }
    expect(bodies).toHaveLength(0);
    const audit = await ownerQuery<{ n: number }>(`select count(*)::int n from staff.audit_log where action = 'ai_review.requested' and metadata->>'reason' = 'protected_case'`);
    expect(audit[0]?.n).toBe(3);
  });
});
