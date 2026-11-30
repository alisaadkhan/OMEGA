import type { Capabilities } from "@mushin/contracts";
import type { Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { Payments } from "@mushin/integrations";
import type { AccessCache } from "./access-cache";

/**
 * What the billing service, its jobs and its webhooks share. Kept in its own file so jobs and webhooks never import the
 * service that imports them (the boundary check refuses import cycles).
 */
export type BillingDeps = { db: Db; payments: Payments; cache: AccessCache; logger: Logger; now?: () => Date; capabilities?: Capabilities; paymentsOpen?: boolean };
