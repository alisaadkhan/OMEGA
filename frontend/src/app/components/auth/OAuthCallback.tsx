import { useEffect } from "react";
import { exchangeCodeFromCurrentUrl } from "../../lib/supabase";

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
      // AuthProvider observes the newly exchanged session and provisions the customer through the existing /v1/me flow.
      window.location.replace(destination);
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
