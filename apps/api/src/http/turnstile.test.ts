import { describe, expect, it, vi } from "vitest";
import { createHumanCheck } from "./turnstile";

const answer = (success: boolean) => vi.fn(async () => new Response(JSON.stringify({ success }), { status: 200 })) as unknown as typeof fetch;
const token = "x".repeat(40);

describe("createHumanCheck", () => {
  it("without a secret only strips the token", async () => {
    const f = answer(false);
    await expect(createHumanCheck(null, f)({ email: "a@b.co", captchaToken: token }, "1.1.1.1")).resolves.toEqual({ email: "a@b.co" });
    expect(f).not.toHaveBeenCalled();
  });

  it("rejects a missing or bad-shaped token without calling Cloudflare", async () => {
    const f = answer(true);
    const check = createHumanCheck("secret", f);
    await expect(check({ email: "a@b.co" }, null)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(check({ email: "a@b.co", captchaToken: 5 }, null)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(f).not.toHaveBeenCalled();
  });

  it("passes the form on when Cloudflare says success, sending secret, token and ip", async () => {
    const f = answer(true);
    await expect(createHumanCheck("secret", f)({ email: "a@b.co", captchaToken: token }, "1.2.3.4")).resolves.toEqual({ email: "a@b.co" });
    const body = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]?.[1].body as URLSearchParams | undefined;
    expect(body?.get("secret")).toBe("secret");
    expect(body?.get("response")).toBe(token);
    expect(body?.get("remoteip")).toBe("1.2.3.4");
  });

  it("rejects when Cloudflare says no, and reports an outage separately", async () => {
    await expect(createHumanCheck("secret", answer(false))({ captchaToken: token }, null)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const down = vi.fn(async () => { throw new Error("network"); }) as unknown as typeof fetch;
    await expect(createHumanCheck("secret", down)({ captchaToken: token }, null)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
  });
});
