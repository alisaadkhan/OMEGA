import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { acceptLegalSchema, accountResponseSchema, LEGAL_VERSION } from "@mushin/contracts";
import { AppError } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { TwoStepStatus } from "../../auth/auth-admin";
import type { CustomerIdentity } from "../../auth/customer-token";
import type { Guards } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import type { createIdentityService } from "./service";

type UserRow = {
  email: string; display_name: string | null; mfa_enabled: boolean; legal_version: string | null; legal_accepted_at: Date | string | null;
  email_confirmed_for: string | null; brand: boolean;
};
type RoleRow = { creator_status: "active" | "suspended" | null; creator_verified: boolean; staff: boolean };

/**
 * Account-level routes (29 Dec): the identity itself, whichever dashboard it is using. They run on the account guard, so
 * the creator portal can read roles, accept the Terms and sync two-step sign-in without a brand workspace being made.
 * `emailGate`: production confirms emails (0089); a staff role is reported only for the address the Auth server confirmed.
 */
export function registerAccountRoutes(app: FastifyInstance, guards: Guards, service: ReturnType<typeof createIdentityService>, db: Db, twoStepStatus: TwoStepStatus | null, emailGate: boolean) {
  const auth = guards.account ?? guards.customer;
  const who = (req: FastifyRequest): CustomerIdentity => {
    if (!req.customer) throw new AppError("UNAUTHENTICATED", "Authentication required");
    return req.customer;
  };

  async function account(identity: CustomerIdentity) {
    // The person's own row and memberships under their own RLS context; creator and staff facts as the system.
    const [u] = await db.withUser(identity.userId, (tx) => tx.execute<UserRow>(sql`
      select u.email, u.display_name, u.mfa_enabled, u.legal_version, u.legal_accepted_at, u.email_confirmed_for,
        exists (select 1 from wp.workspace_members m where m.user_id = u.id) as brand
      from wp.users u where u.id = ${identity.userId}`));
    if (!u) throw new AppError("NOT_FOUND", "Account not found");
    const [x] = await db.withSystem((tx) => tx.execute<RoleRow>(sql`
      select (select a.status from creator.accounts a where a.user_id = ${identity.userId}) as creator_status,
        exists (select 1 from creator.accounts a join creator.claims c on c.account_id = a.id
                where a.user_id = ${identity.userId} and c.relationship = 'owner' and c.state in ('verified_anchor', 'auto_verified_via_anchor')) as creator_verified,
        exists (select 1 from staff.staff_users s where lower(s.email) = lower(${u.email}) and s.status = 'active') as staff`));
    const r = { ...u, creator_status: x?.creator_status ?? null, creator_verified: x?.creator_verified === true, staff: x?.staff === true };
    // A staff account is named only to the person whose email the Auth server confirmed is that address.
    const confirmed = !emailGate || (r.email_confirmed_for !== null && r.email_confirmed_for.toLowerCase() === r.email.toLowerCase());
    const acceptedAt = r.legal_accepted_at === null ? null : new Date(r.legal_accepted_at).toISOString();
    return {
      user: { id: identity.userId, email: r.email, displayName: r.display_name, twoStepEnabled: r.mfa_enabled },
      roles: {
        brand: { enabled: r.brand },
        creator: { enabled: r.creator_status !== null, status: r.creator_status, verified: r.creator_status === "active" && r.creator_verified },
        staff: { enabled: r.staff && confirmed },
      },
      legal: { acceptedVersion: r.legal_version, acceptedAt, currentVersion: LEGAL_VERSION },
    };
  }
  app.get("/v1/account", { preHandler: auth }, async (req, reply) => sendOk(reply, accountResponseSchema, await account(who(req))));

  // The Terms and Privacy Policy (UX-01) are accepted once per person, from either dashboard.
  app.post("/v1/account/legal-acceptance", { preHandler: auth }, async (req, reply) => {
    const identity = who(req);
    const { version } = parseInput(acceptLegalSchema, req.body);
    await db.withUser(identity.userId, (tx) => tx.execute(sql`update wp.users set legal_version = ${version}, legal_accepted_at = now() where id = ${identity.userId}`));
    return sendOk(reply, accountResponseSchema, await account(identity));
  });

  // As /v1/me/two-step/sync: the stored state is copied from the Auth server's own factor list, never from the request.
  app.post("/v1/account/two-step/sync", { preHandler: auth, config: { twoStepExempt: true } }, async (req, reply) => {
    const identity = who(req);
    if (!twoStepStatus) throw new AppError("PROVIDER_UNAVAILABLE", "Two-step sign-in can't be checked right now. Please try again later.", { reason: "two_step_unavailable" });
    let on: boolean;
    try {
      on = await twoStepStatus(identity.userId);
    } catch (err) {
      throw new AppError("PROVIDER_UNAVAILABLE", "We could not reach the sign-in service. Please try again in a moment.", { reason: "two_step_unavailable" }, { cause: err });
    }
    await db.withUser(identity.userId, (tx) => tx.execute(sql`update wp.users set mfa_enabled = ${on} where id = ${identity.userId}`));
    return sendOk(reply, accountResponseSchema, await account(identity));
  });

  // "Use MUSHIN as a brand": the brand role on this same identity (its own workspace; one trial per person, as ever).
  app.post("/v1/account/brand", { preHandler: auth }, async (req, reply) => {
    const identity = who(req);
    await service.enableBrand(identity, req.id);
    return sendOk(reply, accountResponseSchema, await account(identity));
  });
}
