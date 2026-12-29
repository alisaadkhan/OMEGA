import type { FastifyInstance, FastifyReply, FastifyRequest, onRequestAsyncHookHandler } from "fastify";

export type PreHandler = (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
/**
 * `customer`: a signed-in person acting in a brand workspace (provisioned on first visit, unless they are a creator).
 * `account`: a signed-in person acting as themselves (the creator portal, /v1/account): no workspace is made or read.
 * Without `account` (tests) the customer guard is used.
 */
export type Guards = { customer: PreHandler; idempotent: PreHandler; account?: PreHandler };
export type AppModule = { name: string; register(app: FastifyInstance, guards: Guards): void };
export type ReadinessCheck = { name: string; check: () => Promise<"ok" | "skipped"> };
export type OnRequestHook = onRequestAsyncHookHandler;
