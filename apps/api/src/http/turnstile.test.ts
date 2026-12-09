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

  it("accepts a token only for its own form and, when sites are listed, only from those sites (audit 7 Dec)", async () => {
    const reply = (body: object) => vi.fn(async () => new Response(JSON.stringify({ success: true, ...body }), { status: 200 })) as unknown as typeof fetch;
    const sites = { hostnames: ["mushin.site"] };
    await expect(createHumanCheck("secret", reply({ action: "free_trial", hostname: "mushin.site" }), sites)({ captchaToken: token }, null, "free_trial")).resolves.toEqual({});
    await expect(createHumanCheck("secret", reply({ action: "sign_in", hostname: "mushin.site" }), sites)({ captchaToken: token }, null, "free_trial")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(createHumanCheck("secret", reply({ action: "free_trial", hostname: "evil.example" }), sites)({ captchaToken: token }, null, "free_trial")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(createHumanCheck("secret", reply({ action: "free_trial", hostname: "evil.example" }))({ captchaToken: token }, null, "free_trial")).resolves.toEqual({});
    // Cloudflare's test keys answer for any site and action.
    await expect(createHumanCheck("secret", reply({ action: "", hostname: "example.com", metadata: { result_with_testing_key: true } }), sites)({ captchaToken: token }, null, "free_trial")).resolves.toEqual({});
  });

  it("reads the site setting however it was typed, and says why it refused (9 Dec: a re-saved setting blocked staff sign-in)", async () => {
    const reply = (body: object) => vi.fn(async () => new Response(JSON.stringify({ success: true, ...body }), { status: 200 })) as unknown as typeof fetch;
    for (const typed of ["https://www.mushiniq.com/", "mushiniq.com", " WWW.MushinIQ.com ", "https://mushiniq.com/_omega_"]) {
      await expect(createHumanCheck("secret", reply({ action: "staff_sign_in", hostname: "www.mushiniq.com" }), { hostnames: [typed] })({ captchaToken: token }, null, "staff_sign_in")).resolves.toEqual({});
    }
    const refused: Record<string, unknown>[] = [];
    const check = createHumanCheck("secret", reply({ action: "staff_sign_in", hostname: "mushiniq.com.evil.example" }), { hostnames: ["mushiniq.com"], onRefused: (w) => refused.push(w) });
    await expect(check({ captchaToken: token }, null, "staff_sign_in")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(refused).toEqual([expect.objectContaining({ hostname: "mushiniq.com.evil.example", sites: ["mushiniq.com"], action: "staff_sign_in" })]);
  });
});
