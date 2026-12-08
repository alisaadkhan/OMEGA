import { z } from "zod";
import { isMockPayments, type Payments } from "@mushin/integrations";
import type { AppModule } from "../../http/types";
import { registerMockPaddleRoutes } from "./mock-routes";
import { registerBillingRoutes } from "./routes";
import type { BillingService } from "./service";

export { createCreditEngine } from "./engine";
export type { Actor, Balance, CreditEngine, GrantRequest, HoldRequest, SpendRequest } from "./engine";
export { createBillingService } from "./service";
export type { BillingDeps, BillingService, Customer } from "./service";
export { MemoryAccessCache, noAccessCache } from "./access-cache";
export { assertWithinLimit, giveBackAllowance, resolveLimits, takeAllowance, toEntitlements } from "./limits";
export type { Access, AccessCache } from "./access-cache";
export type { BillingJob } from "./repository";

/** `paymentsOpen` false: no checkout, no plan changes and no mock checkout pages (public deployment without Paddle). */
export type CheckoutConfig = { environment: "sandbox" | "production"; clientToken: string };
const checkoutConfigSchema = z.object({ checkout: z.object({ environment: z.enum(["sandbox", "production"]), clientToken: z.string() }).nullable() });

export function createBillingModule(o: {
  service: BillingService;
  payments: Payments;
  appUrl: string;
  paymentsOpen?: boolean;
  checkout?: CheckoutConfig | null;
  /** True when payment webhooks must be applied in the request (no worker running; live, 8 Dec). */
  applyWebhooksInline?: () => Promise<boolean>;
}): AppModule {
  return {
    name: "billing",
    register(app, guards) {
      const open = o.paymentsOpen ?? true;
      registerBillingRoutes(app, guards, o.service, o.payments, open, o.applyWebhooksInline);
      // The /pay page (Paddle's default payment link) opens Paddle.js with these. Both values are public by design.
      app.get("/v1/public/checkout-config", async (_req, reply) => {
        void reply.header("cache-control", "public, max-age=300");
        return reply.status(200).send(checkoutConfigSchema.parse({ checkout: open ? (o.checkout ?? null) : null }));
      });
      if (open && isMockPayments(o.payments)) registerMockPaddleRoutes(app, o.service, o.appUrl);
    },
  };
}
export { COMP_REF_PREFIX } from "./service";
