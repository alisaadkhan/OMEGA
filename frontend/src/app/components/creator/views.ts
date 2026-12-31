/**
 * Creator portal (Stage 2): its pages, the "Brand / Creator" choice on sign-in, and the claim-link token. The words for claim states are in
 * copy.ts. Kept free of React so it can be unit-tested and read by the router.
 */
// Stage 3: escrow orders (the Workroom) and where MUSHIN pays the creator.
// Redesign (31 Dec): "accounts" is Confirm your accounts, "payments" is How payments work.
export const CREATOR_VIEWS = ["profile", "rates", "demographics", "portfolio", "messages", "orders", "payouts", "settings", "accounts", "payments"] as const;
export type CreatorView = "home" | (typeof CREATOR_VIEWS)[number];
/** `id` opens one order or one conversation (creator/orders/<id>, creator/messages/<id>). */
export type CreatorRoute = { kind: "portal"; view: CreatorView; id?: string } | { kind: "claim" } | { kind: "oauth" } | { kind: "onboarding" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "creator/rates" → the Rates page; null for an address outside the portal or an unknown page. */
export function creatorRoute(path: string): CreatorRoute | null {
  if (path === "creator") return { kind: "portal", view: "home" };
  if (!path.startsWith("creator/")) return null;
  const rest = path.slice("creator/".length);
  if (rest === "claim") return { kind: "claim" };
  if (rest === "oauth/callback") return { kind: "oauth" };
  if (rest === "onboarding") return { kind: "onboarding" };
  const [view, id, extra] = rest.split("/");
  if ((view === "orders" || view === "messages") && id && !extra) return UUID.test(id) ? { kind: "portal", view, id } : null;
  return (CREATOR_VIEWS as readonly string[]).includes(rest) ? { kind: "portal", view: rest as CreatorView } : null;
}
export const creatorPath = (v: CreatorView, id?: string) => (v === "home" ? "creator" : `creator/${v}${id ? `/${id}` : ""}`);

/** Which side the person chose on the sign-in and sign-up pages; the same account can use both. */
export type Role = "brand" | "creator";
const ROLE_KEY = "mushin.role";
export const readRole = (): Role => (typeof localStorage !== "undefined" && localStorage.getItem(ROLE_KEY) === "creator" ? "creator" : "brand");
export const saveRole = (r: Role) => localStorage.setItem(ROLE_KEY, r);

/**
 * A claim link (/creator/claim?t=…) is taken out of the address at once (it must not stay in history or be sent on as a
 * Referer) and kept for this tab only while the person signs in or signs up.
 */
const TOKEN_KEY = "mushin.claimToken";
export function takeClaimTokenFromAddress(): string | null {
  if (typeof window === "undefined") return null;
  const t = new URLSearchParams(window.location.search).get("t");
  if (t && /^[A-Za-z0-9_-]{20,100}$/.test(t)) {
    sessionStorage.setItem(TOKEN_KEY, t);
    window.history.replaceState(null, "", window.location.pathname);
  }
  return sessionStorage.getItem(TOKEN_KEY);
}
export const pendingClaimToken = () => (typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(TOKEN_KEY));
export const clearClaimToken = () => sessionStorage.removeItem(TOKEN_KEY);

/** This browser is on the creator path: a claim link is pending in this tab, or "I'm a creator" was chosen here. */
export const wantsCreatorHere = () => pendingClaimToken() !== null || readRole() === "creator";
/**
 * The server-side sign-up flag (user_metadata.intended_role, owner 31 Dec): set at sign-up as a creator, so another
 * device knows too. It only withholds the automatic brand workspace; it never grants a role (the server decides that).
 */
export const INTENDED_ROLE_KEY = "intended_role";
export const intendsCreator = (user: { user_metadata?: Record<string, unknown> } | null | undefined) => user?.user_metadata?.[INTENDED_ROLE_KEY] === "creator";
