import { useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Clock } from "lucide-react";
import { Button } from "../ui/button";
import { AuthAlert, AuthShell, FormField, RoleSwitch, StaggerItem } from "./AuthShell";
import { readRole, saveRole, type Role } from "../creator/views";
import { useAuth } from "../../auth/AuthContext";
import { takeSessionExpired } from "../../api/session";
import { humanCheckLabel, useHumanCheckSlot, useHumanCheckState } from "../../lib/turnstile";
import { GoogleOAuthButton } from "./GoogleOAuthButton";
import { routeQuery } from "../../lib/route";

type Props = {
  onSuccess: () => void;
  goSignup: () => void;
  goForgot: () => void;
};

export function Login({ onSuccess, goSignup, goForgot }: Props) {
  const { login } = useAuth();
  const humanCheck = useHumanCheckSlot("sign_in");
  const checkLabel = humanCheckLabel(useHumanCheckState("sign_in"));
  // Which dashboard to open (owner, 31 Dec). Only a preference: the server's roles decide, so a brand account that picks
  // "creator" still opens the brand dashboard, and nothing here can grant a role (App.tsx afterAuth, landingSide).
  const [role, setRole] = useState<Role>(readRole);
  const pickRole = (r: Role) => { saveRole(r); setRole(r); };
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(() => routeQuery().get("error") === "oauth_failed" ? "Google sign-in failed. Please try again." : null);
  const [done, setDone] = useState(false);
  const [touched, setTouched] = useState(false);
  // Read once: after a session expired on its own, say so (AUTH-08).
  const [expired] = useState(() => takeSessionExpired());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    // No token, no request (owner, 8 Dec): the button says why; Enter or a re-enabled button cannot send it either.
    if (checkLabel) return;
    setError(null);
    setTouched(true);
    if (!email.trim() || !password) return;
    setSubmitting(true);
    try {
      await login(email, password);
      // A short, visible confirmation before the dashboard opens (owner design 2026-11-16: success messages).
      setDone(true);
      setTimeout(onSuccess, 650);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      formKey="login"
      title="Welcome back"
      subtitle="Sign in to your MUSHIN account. Brand and creator accounts each open their own dashboard."
      footer={
        <>
          New to MUSHIN?{" "}
          <button
            onClick={goSignup}
            className="text-sm font-semibold text-slate-900 underline-offset-4 transition-colors hover:underline"
          >
            Create an account
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <RoleSwitch role={role} onChange={pickRole} label="I am signing in as" />
        <GoogleOAuthButton />
        <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.12em] text-slate-500" aria-hidden="true">
          <span className="h-px flex-1 bg-slate-200" />or continue with email<span className="h-px flex-1 bg-slate-200" />
        </div>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {expired && (
          <AuthAlert kind="info">
            <span className="flex items-start gap-2"><Clock className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> Your session expired. Sign in again to continue where you left off.</span>
          </AuthAlert>
        )}
        <StaggerItem index={0}>
          <FormField
            label="Work email"
            type="email"
            value={email}
            onChange={setEmail}
            placeholder="name@company.pk"
            autoFocus
            error={touched && !email.trim() ? "Enter your work email." : null}
          />
        </StaggerItem>
        <StaggerItem index={1}>
          <FormField
            label="Password"
            type="password"
            value={password}
            onChange={setPassword}
            placeholder="Your password"
            error={touched && !password ? "Enter your password." : null}
            aside={
              <button type="button" onClick={goForgot} className="rounded text-xs font-semibold text-cyan-700 hover:text-cyan-900 hover:underline focus:outline-none focus:ring-2 focus:ring-cyan-400/40">
                Forgot password?
              </button>
            }
          />
        </StaggerItem>

        <div ref={humanCheck} className="w-full empty:hidden" />
        {error && <AuthAlert kind="error">{error}</AuthAlert>}
        {done && <AuthAlert kind="success">Signed in. Opening your dashboard…</AuthAlert>}
        <StaggerItem index={3}>
          <motion.div whileTap={{ scale: 0.98 }}>
            <Button
              type="submit"
              disabled={submitting || done || Boolean(checkLabel)}
              className="group relative h-12 w-full overflow-hidden rounded-full bg-[#131b2e] text-white shadow-md transition-all hover:-translate-y-px hover:bg-slate-800 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-cyan-400/50 disabled:opacity-50"
            >
              {submitting ? (
                <motion.span
                  key="loading"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="inline-flex items-center"
                >
                  <span className="mr-2 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Signing in…
                </motion.span>
              ) : (
                <motion.span
                  key="ready"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="inline-flex items-center"
                >
                  {checkLabel ?? "Sign in"}
                  {!checkLabel && <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5" />}
                </motion.span>
              )}
            </Button>
          </motion.div>
        </StaggerItem>

      </form>
    </AuthShell>
  );
}
