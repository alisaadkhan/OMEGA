import { randomUUID } from "node:crypto";
import { AppError, type TenantContext } from "@mushin/core";
import { describe, expect, it } from "vitest";
import { createCustomerGuard } from "../auth/customer-guard";
import type { CustomerIdentity } from "../auth/customer-token";
import { buildTestApp, noGuards } from "../test-support/app";
import { MemoryRateLimiter } from "./memory";
import { ipRateLimitHook } from "./plugin";
import { bucketsFromConfig, limitPaidStart, type RateLimitBuckets } from "./types";

const buckets: RateLimitBuckets = {
  ip: { limit: 3, windowSeconds: 60 },
  user: { limit: 2, windowSeconds: 60 },
  auth: { limit: 1, windowSeconds: 60 },
  ai: { limit: 1, windowSeconds: 60 }, lookup: { limit: 1, windowSeconds: 60 },
  jobs: { limit: 1, windowSeconds: 3600 },
  workspaceJobs: { limit: 2, windowSeconds: 3600 }, callback: { limit: 1000, windowSeconds: 3600 },
  claim: { limit: 1000, windowSeconds: 3600 }, verify: { limit: 1000, windowSeconds: 3600 },
};

describe("MemoryRateLimiter", () => {
  it("allows up to the limit then reports retry-after, and resets after the window", async () => {
    let now = 0;
    const rl = new MemoryRateLimiter(buckets, () => now);
    expect((await rl.limit("user", "u1")).allowed).toBe(true);
    expect((await rl.limit("user", "u1")).allowed).toBe(true);
    const blocked = await rl.limit("user", "u1");
    expect(blocked).toEqual({ allowed: false, retryAfterSeconds: 60 });
    expect((await rl.limit("user", "u2")).allowed).toBe(true);
    now = 61_000;
    expect((await rl.limit("user", "u1")).allowed).toBe(true);
  });
});

