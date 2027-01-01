import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApiError, readApiResponse, waitWords } from "./http";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

describe("readApiResponse", () => {
  it("returns parsed data on success", async () => {
    expect(await readApiResponse(json(200, { n: 1 }), z.object({ n: z.number() }))).toEqual({ n: 1 });
  });

  it("throws ApiError from the error envelope", async () => {
    const res = json(402, { error: { code: "INSUFFICIENT_CREDITS", message: "Not enough credits", requestId: "r9" } });
    await expect(readApiResponse(res, z.object({}))).rejects.toMatchObject({
      name: "ApiError",
      code: "INSUFFICIENT_CREDITS",
      status: 402,
      requestId: "r9",
      message: "Not enough credits",
    });
  });

  it("handles non-envelope failures and unexpected success bodies", async () => {
    const proxyError = new Response("<html>Bad gateway</html>", { status: 502, headers: { "x-request-id": "r1" } });
    await expect(readApiResponse(proxyError, z.object({}))).rejects.toBeInstanceOf(ApiError);
    await expect(readApiResponse(json(200, { n: "x" }), z.object({ n: z.number() }))).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it("says a 429 in plain words, with the wait from Retry-After, and never the raw status", async () => {
    const res = json(429, { error: { code: "RATE_LIMITED", message: "Too many requests. Please slow down.", requestId: "r2", details: { retryAfterSeconds: 90 } } }, { "retry-after": "45" });
    const err = (await readApiResponse(res, z.object({})).catch((e: unknown) => e)) as ApiError;
    expect(err).toMatchObject({ code: "RATE_LIMITED", status: 429, message: "Too many tries right now. Please wait 45 seconds and try again." });
    expect(err.retryAt).toBeGreaterThan(Date.now() + 40_000);
    expect(err.message).not.toMatch(/429|Too Many Requests|slow down/i);
    // Without the header, the body's retryAfterSeconds; without either, a minute.
    const noHeader = (await readApiResponse(json(429, { error: { code: "RATE_LIMITED", message: "x", requestId: "r", details: { retryAfterSeconds: 300 } } }), z.object({})).catch((e: unknown) => e)) as ApiError;
    expect(noHeader.message).toBe("Too many tries right now. Please wait 5 minutes and try again.");
    expect(waitWords(5)).toBe("5 seconds");
    expect(waitWords(61)).toBe("1 minute");
    expect(waitWords(4000)).toBe("a few minutes");
  });

  it("words a failure without an error body plainly, never with its status code", async () => {
    for (const [status, words] of [[500, /went wrong on our side/], [403, /don't have access/], [409, /changed in the meantime/]] as const) {
      const err = (await readApiResponse(new Response("oops", { status }), z.object({})).catch((e: unknown) => e)) as ApiError;
      expect(err.message).toMatch(words);
      expect(err.message).not.toMatch(/\d{3}/);
    }
  });
});
