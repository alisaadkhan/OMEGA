import { useState } from "react";
import { Phone } from "lucide-react";
import { TRIAL_CONSENT_TEXT, trialReceivedSchema } from "@mushin/contracts";
import { apiRequest } from "../../api/client";
import { humanToken, useHumanCheckSlot } from "../../lib/turnstile";
import { LogoMark } from "../landing/Logo";
import { useTrialTerms } from "../../api/public-plans";
import { useAuth } from "../../auth/AuthContext";

/**
 * The owner's business number, set at build time (VITE_TRIAL_PHONE, international format such as +923001234567).
 * Without a valid number the page offers only the callback form: a placeholder is never shown as a real number.
 */
export function trialPhone(raw: string | undefined = import.meta.env.VITE_TRIAL_PHONE as string | undefined): { href: string; label: string } | null {
  const digits = raw?.replace(/[\s()-]/g, "") ?? "";
  if (!/^\+[1-9]\d{7,14}$/.test(digits)) return null;
  return { href: `tel:${digits}`, label: raw?.trim() ?? digits };
}

const WINDOWS = [
  ["morning", "Morning (9am–12pm)"],
  ["afternoon", "Afternoon (12pm–5pm)"],
  ["evening", "Evening (5pm–8pm)"],
  ["anytime", "Any time"],
] as const;

/**
 * Mandate v4 Phase 3: "Call us for a free trial", or ask for a call back. Owner, 7 Dec: the form needs a signed-in
 * account, and the request is made for that account's email (the one the trial is activated on).
 * The sign-in state is read here, not passed in (TEST-008, 26 Dec): a page whose sign-in settled while the previous
 * page was still fading out kept the props it was first given, and stayed on "Checking your sign-in…".
 */
export function FreeTrial({ onExit, onLogin, onSignup }: { onExit: (signedIn: boolean) => void; onLogin: () => void; onSignup: () => void }) {
  const { status, user } = useAuth();
  const accountEmail = user?.email ?? null;
  const checking = status === "loading";
  const { days, credits } = useTrialTerms();
  const phone = trialPhone();
  const [f, setF] = useState({ contactName: "", businessName: "", phone: "", callbackWindow: "anytime", useCase: "" });
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState(""); // bot trap, hidden from people
  const humanCheck = useHumanCheckSlot("free_trial");
  const [state, setState] = useState<"form" | "sending" | "done">("form");
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setState("sending");
    try {
      await apiRequest("/v1/public/trial-requests", trialReceivedSchema, {
        method: "POST",
        body: {
          contactName: f.contactName.trim() || undefined,
          businessName: f.businessName.trim() || undefined,
          email: accountEmail ?? undefined,
          phone: f.phone.trim() || undefined,
          callbackWindow: f.callbackWindow,
          useCase: f.useCase.trim() || undefined,
          consent,
          website,
          captchaToken: await humanToken("free_trial"),
        },
      });
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setState("form");
    }
  }

  const input = "mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm";
  const label = "text-xs text-slate-700";
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200/80 bg-white p-6">
        <button onClick={() => onExit(accountEmail !== null)} className="mb-4 flex items-center gap-2 text-xs text-slate-500 hover:text-slate-800"><LogoMark size={20} /> Back to mushin.io</button>
        <h1 className="text-slate-900" style={{ fontSize: 20, fontWeight: 600 }}>Get a free {days} trial</h1>
        <p className="mt-2 text-sm text-slate-600">
          Send the form and our team activates your {days} trial with {credits} on your account. No card is needed and
          nothing is charged when the trial ends.
        </p>
        {phone && (
          <a href={phone.href} className="mt-4 flex items-center justify-center gap-2 rounded-md bg-slate-900 px-3 py-2.5 text-sm text-white hover:bg-slate-800" style={{ fontWeight: 600 }}>
            <Phone className="h-4 w-4" /> Call {phone.label}
          </a>
        )}
        {state === "done" ? (
          <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
            <p style={{ fontWeight: 600 }}>Thanks, we've received your request.</p>
            <p className="mt-1">We'll email you at {accountEmail} (or call, if you gave a number). Your trial is activated on this account after the call.</p>
          </div>
        ) : checking ? (
          <p className="mt-5 text-sm text-slate-500" role="status">Checking your sign-in…</p>
        ) : !accountEmail ? (
          <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p style={{ fontWeight: 600 }}>Sign in to request your trial</p>
            <p className="mt-1">The trial is activated on your MUSHIN account, so sign in or create one first. You come back to this form afterwards.</p>
            <div className="mt-3 flex gap-2">
              <button onClick={onLogin} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs text-white hover:bg-slate-800" style={{ fontWeight: 600 }}>Sign in</button>
              <button onClick={onSignup} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 hover:bg-slate-100" style={{ fontWeight: 600 }}>Create an account</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-3 text-sm" aria-label="Request your free trial">
            <h2 className="text-slate-900" style={{ fontSize: 15, fontWeight: 600 }}>{phone ? "Can't call now? Leave your email" : "Request your free trial"}</h2>
            <div>
              <label className={label} style={{ fontWeight: 600 }} htmlFor="ft-email">Your account email</label>
              <input id="ft-email" type="email" readOnly value={accountEmail} className={`${input} bg-slate-50 text-slate-600`} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={label} style={{ fontWeight: 600 }} htmlFor="ft-name">Your name (optional)</label>
                <input id="ft-name" maxLength={120} value={f.contactName} onChange={set("contactName")} autoComplete="name" className={input} />
              </div>
              <div>
                <label className={label} style={{ fontWeight: 600 }} htmlFor="ft-business">Business name (optional)</label>
                <input id="ft-business" maxLength={160} value={f.businessName} onChange={set("businessName")} autoComplete="organization" className={input} />
              </div>
              <div className="sm:col-span-2">
                <label className={label} style={{ fontWeight: 600 }} htmlFor="ft-phone">Phone (optional)</label>
                <input id="ft-phone" type="tel" maxLength={24} value={f.phone} onChange={set("phone")} autoComplete="tel" placeholder="+92 …" className={input} />
              </div>
            </div>
            <div>
              <label className={label} style={{ fontWeight: 600 }} htmlFor="ft-window">Best time to call (Pakistan time, optional)</label>
              <select id="ft-window" value={f.callbackWindow} onChange={set("callbackWindow")} className={input}>
                {WINDOWS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className={label} style={{ fontWeight: 600 }} htmlFor="ft-use">What would you use MUSHIN for? (optional)</label>
              <textarea id="ft-use" maxLength={1000} rows={3} value={f.useCase} onChange={set("useCase")} className={input} />
            </div>
            <input tabIndex={-1} autoComplete="off" aria-hidden value={website} onChange={(e) => setWebsite(e.target.value)} className="absolute left-[-9999px] h-0 w-0 opacity-0" name="website" />
            <label className="flex items-start gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
              {TRIAL_CONSENT_TEXT}
            </label>
            <div ref={humanCheck} className="w-full empty:hidden" />
            {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
            <button type="submit" disabled={state === "sending" || !consent} className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm text-white hover:bg-slate-800 disabled:opacity-50" style={{ fontWeight: 500 }}>
              {state === "sending" ? "Sending…" : "Request your free trial"}
            </button>
            <p className="text-[11px] text-slate-500">See our <a href="/privacy" className="underline">Privacy notice</a>.</p>
          </form>
        )}
      </div>
    </div>
  );
}
