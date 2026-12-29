import { asc, eq, sql } from "drizzle-orm";
import { users, workspaceMembers, workspaces, type TenantTx, type UserTx } from "@mushin/db";
import { AppError, type WorkspaceRole } from "@mushin/core";

export type Membership = { workspaceId: string; role: WorkspaceRole };

/**
 * The requested workspace if the user is a member of it, or null; without a request, their oldest membership (deleted
 * workspaces have none). Never another workspace than the one requested (audit SEC-04).
 */
export async function findMembership(tx: UserTx | TenantTx, userId: string, requested?: string): Promise<Membership | null> {
  const rows = await tx
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, userId))
    .orderBy(asc(workspaceMembers.createdAt));
  return requested === undefined ? (rows[0] ?? null) : (rows.find((r) => r.workspaceId === requested) ?? null);
}

/** Serializes provisioning per user inside the current transaction. */
export async function lockUser(tx: UserTx | TenantTx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
}

/** The person's account status and the address the Auth server confirmed (0089); null before their first workspace. */
export async function userAccess(tx: UserTx, userId: string): Promise<{ status: string; email: string; emailConfirmedFor: string | null; mfaEnabled: boolean; sessionsValidAfter: Date | null } | null> {
  const [r] = await tx.select({ status: users.status, email: users.email, emailConfirmedFor: users.emailConfirmedFor, mfaEnabled: users.mfaEnabled, sessionsValidAfter: users.sessionsValidAfter }).from(users).where(eq(users.id, userId));
  return r ?? null;
}

/** Remembers that the Auth server confirmed this address (0089): later requests need no Auth call. */
export async function recordEmailConfirmed(tx: UserTx | TenantTx, userId: string, email: string): Promise<void> {
  await tx.update(users).set({ emailConfirmedAt: new Date(), emailConfirmedFor: email }).where(eq(users.id, userId));
}

/** One active account per email (0164): another identity already using the address is refused, never merged. */
async function emailWrite(write: () => Promise<unknown>): Promise<void> {
  try {
    await write();
  } catch (err) {
    const e = err as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } };
    if ((e.cause?.code ?? e.code) === "23505" && (e.cause?.constraint_name ?? e.constraint_name) === "users_email_key") {
      throw new AppError("CONFLICT", "This email is already used by another MUSHIN account. Sign in with that account instead.", { reason: "email_in_use" }, { cause: err });
    }
    throw err;
  }
}

export async function upsertUser(tx: UserTx | TenantTx, u: { id: string; email: string; displayName: string | null }): Promise<void> {
  await emailWrite(() => tx
    .insert(users)
    .values({ id: u.id, email: u.email, displayName: u.displayName })
    .onConflictDoUpdate({ target: users.id, set: { email: u.email } }));
}

/**
 * Keeps the stored address equal to the Auth server's (29 Dec): after an email change the old address is released, so
 * someone else can register it, and the new one is held (0164).
 */
export async function syncEmail(tx: UserTx, userId: string, email: string): Promise<void> {
  await emailWrite(() => tx.update(users).set({ email }).where(eq(users.id, userId)));
}

/** Marks the person's one free trial as used; false when it already was (they get no second trial). */
export async function claimTrial(tx: TenantTx, userId: string): Promise<boolean> {
  const rows = await tx
    .update(users)
    .set({ trialGrantedAt: sql`now()` })
    .where(sql`${users.id} = ${userId} and ${users.trialGrantedAt} is null`)
    .returning({ id: users.id });
  return rows.length > 0;
}

/**
 * Whether this person still has an unclaimed testing allowance and this workspace is the one it belongs to: the first
 * workspace provisioned for them (the earliest they own). Invited memberships and later workspaces never qualify.
 */
export async function allowancePending(tx: TenantTx, userId: string, workspaceId: string): Promise<boolean> {
  const [row] = await tx.execute<{ pending: boolean }>(sql`
    select (u.testing_allowance_at is null)
       and ${workspaceId}::uuid = (select w.id from wp.workspaces w where w.owner_user_id = u.id order by w.created_at, w.id limit 1) as pending
    from wp.users u where u.id = ${userId}`);
  return row?.pending === true;
}

/** Claims the one testing allowance of this person for this workspace (0061); false when already claimed. */
export async function claimTestingAllowance(tx: TenantTx, userId: string, workspaceId: string): Promise<boolean> {
  const rows = await tx
    .update(users)
    .set({ testingAllowanceAt: sql`now()` })
    .where(sql`${users.id} = ${userId} and ${users.testingAllowanceAt} is null`)
    .returning({ id: users.id });
  if (rows.length === 0) return false;
  await tx.update(workspaces).set({ testingAllowanceSince: sql`now()` }).where(sql`${workspaces.id} = ${workspaceId}`);
  return true;
}

export async function insertWorkspace(tx: TenantTx, w: { id: string; name: string; ownerUserId: string }): Promise<void> {
  await tx.insert(workspaces).values(w);
}

export async function insertMember(tx: TenantTx, m: { workspaceId: string; userId: string; role: WorkspaceRole }): Promise<void> {
  await tx.insert(workspaceMembers).values(m);
}

export async function getMe(tx: TenantTx, ids: { userId: string; workspaceId: string }) {
  const rows = await tx
    .select({
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
      mfaEnabled: users.mfaEnabled,
      preferences: users.preferences,
      legalVersion: users.legalVersion,
      legalAcceptedAt: users.legalAcceptedAt,
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(sql`${workspaceMembers.userId} = ${ids.userId} and ${workspaceMembers.workspaceId} = ${ids.workspaceId}`)
    .limit(1);
  return rows[0] ?? null;
}
