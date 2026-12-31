import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Db, TenantTx } from "@mushin/db";
import { AppError, type TenantContext } from "@mushin/core";
import type { VerifyEmail } from "../../auth/auth-admin";
import type { CustomerIdentity } from "../../auth/customer-token";
import * as repo from "./repository";

export function workspaceNameFor(identity: CustomerIdentity): string {
  const base = identity.fullName ?? identity.email.split("@")[0] ?? "My";
  return `${base}'s workspace`.slice(0, 120);
}

export type StartTrial = (tx: TenantTx, workspaceId: string) => Promise<void>;
/** Grants the current month of testing credits and schedules the next (0061). */
export type StartTestingAllowance = (tx: TenantTx, workspaceId: string) => Promise<unknown>;

/**
 * `autoTrial` starts the free trial when a person's first own workspace is provisioned (TRIAL_ACTIVATION=automatic).
 * With null (the default setting, "approval", 0050) a new workspace has no trial until MUSHIN staff approve one.
 */
export function createIdentityService(db: Db, autoTrial: StartTrial | null, testingAllowance: StartTestingAllowance | null = null, verifyEmail: VerifyEmail | null = null) {
  /**
   * The monthly testing allowance is granted only to a verified email (owner decision 2026-10-28), read from the Auth
   * server's own record, never from the token. Without the check, or when it fails, nothing is granted (a later visit
   * retries).
   */
  async function emailVerified(userId: string): Promise<boolean> {
    if (!verifyEmail) return false;
    try {
      return (await verifyEmail(userId))?.confirmed === true;
    } catch {
      return false;
    }
  }
  /**
   * Mandatory email verification (owner directive 2026-11-15, 0089): a customer whose email the Auth server has not
   * confirmed gets nothing from the API. The answer is remembered for the confirmed address, so this costs one Auth call
   * per person (and one more after an email change). Without the Auth admin key (development and tests) there is no
   * gate; production requires the key (config, audit SEC-03). Returns the Auth server's confirmed address when a new
   * confirmation must be recorded, else null.
   */
  async function confirmEmail(identity: CustomerIdentity, confirmedFor: string | null): Promise<string | null> {
    if (!verifyEmail || confirmedFor === identity.email) return null;
    let record: Awaited<ReturnType<VerifyEmail>>;
    try {
      record = await verifyEmail(identity.userId);
    } catch (err) {
      throw new AppError("PROVIDER_UNAVAILABLE", "We could not check your email confirmation just now. Please try again in a moment.", { reason: "email_check_unavailable" }, { cause: err });
    }
    // Only the address the Auth server itself confirmed counts, and only when it is the token's address (security
    // review 2026-11-15, as for invitations): a token carrying another address (for example from before an email
    // change) is refused, and signing in again issues one with the confirmed address.
    if (!record?.confirmed || record.email !== identity.email) {
      throw new AppError("FORBIDDEN", "Please confirm your email address first: open the link we sent you, then sign in again.", { reason: "email_not_verified" });
    }
    return record.email;
  }

  /**
   * The checks every signed-in request passes, whichever role it acts in: deleted, suspended, password reset, two-step
   * sign-in, confirmed email. Returns the membership asked for (or the oldest), the account row and a new confirmation.
   */
  async function checkAccess(identity: CustomerIdentity, requested: string | undefined, opts?: { twoStepExempt?: boolean }) {
    const { existing, access } = await db.withUser(identity.userId, async (tx) => ({ existing: await repo.findMembership(tx, identity.userId, requested), access: await repo.userAccess(tx, identity.userId) }));
    // A deleted account stays deleted: signing in again does not bring it (or a fresh workspace) back.
    if (access?.status === "deleted") throw new AppError("FORBIDDEN", "This account was deleted.", { reason: "account_deleted" });
    // Suspended by MUSHIN staff (owner, 22 Nov): nothing is reachable until staff restore the account.
    if (access?.status === "suspended") throw new AppError("FORBIDDEN", "This account is suspended. Contact MUSHIN support to restore it.", { reason: "account_suspended" });
    // Staff reset this person's password (audit 7 Dec): sessions that signed in before it must sign in again.
    if (access?.sessionsValidAfter && (identity.signedInAt === undefined || identity.signedInAt * 1000 < access.sessionsValidAfter.getTime())) {
      throw new AppError("UNAUTHENTICATED", "Your password was reset. Sign in again.", { reason: "session_ended" });
    }
    // Two-step sign-in (0091): a session that has not passed the second step gets nothing for a person who turned it on.
    if (access?.mfaEnabled && identity.aal !== "aal2" && !opts?.twoStepExempt) {
      throw new AppError("FORBIDDEN", "Enter the code from your authenticator app to finish signing in.", { reason: "two_step_required" });
    }
    const newlyConfirmed = await confirmEmail(identity, access?.emailConfirmedFor ?? null);
    if (newlyConfirmed && access) await db.withUser(identity.userId, (tx) => repo.recordEmailConfirmed(tx, identity.userId, newlyConfirmed));
    // The token's address passed the confirmation check above; after an email change it replaces the stored one.
    if (access && access.email !== identity.email) await db.withUser(identity.userId, (tx) => repo.syncEmail(tx, identity.userId, identity.email));
    return { existing, access, newlyConfirmed };
  }

  /**
   * Roles (29 Dec): one sign-in identity can hold a brand role (a workspace membership), a creator role (a
   * creator.accounts row) and nothing else; staff are separate accounts (staff.staff_users). Account-level requests
   * (the creator portal, /v1/account) pass the same checks but never create a workspace: only the person's own wp.users
   * row is made, once.
   */
  async function resolveAccount(identity: CustomerIdentity, _requestId: string, opts?: { twoStepExempt?: boolean }): Promise<void> {
    const { access, newlyConfirmed } = await checkAccess(identity, undefined, opts);
    if (access) return;
    await db.withUser(identity.userId, async (tx) => {
      await repo.lockUser(tx, identity.userId);
      await repo.upsertUser(tx, { id: identity.userId, email: identity.email, displayName: identity.fullName });
      if (newlyConfirmed) await repo.recordEmailConfirmed(tx, identity.userId, newlyConfirmed);
    });
  }

  /** True when this identity already uses the creator portal (it holds a creator account). */
  const isCreator = (userId: string) => db.withSystem(async (tx) => (await tx.execute(sql`select 1 from creator.accounts where user_id = ${userId}`)).length > 0);

  async function resolveTenant(identity: CustomerIdentity, requestId: string, requested?: string, opts?: { twoStepExempt?: boolean }): Promise<TenantContext> {
    const { existing, access, newlyConfirmed } = await checkAccess(identity, requested, opts);
    if (existing) return { requestId, userId: identity.userId, ...existing };
    // A workspace was asked for and this person is not (or no longer) a member: refuse, never switch silently to
    // another workspace (audit SEC-04). The client drops its stale selection and asks again without one.
    if (requested !== undefined) {
      throw new AppError("FORBIDDEN", "You don't have access to that team (any more). Choose another team.", { reason: "workspace_access_denied", workspaceId: requested });
    }

    // One account is a brand OR a creator, never both (owner, 30 Dec): a creator account never gets a brand workspace;
    // a person without a creator account gets one on first visit, as before.
    if (await isCreator(identity.userId)) {
      throw new AppError("FORBIDDEN", "This is a creator account. To hire creators, sign up for a brand account with a different email.", { reason: "brand_not_enabled" });
    }
    // Signed up as a creator but the creator account is not set up yet (owner, 31 Dec): no brand workspace is opened,
    // or the one-role rule would then refuse the creator account. The app sends the person to creator set-up. The flag
    // only withholds; an existing membership was already returned above, and a creator account still needs its own step.
    if (identity.intendedRole === "creator") {
      throw new AppError("FORBIDDEN", "This account was opened as a creator account. Finish setting up your creator profile.", { reason: "creator_signup_pending" });
    }
    const workspaceId = randomUUID();
    // Checked before the transaction, so no lock is held during the call to the Auth server.
    const verified = testingAllowance ? await emailVerified(identity.userId) : false;
    const membership = await db.withTenant({ userId: identity.userId, workspaceId }, async (tx) => {
      await repo.lockUser(tx, identity.userId);
      const raced = await repo.findMembership(tx, identity.userId);
      if (raced) return raced;
      await repo.upsertUser(tx, { id: identity.userId, email: identity.email, displayName: identity.fullName });
      if (newlyConfirmed && !access) await repo.recordEmailConfirmed(tx, identity.userId, newlyConfirmed);
      await repo.insertWorkspace(tx, { id: workspaceId, name: workspaceNameFor(identity), ownerUserId: identity.userId });
      await repo.insertMember(tx, { workspaceId, userId: identity.userId, role: "owner" });
      // One free trial per person: a workspace provisioned after deleting or leaving an earlier one starts without it.
      if (autoTrial && (await repo.claimTrial(tx, identity.userId))) await autoTrial(tx, workspaceId);
      // One monthly testing allowance per person (0061), on the workspace provisioned for them; invited members and
      // workspaces created later never get another. Same transaction: a failed provisioning grants nothing.
      if (testingAllowance && verified && (await repo.claimTestingAllowance(tx, identity.userId, workspaceId))) await testingAllowance(tx, workspaceId);
      return { workspaceId, role: "owner" as const };
    });
    return { requestId, userId: identity.userId, ...membership };
  }

  async function getMe(ctx: TenantContext) {
    // A person who verifies their email after the first workspace was provisioned gets the allowance on their next visit.
    // The claim is one conditional update under the person's lock, so retries and concurrent visits grant it once.
    if (testingAllowance && (await db.withTenant(ctx, (tx) => repo.allowancePending(tx, ctx.userId, ctx.workspaceId))) && (await emailVerified(ctx.userId))) {
      await db.withTenant(ctx, async (tx) => {
        await repo.lockUser(tx, ctx.userId);
        if ((await repo.allowancePending(tx, ctx.userId, ctx.workspaceId)) && (await repo.claimTestingAllowance(tx, ctx.userId, ctx.workspaceId))) await testingAllowance(tx, ctx.workspaceId);
      });
    }
    return db.withTenant(ctx, (tx) => repo.getMe(tx, ctx));
  }

  /** Switching roles is not allowed (owner, 30 Dec): one account is a brand OR a creator. Kept so old clients get a clear answer. */
  const enableBrand = async (): Promise<never> => {
    throw new AppError("FORBIDDEN", "An account is either a brand or a creator. Use a different email for the other one.", { reason: "one_role_per_account" });
  };

  return { resolveTenant, resolveAccount, enableBrand, getMe };
}
