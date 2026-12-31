import { useState } from "react";
import { LEGAL_VERSION } from "@mushin/contracts";
import { rememberLegalAcceptance } from "../../api/legal";
import { motion } from "motion/react";
import { ArrowRight, Check, User } from "lucide-react";
import { Button } from "../ui/button";
import { AuthAlert, AuthShell, CheckEmailState, FormField, RoleSwitch, StaggerItem } from "./AuthShell";
import { pendingClaimToken, readRole, saveRole, type Role } from "../creator/views";
import { useAuth } from "../../auth/AuthContext";
import { humanCheckLabel, useHumanCheckSlot, useHumanCheckState } from "../../lib/turnstile";
import { checkEmailText } from "../../api/signup-outcome";
import { PASSWORD_HINT, passwordMeetsRules } from "../../auth/password-rules";
import { PasswordChecklist } from "./PasswordChecklist";
import { useTrialTerms } from "../../api/public-plans";
import { GoogleOAuthButton } from "./GoogleOAuthButton";

type Props = {
  onSuccess: () => void;
  goLogin: () => void;
  goForgot: () => void;
};

export function Signup({ onSuccess, goLogin, goForgot }: Props) {
  const { days } = useTrialTerms();
  const [role, setRole] = useState<Role>(readRole);
  const pickRole = (r: Role) => { saveRole(r); setRole(r); };
  const { signup, resendConfirmation } = useAuth();
  const humanCheck = useHumanCheckSlot("sign_up");
  const checkLabel = humanCheckLabel(useHumanCheckState("sign_up"));
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // Audit UX-01: consent is an explicit, unticked choice; the accepted version is recorded after sign-in.
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [exists, setExists] = useState(false);
  const [touched, setTouched] = useState(false);
  const missing = { name: touched && !name.trim(), email: touched && !email.trim(), password: touched && !passwordMeetsRules(password), agreed: touched && !agreed };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    // No token, no request (owner, 8 Dec): the button says why; Enter or a re-enabled button cannot send it either.
    if (checkLabel) return;
    setError(null);
    setExists(false);
    setTouched(true);
    if (!name.trim() || !email.trim() || !passwordMeetsRules(password)) {
      setError(name.trim() && email.trim() ? PASSWORD_HINT : "Fill in the highlighted fields to continue.");
      return;
    }
    if (!agreed) {
      setError("Please read and accept the Terms and the Privacy Policy to create an account.");
      return;
    }
    rememberLegalAcceptance();
    setSubmitting(true);
    try {
      const outcome = await signup(name, email, password, role === "creator" || pendingClaimToken() !== null);
      if (outcome.kind === "signed_in") {
        onSuccess();
        return;
      }
      if (outcome.kind === "check_email") setSentTo(outcome.email);
      else if (outcome.kind === "exists") {
        setError(outcome.message);
        setExists(true);
      } else setError(outcome.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-up failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <AuthShell formKey="signup-sent" title="Check your email" subtitle="One more step: confirm your address.">
        <CheckEmailState email={sentTo} message={checkEmailText(sentTo)} onResend={() => resendConfirmation(sentTo)} onBack={goLogin} />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      formKey="signup"
      title={role === "creator" ? "Join MUSHIN as a creator" : "Create your account"}
      subtitle={role === "creator" ? "Claim your profile, set your rates and hear from brands." : "Discover Pakistani creators in minutes. No card required."}
      footer={
        <>
          Already on MUSHIN?{" "}
          <button onClick={goLogin} className="rounded font-semibold text-slate-900 underline-offset-4 transition-colors hover:underline focus:outline-none focus:ring-2 focus:ring-cyan-400/40">
            Sign in
          </button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <RoleSwitch role={role} onChange={pickRole} />
        <StaggerItem index={0}>
          <FormField label="Full name" value={name} onChange={setName} placeholder="Ayesha Malik" autoFocus autoComplete="name" icon={User} error={missing.name ? "Enter your full name." : null} />
        </StaggerItem>
        <StaggerItem index={1}>
          <FormField label="Work email" type="email" value={email} onChange={setEmail} placeholder="you@brand.pk" error={missing.email ? "Enter your work email." : exists ? "Already registered." : null} />
        </StaggerItem>
        <StaggerItem index={2}>
          <FormField
            label="Password"
            type="password"
            value={password}
            onChange={setPassword}
            placeholder="At least 8 characters"
            autoComplete="new-password"
            error={missing.password ? "This password doesn't meet the rules below yet." : null}
          />
          <PasswordChecklist password={password} showErrors={touched} />
        </StaggerItem>

        <StaggerItem index={3}>
          <ul className="space-y-2 rounded-2xl bg-slate-50 p-3.5 text-xs text-slate-700">
            {(role === "creator" ? ["No card needed", "Claim your profile and set your own rates", "Brands write to you through MUSHIN"] : [`Free ${days} trial, activated after a short call`.replace("  ", " "), "No credit card required", "Nothing charged when it ends"]).map((t, i) => (
              <motion.li key={t} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.55 + i * 0.06, duration: 0.3 }} className="flex items-center gap-2.5 font-medium">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-cyan-100 text-cyan-800">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                {t}
              </motion.li>
            ))}
          </ul>
        </StaggerItem>

        {error && (
          <AuthAlert kind="error">
            <p>{error}</p>
            {exists && (
              <p className="mt-1.5 flex gap-3">
                <button type="button" onClick={goLogin} className="rounded font-semibold underline-offset-4 hover:underline focus:outline-none focus:ring-2 focus:ring-rose-300">Sign in</button>
                <button type="button" onClick={goForgot} className="rounded font-semibold underline-offset-4 hover:underline focus:outline-none focus:ring-2 focus:ring-rose-300">Reset password</button>
              </p>
            )}
          </AuthAlert>
        )}

        <StaggerItem index={4}>
          <label className={`flex items-start gap-2.5 rounded-xl text-xs text-slate-600 ${missing.agreed ? "ring-1 ring-rose-500 p-2" : ""}`}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#131b2e]" aria-describedby="legal-version-note" />
            <span>
              I accept the <a href="/terms" target="_blank" rel="noreferrer" className="font-medium text-slate-900 underline">Terms of Service</a> and the{" "}
              <a href="/privacy" target="_blank" rel="noreferrer" className="font-medium text-slate-900 underline">Privacy Policy</a>.
              <span id="legal-version-note" className="block text-slate-500">Policy version {LEGAL_VERSION}.</span>
            </span>
          </label>
        </StaggerItem>
        <div className="space-y-4">
          <GoogleOAuthButton disabled={!agreed || submitting} beforeRedirect={rememberLegalAcceptance} />
          <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.12em] text-slate-500" aria-hidden="true">
            <span className="h-px flex-1 bg-slate-200" />or create with email<span className="h-px flex-1 bg-slate-200" />
          </div>
        </div>
        <div ref={humanCheck} className="w-full empty:hidden" />
        <StaggerItem index={5}>
          <motion.div whileTap={{ scale: 0.98 }}>
            <Button type="submit" disabled={submitting || Boolean(checkLabel)} className="group relative h-12 w-full overflow-hidden rounded-full bg-[#131b2e] text-white shadow-md transition-all hover:-translate-y-px hover:bg-slate-800 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-cyan-400/50 disabled:opacity-50">
              {submitting ? (
                <span className="inline-flex items-center">
                  <span className="mr-2 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Creating account…
                </span>
              ) : (
                <span className="inline-flex items-center">
                  {checkLabel ?? "Create account"}
                  {!checkLabel && <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5" />}
                </span>
              )}
            </Button>
          </motion.div>
        </StaggerItem>
      </form>
    </AuthShell>
  );
}
