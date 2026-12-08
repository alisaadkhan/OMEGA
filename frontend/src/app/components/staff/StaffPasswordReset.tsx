import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { adminRequest } from "../../admin/adminApi";
import { humanToken, useHumanCheckSlot } from "../../lib/turnstile";
import { routePath, routeQuery } from "../../lib/route";

const field =
  "w-full rounded-2xl border border-slate-200 bg-[#F8FAFC] py-2.5 pl-10 pr-4 text-sm font-medium text-slate-900 placeholder:text-slate-400 transition-all focus:border-[#06B6D4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#06B6D4]/20";
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

/**
 * The token in a staff reset link, or null. The link is /_omega_/reset#token=…: after the "#" the token never reaches a
 * server, a log or a Referer (security review, 8 Dec). It is read once and removed from the address at once.
 */
let heldToken: string | null = null;
export function resetTokenFromHash(): string | null {
  if (routePath() !== "reset") return null;
  const m = /^#token=([A-Za-z0-9_-]{20,100})$/.exec(window.location.hash);
  const token = m?.[1] ?? routeQuery().get("token");
  if (token && /^[A-Za-z0-9_-]{20,100}$/.test(token)) {
    heldToken = token;
    window.history.replaceState(null, "", window.location.pathname);
  }
  return heldToken;
}

function Header({ title, body }: { title: string; body: string }) {
  return (
    <div className="text-center">
      <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-100 bg-cyan-50 text-[#06B6D4]"><KeyRound className="h-5 w-5" /></div>
      <h1 className="mt-4 text-[22px] font-extrabold tracking-tight text-slate-900">{title}</h1>
      <p className="mt-1 text-[13px] text-slate-600">{body}</p>
    </div>
  );
}

function Back({ onBack }: { onBack: () => void }) {
  return (
    <div className="mt-6 border-t border-slate-100 pt-5 text-center">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900"><ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In</button>
    </div>
  );
}

function Problem({ text }: { text: string }) {
  return <p role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{text}</p>;
}

/** Forgot password (owner, 6 Dec): the work email gets a link valid 30 minutes. The answer never says whether the email is staff. */
export function ForgotPasswordForm({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const humanCheck = useHumanCheckSlot("staff_password_reset");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter your work email.");
    setBusy(true);
    setError(null);
    try {
      await adminRequest("/admin/v1/auth/password/forgot", null, { method: "POST", body: { email: email.trim(), captchaToken: await humanToken("staff_password_reset") } });
      setSent(true);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <Header title="Reset Your Password" body="Enter your work email and we'll send you a link to choose a new password." />
      {sent ? (
        <p role="status" className="mt-6 flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs leading-relaxed text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />If that email belongs to a staff account, a reset link is on its way. It works once, for 30 minutes. Check your spam folder if it doesn't arrive.
        </p>
      ) : (
        <form onSubmit={(e) => void submit(e)} noValidate className="mt-6 space-y-4">
          {error && <Problem text={error} />}
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-bold text-slate-700">Work email</label>
            <div className="relative mt-1.5"><Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" /><input id="forgot-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@mushin.pk" className={field} /></div>
          </div>
          <div ref={humanCheck} className="w-full empty:hidden" />
          <button type="submit" disabled={busy} className="w-full rounded-2xl bg-[#0A0F24] py-3 text-sm font-bold text-white transition-all hover:bg-[#131b2e] disabled:opacity-60">{busy ? "Sending…" : "Send reset link"}</button>
        </form>
      )}
      <Back onBack={onBack} />
    </section>
  );
}

/** The page a reset link opens: a new password, and the authenticator code when two-factor is on. */
export function ResetPasswordForm({ token, onDone }: { token: string; onDone: () => void }) {
  const [state, setState] = useState<{ valid: boolean; needsCode: boolean } | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    adminRequest("/admin/v1/auth/password/reset/check", z.object({ valid: z.boolean(), needsCode: z.boolean() }), { method: "POST", body: { token } })
      .then(setState)
      .catch(() => setState({ valid: false, needsCode: false }));
  }, [token]);
  const leave = () => {
    window.history.replaceState(null, "", window.location.pathname);
    onDone();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 12) return setError("Use at least 12 characters.");
    if (password !== confirm) return setError("The two passwords are not the same.");
    if (state?.needsCode && !/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError(null);
    try {
      await adminRequest("/admin/v1/auth/password/reset", null, { method: "POST", body: { token, newPassword: password, ...(state?.needsCode ? { code } : {}) } });
      setDone(true);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  if (!state) return <section><Header title="Choose a New Password" body="Checking your link…" /></section>;
  if (!state.valid) return <section><Header title="This Link Has Expired" body="Reset links work once, for 30 minutes. Ask for a new one from the sign-in page." /><Back onBack={leave} /></section>;
  if (done) return <section><Header title="Password Changed" body="Sign in with your new password. Every device that was signed in has been signed out." /><Back onBack={leave} /></section>;
  return (
    <section>
      <Header title="Choose a New Password" body="At least 12 characters." />
      <form onSubmit={(e) => void submit(e)} noValidate className="mt-6 space-y-4">
        {error && <Problem text={error} />}
        <div>
          <label htmlFor="reset-password" className="block text-xs font-bold text-slate-700">New password</label>
          <div className="relative mt-1.5"><Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" /><input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={field} /></div>
        </div>
        <div>
          <label htmlFor="reset-confirm" className="block text-xs font-bold text-slate-700">Type it again</label>
          <div className="relative mt-1.5"><Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" /><input id="reset-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} /></div>
        </div>
        {state.needsCode && (
          <div>
            <label htmlFor="reset-code" className="block text-xs font-bold text-slate-700">Authenticator code</label>
            <div className="relative mt-1.5"><ShieldCheck className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" /><input id="reset-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="6 digits" className={field} /></div>
          </div>
        )}
        <button type="submit" disabled={busy} className="w-full rounded-2xl bg-[#0A0F24] py-3 text-sm font-bold text-white transition-all hover:bg-[#131b2e] disabled:opacity-60">{busy ? "Saving…" : "Save new password"}</button>
      </form>
      <Back onBack={leave} />
    </section>
  );
}
