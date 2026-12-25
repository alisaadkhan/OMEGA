import type { FastifyRequest } from "fastify";
import { AppError, type TenantContext } from "@mushin/core";
import { bearerToken } from "../http/bearer";
import type { PreHandler } from "../http/types";
import { rateLimitError, type RateLimiter } from "../rate-limit/types";
import type { CustomerIdentity, CustomerTokenVerifier } from "./customer-token";

declare module "fastify" {
  interface FastifyRequest {
    customer: CustomerIdentity | null;
    tenant: TenantContext | null;
  }
}

/** `workspaceId`: the workspace the client asked for (X-Workspace-Id); honoured only if the user is a member. */
/** `twoStepExempt`: the one route that mirrors two-step state from the Auth server (it must work before the second step). */
export type ResolveTenant = (identity: CustomerIdentity, requestId: string, workspaceId?: string, opts?: { twoStepExempt?: boolean }) => Promise<TenantContext>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createCustomerGuard(o: {
  verify: CustomerTokenVerifier;
  resolveTenant: ResolveTenant;
  limiter: RateLimiter;
}): PreHandler {
  return async (req, reply) => {
    const token = bearerToken(req);
    if (!token) throw new AppError("UNAUTHENTICATED", "Authentication required");
    let identity: CustomerIdentity;
    try {
      identity = await o.verify(token);
    } catch (err) {
      // These routes skip the per-IP bucket for signed-in requests, so a rejected token is charged to the address like
      // an anonymous request: a flood of forged tokens is limited exactly as before.
      const ip = await o.limiter.limit("ip", req.ip);
      if (!ip.allowed) throw rateLimitError(ip.retryAfterSeconds);
      throw err;
    }
    const r = await o.limiter.limit("user", identity.userId);
    if (!r.allowed) throw rateLimitError(r.retryAfterSeconds);
    req.customer = identity;
    const asked = req.headers["x-workspace-id"];
    if (asked !== undefined && (typeof asked !== "string" || !UUID.test(asked))) {
      throw new AppError("VALIDATION_FAILED", "X-Workspace-Id must be a workspace id", { field: "x-workspace-id" });
    }
    const exempt = (req.routeOptions.config as { twoStepExempt?: boolean } | undefined)?.twoStepExempt === true;
    req.tenant = await o.resolveTenant(identity, req.id, asked?.toLowerCase(), exempt ? { twoStepExempt: true } : undefined);
    // The workspace this request acted in, so the client can confirm it is the one on screen (audit SEC-04).
    void reply.header("x-workspace-id", req.tenant.workspaceId);
  };
}

export function tenantOf(req: FastifyRequest): TenantContext {
  if (!req.tenant) throw new AppError("UNAUTHENTICATED", "Authentication required");
  return req.tenant;
}
