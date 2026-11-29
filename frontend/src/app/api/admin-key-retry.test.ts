import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { adminRequest, setKeyHandler } from "../admin/adminApi";

// Button sweep (29 Nov): a staff button whose change needs the security key asks for it once and is retried, instead of
// failing after the 5-minute confirmation runs out.
const keyRefusal = () =>
  new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "This action needs your security key.", details: { reason: "hardware_key_required" } } }), { status: 403, headers: { "content-type": "application/json" } });
const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
const schema = z.object({ ok: z.boolean() });

afterEach(() => {
  setKeyHandler(null);
  vi.unstubAllGlobals();
});

describe("staff calls that need the security key", () => {
  it("ask for the key once and retry; two calls at once share one prompt", async () => {
    const calls: string[] = [];
    let refused = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      return refused++ < 2 ? keyRefusal() : ok();
    }));
    const prompt = vi.fn(async () => true);
    setKeyHandler(prompt);
    const [a, b] = await Promise.all([adminRequest("/admin/v1/ops/alerts/test", schema, { method: "POST", body: {} }), adminRequest("/admin/v1/ops/jobs/x/retry", schema, { method: "POST", body: {} })]);
    expect([a, b]).toEqual([{ ok: true }, { ok: true }]);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(4);
  });

  it("show the refusal when the key is not confirmed, and never prompt for other 403s or the security endpoints", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => keyRefusal()));
    const prompt = vi.fn(async () => false);
    setKeyHandler(prompt);
    await expect(adminRequest("/admin/v1/ops/alerts/test", schema, { method: "POST", body: {} })).rejects.toMatchObject({ status: 403 });
    expect(prompt).toHaveBeenCalledTimes(1);
    await expect(adminRequest("/admin/v1/security/keys/options", schema, { method: "POST" })).rejects.toMatchObject({ status: 403 });
    expect(prompt).toHaveBeenCalledTimes(1);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "No permission" } }), { status: 403 })));
    await expect(adminRequest("/admin/v1/staff", schema)).rejects.toMatchObject({ status: 403 });
    expect(prompt).toHaveBeenCalledTimes(1);
  });
});
