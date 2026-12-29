import type { Db } from "@mushin/db";
import type { DeleteIdentity, TwoStepStatus, VerifyEmail } from "../../auth/auth-admin";
import type { ResolveAccount, ResolveTenant } from "../../auth/customer-guard";
import type { AppModule } from "../../http/types";
import { createPrivacyService } from "./privacy";
import { registerIdentityRoutes } from "./routes";
import { registerAccountRoutes } from "./account-routes";
import { registerPrivacyRoutes } from "./privacy-routes";
import { createIdentityService, type StartTestingAllowance, type StartTrial } from "./service";

export type { StartTrial };
export { createIdentityService };
/** PNG / JPEG / WebP from the first bytes (avatars; creator proof screenshots). */
export { imageTypeOf } from "./routes";

/**
 * `appUrl` builds invitation links; `onWorkspaceErased` clears per-workspace caches (the billing access cache) after a
 * deletion; `deleteIdentity` removes a deleted account's Supabase Auth user (audit SEC-13).
 */
export function createIdentityModule(o: {
  db: Db;
  /** Starts the trial at first sign-in (TRIAL_ACTIVATION=automatic); null when trials need staff approval. */
  autoTrial: StartTrial | null;
  /** Monthly testing credits for a new account's first workspace (0061); null = off. */
  testingAllowance?: StartTestingAllowance | null;
  appUrl?: string;
  verifyEmail?: VerifyEmail | null;
  twoStepStatus?: TwoStepStatus | null;
  deleteIdentity?: DeleteIdentity | null;
  onIdentityDeleteFailed?: (userId: string) => void;
  onWorkspaceErased?: (workspaceId: string) => Promise<void>;
  onAccountDeleted?: (userId: string) => Promise<void>;
}): { resolveTenant: ResolveTenant; resolveAccount: ResolveAccount; module: AppModule } {
  const service = createIdentityService(o.db, o.autoTrial, o.testingAllowance ?? null, o.verifyEmail ?? null);
  const privacy = createPrivacyService({
    db: o.db,
    deleteIdentity: o.deleteIdentity ?? null,
    ...(o.onIdentityDeleteFailed ? { onIdentityDeleteFailed: o.onIdentityDeleteFailed } : {}),
    ...(o.onWorkspaceErased ? { onWorkspaceErased: o.onWorkspaceErased } : {}),
    ...(o.onAccountDeleted ? { onAccountDeleted: o.onAccountDeleted } : {}),
  });
  return {
    resolveTenant: service.resolveTenant,
    resolveAccount: service.resolveAccount,
    module: {
      name: "identity",
      register: (app, guards) => {
        registerIdentityRoutes(app, guards, service, o.db, o.twoStepStatus ?? null);
        registerAccountRoutes(app, guards, service, o.db, o.twoStepStatus ?? null, (o.verifyEmail ?? null) !== null);
        registerPrivacyRoutes(app, guards, privacy);
      },
    },
  };
}
