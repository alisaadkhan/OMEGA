import { useQuery } from "@tanstack/react-query";
import { accountResponseSchema, type AccountResponse } from "@mushin/contracts";
import { useAuth } from "../auth/AuthContext";
import { apiRequest } from "./client";

/**
 * The signed-in identity and its roles, from the server (29 Dec). The browser never decides a role: the dashboards show
 * only what this answer says, and every API route checks again.
 */
export function useAccount() {
  const { status } = useAuth();
  return useQuery({ queryKey: ["account"], queryFn: () => apiRequest("/v1/account", accountResponseSchema), enabled: status === "signedIn", staleTime: 30_000 });
}

export const acceptTerms = (version: string) => apiRequest("/v1/account/legal-acceptance", accountResponseSchema, { method: "POST", body: { version } });
export const syncTwoStep = () => apiRequest("/v1/account/two-step/sync", accountResponseSchema, { method: "POST" });

export type Side = "brand" | "creator";

/**
 * Where a signed-in person lands. `preferred` is only the side last used in this browser; it counts only when the
 * account really holds that role. A person with neither role yet goes where they started (brand by default: the brand
 * dashboard sets itself up on first visit, the creator portal asks for the Creator Agreement).
 */
/**
 * After a Google sign-in returns (/auth/callback): where to go, and whether the sign-up flag must be saved first. A
 * person on the creator path with no role yet is marked as a creator before anything can open a brand workspace; a
 * person who already has a role goes to it; everyone else goes where the sign-in was headed, as before.
 */
export function callbackStep(a: AccountResponse | undefined, wantsCreator: boolean, flagged: boolean): "destination" | "creator" | "mark-creator" {
  if (a?.roles.creator.enabled) return "creator";
  if (a?.roles.brand.enabled) return "destination";
  if (!wantsCreator) return "destination";
  return flagged ? "creator" : "mark-creator";
}

export function landingSide(a: AccountResponse | undefined, preferred: Side): Side {
  if (!a) return preferred;
  const { brand, creator } = a.roles;
  if (brand.enabled && creator.enabled) return preferred;
  if (creator.enabled) return "creator";
  if (brand.enabled) return "brand";
  return preferred;
}
