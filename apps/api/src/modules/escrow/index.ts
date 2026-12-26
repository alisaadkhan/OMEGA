import type { Db } from "@mushin/db";
import type { AppModule, PreHandler } from "../../http/types";
import { maskOrderText } from "../creator-portal/index";
import { isVisibleCreator, lockedForWorkspace } from "../creators/index";
import type { StaffAction } from "../staff/index";
import { createDeals } from "./deals";
import { createEscrowJobs } from "./jobs";
import { createPayouts } from "./payouts";
import { registerDealRoutes } from "./routes";
import { registerEscrowStaffRoutes } from "./staff-routes";

export { createEscrowJobs } from "./jobs";

/**
 * Escrow marketplace (Stage 3, CP-5): brand deals, the creator side of an order, payouts, and the /_omega_ escrow
 * consoles. Live money is off until the founder confirms the policy and turns it on in the database: every money step
 * refuses until then, and no rail but the manual one (staff match a bank statement) exists.
 */
export function createEscrowModule(o: { db: Db; encryptionKey: Buffer; requireStaff: (a: StaffAction) => PreHandler; clock?: () => Date }): { module: AppModule } {
  const clock = o.clock ?? (() => new Date());
  const deals = createDeals({
    db: o.db,
    clock,
    mask: maskOrderText,
    visibleToBrand: (b, creatorId) =>
      o.db.withTenant({ userId: b.userId, workspaceId: b.workspaceId }, async (tx) => (await isVisibleCreator(tx, creatorId)) && !(await lockedForWorkspace(tx, creatorId, clock()))),
  });
  const payouts = createPayouts({ db: o.db, encryptionKey: o.encryptionKey, clock });
  const jobs = createEscrowJobs({ db: o.db, clock });
  return {
    module: {
      name: "escrow",
      register(app, guards) {
        registerDealRoutes(app, guards, { db: o.db, deals, payouts });
        registerEscrowStaffRoutes(app, { db: o.db, payouts, jobs, requireStaff: o.requireStaff, clock });
      },
    },
  };
}
