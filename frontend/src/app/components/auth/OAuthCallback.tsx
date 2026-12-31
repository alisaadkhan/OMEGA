import { useEffect } from "react";
import { accountResponseSchema } from "@mushin/contracts";
import { apiRequest } from "../../api/client";
import { callbackStep } from "../../api/account";
import { exchangeCodeFromCurrentUrl, supabase } from "../../lib/supabase";
import { INTENDED_ROLE_KEY, intendsCreator, pendingClaimToken, saveRole, wantsCreatorHere } from "../creator/views";

/**
 * A Google sign-up cannot carry our own sign-up data (Supabase takes Google's profile), so a person on the creator path
 * with no role yet is marked as a creator here, before the page moves on (owner, 31 Dec). Nothing on this page asks a
 * brand route: /v1/account opens nothing. The session is refreshed so the next token carries the mark. If marking
 * fails, this browser still knows the choice and the creator portal is opened; the server never grants a role from it.
 */
async function nextPlace(destination: string): Promise<string> {
  const wants = wantsCreatorHere();
  const { data } = await supabase.auth.getSession();
  const flagged = intendsCreator(data.session?.user);
  if (!wants && !flagged) return destination;
  const account = await apiRequest("/v1/account", accountResponseSchema).catch(() => undefined);
  const step = callbackStep(account, wants || flagged, flagged);
  if (step === "destination") return destination;
  if (step === "mark-creator") {
    const marked = await supabase.auth.updateUser({ data: { [INTENDED_ROLE_KEY]: "creator" } }).catch(() => ({ error: true }));
    if (!marked.error) await supabase.auth.refreshSession().catch(() => undefined);
  }
  saveRole("creator");
  return pendingClaimToken() ? "/creator/claim" : "/creator";
}

function customerDestination(value: string | null): string {
  // OAuth return paths stay inside customer dashboard routes; staff and external redirects are never accepted.
  if (value && /^\/dashboard(?:\/[a-z0-9_-]+)*$/i.test(value)) return value;
  if (value === "/free-trial") return value;
  return "/dashboard";
}

export function OAuthCallback() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const destination = customerDestination(params.get("next"));
    if (params.has("error") || params.has("error_description")) {
      window.location.replace("/login?error=oauth_failed");
      return;
    }
    void exchangeCodeFromCurrentUrl().then(({ session, error }) => {
      if (!session || error) {
        window.location.replace("/login?error=oauth_failed");
        return;
      }
      // A brand goes on as before (AuthProvider provisions it through /v1/me); a creator is marked first, then sent on.
      void nextPlace(destination).then((to) => window.location.replace(to), () => window.location.replace(destination));
    }).catch(() => window.location.replace("/login?error=oauth_failed"));
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5 text-slate-700" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-sm">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" aria-hidden="true" />
        <span className="text-sm font-medium">Finishing your sign-in…</span>
      </div>
    </main>
  );
}