describe("IP rate limit hook", () => {
  it("returns 429 with Retry-After and skips health checks", async () => {
    const app = await buildTestApp({ onRequestHooks: [ipRateLimitHook(new MemoryRateLimiter(buckets))] });
    for (let i = 0; i < 3; i++) expect((await app.inject({ method: "GET", url: "/v1/x" })).statusCode).toBe(404);
    const limited = await app.inject({ method: "GET", url: "/v1/x" });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBe("60");
    expect(limited.json().error.code).toBe("RATE_LIMITED");
    expect((await app.inject({ method: "GET", url: "/health/live" })).statusCode).toBe(200);
  });

  it("uses the stricter auth bucket for staff auth routes", async () => {
    const app = await buildTestApp({ onRequestHooks: [ipRateLimitHook(new MemoryRateLimiter(buckets))] });
    expect((await app.inject({ method: "POST", url: "/admin/v1/auth/login" })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/admin/v1/auth/login" })).statusCode).toBe(429);
  });

  it("never rate-limits payment webhooks", async () => {
    const app = await buildTestApp({
      onRequestHooks: [ipRateLimitHook(new MemoryRateLimiter(buckets))],
      modules: [{ name: "hook", register: (a) => void a.post("/webhooks/paddle", async () => ({ ok: true })) }],
    });
    for (let i = 0; i < 5; i++) expect((await app.inject({ method: "POST", url: "/webhooks/paddle" })).statusCode).toBe(200);
  });

  it("cannot dodge the auth bucket with encoded or dot-segment paths", async () => {
    for (const variant of ["/admin/v1/%61uth/login", "/%61dmin/v1/auth/login", "/admin/v1/auth/./login"]) {
      const app = await buildTestApp({
        onRequestHooks: [ipRateLimitHook(new MemoryRateLimiter(buckets))],
        modules: [{ name: "login", register: (a) => void a.post("/admin/v1/auth/login", async () => ({ ok: true })) }],
      });
      expect((await app.inject({ method: "POST", url: variant })).statusCode).toBe(200);
      expect((await app.inject({ method: "POST", url: variant })).statusCode).toBe(429);
    }
  });
});

describe("signed-in requests are limited per account, not per address (overnight CP-2)", () => {
  // ip limit 3, user limit 2 (buckets above). Two accounts share one address, as behind an office or carrier NAT.
  async function shared() {
    const limiter = new MemoryRateLimiter(buckets);
    const customer = createCustomerGuard({
      verify: async (token) => {
        if (!token.startsWith("good-")) throw new AppError("UNAUTHENTICATED", "Invalid token");
        return { userId: token.slice(5), email: `${token.slice(5)}@e2e.test`, fullName: null } satisfies CustomerIdentity;
      },
      resolveTenant: async (identity, requestId): Promise<TenantContext> => ({ requestId, userId: identity.userId, workspaceId: randomUUID(), role: "owner" }),
      limiter,
    });
    const app = await buildTestApp({
      onRequestHooks: [ipRateLimitHook(limiter)],
      guards: { ...noGuards(), customer },
      modules: [{
        name: "probe",
        register(a, guards) {
          a.get("/v1/private", { preHandler: guards.customer }, async () => ({ ok: true }));
          a.get("/v1/public", async () => ({ ok: true }));
        },
      }],
    });
    const get = async (url: string, token?: string) =>
      (await app.inject({ method: "GET", url, headers: token ? { authorization: `Bearer ${token}` } : {} })).statusCode;
    return { get };
  }

  it("gives each signed-in account its own allowance on guarded routes", async () => {
    const { get } = await shared();
    // Six signed-in requests from one address pass (twice the address limit); each account stops at its own limit.
    for (const user of ["a", "b", "c"]) for (let i = 0; i < 2; i++) expect(await get("/v1/private", `good-${user}`)).toBe(200);
    expect(await get("/v1/private", "good-a")).toBe(429);
    // The address allowance was not spent by them: an anonymous request still gets through.
    expect(await get("/v1/public")).toBe(200);
  });

  it("charges forged tokens to the address, so they cannot flood a guarded route", async () => {
    const { get } = await shared();
    for (let i = 0; i < 3; i++) expect(await get("/v1/private", `forged-${i}`)).toBe(401);
    expect(await get("/v1/private", "forged-x")).toBe(429);
    // Requests without a token were limited there all along.
    expect(await get("/v1/private")).toBe(429);
  });

  it("keeps the address limit on public routes even when a token is sent", async () => {
    const { get } = await shared();
    for (let i = 0; i < 3; i++) expect(await get("/v1/public", "good-a")).toBe(200);
    expect(await get("/v1/public", "good-a")).toBe(429);
  });
});

describe("limitPaidStart", () => {
  it("counts a paid start against the user and the workspace, so extra members cannot exceed the workspace cap", async () => {
    const rl = new MemoryRateLimiter(buckets);
    await limitPaidStart(rl, { userId: "a", workspaceId: "w" });
    await expect(limitPaidStart(rl, { userId: "a", workspaceId: "w" })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await limitPaidStart(rl, { userId: "b", workspaceId: "w" });
    // Member c has its own user allowance but the workspace has used its 2 starts.
    await expect(limitPaidStart(rl, { userId: "c", workspaceId: "w" })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await limitPaidStart(rl, { userId: "d", workspaceId: "other" });
  });
});

describe("bucketsFromConfig", () => {
  it("derives ip/user buckets from config and fixed auth and ai buckets", () => {
    expect(bucketsFromConfig({ windowMs: 30_000, maxRequests: 50 })).toEqual({
      ip: { limit: 50, windowSeconds: 30 },
      user: { limit: 50, windowSeconds: 30 },
      auth: { limit: 5, windowSeconds: 60 },
      ai: { limit: 20, windowSeconds: 60 },
      lookup: { limit: 30, windowSeconds: 60 },
      jobs: { limit: 20, windowSeconds: 3600 },
      workspaceJobs: { limit: 100, windowSeconds: 3600 },
      callback: { limit: 5, windowSeconds: 3600 },
      claim: { limit: 10, windowSeconds: 3600 },
      verify: { limit: 20, windowSeconds: 3600 },
    });
  });
});
