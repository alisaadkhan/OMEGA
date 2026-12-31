/**
 * Every address the app answers (clean addresses, owner 8 Dec). The host serves files only, so the build copies the app
 * page to each of these (vite.config.ts); any other address gets the same page as 404.html and shows "Page not found".
 * Kept free of imports so vite.config.ts can read it; static-routes.test.ts checks it lists every page of the app.
 */
export const PUBLIC_ROUTES = ["login", "signup", "forgot", "reset-password", "confirmed", "auth/confirm", "auth/callback", "unsubscribe", "remove-my-data", "free-trial", "terms", "privacy", "refunds", "creator-data", "pay"] as const;
/** Creator portal (Stage 2): /creator and its pages, the claim-link landing page and the platform sign-in return. */
export const CREATOR_PAGES = ["onboarding", "claim", "profile", "rates", "demographics", "portfolio", "messages", "settings", "oauth/callback", "orders", "payouts", "accounts", "payments"] as const;
export const DASHBOARD_PAGES = ["overview", "search", "lists", "campaigns", "messages", "billing", "settings", "support", "approach", "orders"] as const;
export const STAFF_PAGES = ["overview", "users", "subscriptions", "tickets", "scans", "checks", "reports", "claims", "demographics", "conduct", "staff", "trials", "stats", "activity", "outreach", "rates", "inbox", "emails", "settings", "reset", "escrow", "payouts", "disputes", "reviews", "policy"] as const;

/** The folders (under the build output) that get a copy of index.html. */
export const staticRouteDirs = (): string[] => [
  ...PUBLIC_ROUTES,
  "dashboard",
  ...DASHBOARD_PAGES.map((p) => `dashboard/${p}`),
  "creator",
  ...CREATOR_PAGES.map((p) => `creator/${p}`),
  "_omega_",
  ...STAFF_PAGES.map((p) => `_omega_/${p}`),
];
