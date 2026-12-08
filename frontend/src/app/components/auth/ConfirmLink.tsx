import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "../ui/button";
import { AuthAlert, AuthShell } from "./AuthShell";
import { useAuth } from "../../auth/AuthContext";
import { confirmTokenLink, readTokenLink } from "../../lib/supabase";

const COPY = {
  recovery: { title: "Reset your password", subtitle: "Continue to choose a new password for your account.", button: "Continue" },
  email_change: { title: "Confirm your new email", subtitle: "Continue to use this email address for your account.", button: "Confirm email" },
  default: { title: "Confirm your email", subtitle: "Continue to confirm your email and open your account.", button: "Confirm email" },
} as const;

/**
 * Where MUSHIN's email links land (`#/auth/confirm`, owner 8 Dec). The link is checked only when the person presses the
 * button (lib/supabase.ts confirmTokenLink), so nobody is signed into an account from a link they did not mean to use.
 */
export function ConfirmLink({ goForgot, goLogin }: { goForgot: () => void; goLogin: () => void }) {
  const { user } = useAuth();
  const [link] = useState(readTokenLink);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(link ? null : "This link is not complete. Open it again from the email, or request a new one.");
  const copy = link?.type === "recovery" ? COPY.recovery : link?.type === "email_change" ? COPY.email_change : COPY.default;

  const go = async () => {
    if (!link) return;
    setBusy(true);
    const r = await confirmTokenLink(link);
    setBusy(false);
    if (r.error) setError(r.error);
  };

  return (
    <AuthShell formKey="confirm-link" title={copy.title} subtitle={copy.subtitle}>
      <div className="space-y-4">
        {user && link?.type !== "email_change" && !error && (
          <AuthAlert kind="info">You are signed in as {user.email}. Continuing signs this browser in with the account this email link belongs to.</AuthAlert>
        )}
        {error && <AuthAlert kind="error">{error}</AuthAlert>}
        {!error ? (
          <Button onClick={() => void go()} disabled={busy} className="h-12 w-full rounded-full bg-[#131b2e] text-white hover:bg-slate-800 disabled:opacity-50">
            {busy ? "Checking your link…" : copy.button} {!busy && <ArrowRight className="ml-2 h-4 w-4" />}
          </Button>
        ) : (
          <Button onClick={link?.type === "recovery" ? goForgot : goLogin} className="h-12 w-full rounded-full bg-[#131b2e] text-white hover:bg-slate-800">
            {link?.type === "recovery" ? "Request a new reset link" : "Go to sign in"}
          </Button>
        )}
      </div>
    </AuthShell>
  );
}
