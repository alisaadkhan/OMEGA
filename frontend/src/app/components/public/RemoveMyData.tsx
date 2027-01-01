import { useState } from "react";
import { ArrowRight, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";
import { removalReceivedSchema } from "@mushin/contracts";
import { ApiError, readApiResponse } from "../../api/http";
import { ErrorNote, useRetryWait } from "../creator/parts";
import { humanToken, useHumanCheckSlot } from "../../lib/turnstile";
import { PlatformIcon } from "../dashboard/PlatformIcon";

/**
 * SRS §6.3, Diagrams 1/2/10: a creator asks MUSHIN to remove their data. No sign-in. Owner's "Public Removal Request"
 * mockup (30 Dec): the platforms a link can be for light up as it is typed; a failed send keeps every field and offers Retry.
 */
const REASONS = [
  ["", "Choose a reason (optional)"],
  ["I own this account and want it removed", "I own this account and want it removed"],
  ["This profile uses my name or photos without permission", "This profile uses my name or photos without permission"],
  ["The information shown is outdated or incorrect", "The information shown is outdated or incorrect"],
  ["Privacy or personal safety concern", "Privacy or personal safety concern"],
  ["Other", "Other reason"],
] as const;
const PLATFORMS = [["youtube", "YouTube", /(^|\.)(youtube\.com|youtu\.be)$/], ["instagram", "Instagram", /(^|\.)instagram\.com$/], ["tiktok", "TikTok", /(^|\.)tiktok\.com$/], ["facebook", "Facebook", /(^|\.)(facebook\.com|fb\.com)$/]] as const;
function platformOf(url: string): string | null {
  try { const h = new URL(url.trim()).hostname.toLowerCase(); return PLATFORMS.find(([, , re]) => re.test(h))?.[0] ?? null; } catch { return null; }
}
const FIELD = "w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-[14px] text-[#0A0F24] placeholder:text-[#475569]/60 focus:border-[#0E7490] focus:outline-none focus:ring-2 focus:ring-[#06B6D4]/30";
const LABEL = "mb-1 block text-[14px] font-semibold text-[#0A0F24]";

export function RemoveMyData({ onExit }: { onExit: () => void }) {
  const [urls, setUrls] = useState(["", "", ""]);
  const [email, setEmail] = useState("");
  const [choice, setChoice] = useState("");
  const [details, setDetails] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [website, setWebsite] = useState(""); // bot trap, hidden from people
  const humanCheck = useHumanCheckSlot("remove_my_data");
  const [state, setState] = useState<"form" | "sending" | "done">("form");
  const [error, setError] = useState<unknown>(null);
  const wait = useRetryWait(error);
  const limited = error instanceof ApiError && error.code === "RATE_LIMITED";
  const active = new Set(urls.map(platformOf).filter(Boolean));
  const reason = [choice, details.trim()].filter(Boolean).join(": ").slice(0, 500);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    setState("sending");
    try {
      const res = await fetch("/api/v1/public/removal-requests", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ urls: urls.map((u) => u.trim()).filter(Boolean), email: email.trim(), reason: reason || undefined, confirm, website, captchaToken: await humanToken("remove_my_data") }),
      });
      await readApiResponse(res, removalReceivedSchema);
      setState("done");
      window.scrollTo(0, 0);
    } catch (err) {
      // A dropped connection reads "Failed to fetch" in the browser: say it plainly instead.
      setError(err instanceof ApiError ? err : new Error("Can't reach MUSHIN right now. Check your connection and try again."));
      setState("form");
    }
  }

  return (
    <div className="font-staff flex min-h-screen flex-col bg-[#F8FAFC] text-[#0A0F24] antialiased">
      <header className="w-full px-4 py-6 md:px-8">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <button type="button" onClick={onExit} className="rounded-lg text-[22px] font-bold tracking-tight text-[#0A0F24] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]">MUSHIN</button>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFEFF] px-3 py-1 text-[11px] font-semibold text-[#0E7490]"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />Public Trust &amp; Safety</span>
        </div>
      </header>
      <main className="flex w-full flex-1 justify-center px-4 py-4 md:px-8 md:py-8">
        <div className="w-full max-w-xl">
          {state === "done" ? (
            <section className="pop-in rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center shadow-sm md:p-8">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#ECFEFF] text-[#0E7490]"><CheckCircle2 className="h-6 w-6" aria-hidden /></span>
              <h1 className="mb-2 text-[24px] font-semibold text-[#0A0F24]">Removal request received</h1>
              <p className="mx-auto max-w-md text-[14px] text-[#475569]">We've received your request. Your profile is hidden from MUSHIN customers while our team reviews it, and we'll confirm by email when your data has been removed.</p>
              <dl className="mt-6 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-left text-[13px]">
                <div className="flex items-start justify-between gap-4"><dt className="shrink-0 text-[#475569]">Email</dt><dd className="break-all text-right font-semibold">{email.trim()}</dd></div>
                {urls.filter((u) => u.trim()).map((u) => <div key={u} className="flex items-start justify-between gap-4"><dt className="shrink-0 text-[#475569]">Profile</dt><dd className="break-all text-right font-semibold">{u.trim()}</dd></div>)}
                <div className="flex items-center justify-between gap-4"><dt className="text-[#475569]">Status</dt><dd><span className="rounded-full bg-[#ECFEFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#0E7490]">In review</span></dd></div>
              </dl>
              <button type="button" onClick={onExit} className="press mt-6 w-full rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-[14px] font-semibold hover:bg-[#F8FAFC]">Back to MUSHIN</button>
            </section>
          ) : (
            <section className="rise rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm md:p-8">
              <h1 className="mb-1 text-[24px] font-bold leading-8 text-[#0A0F24] md:text-[32px] md:leading-10">Remove my data from MUSHIN</h1>
              <p className="mb-6 text-[14px] text-[#475569]">MUSHIN shows public information from creators' Instagram, TikTok and YouTube profiles, and Facebook pages, to brands. If a profile is yours, or uses your details without permission, tell us which one and our team will review it.</p>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <span className="text-[12px] font-semibold text-[#475569]">Supported profiles:</span>
                <ul className="flex flex-wrap items-center gap-4">
                  {PLATFORMS.map(([id, name]) => <li key={id} className={`flex items-center gap-1.5 text-[11px] font-semibold transition-opacity duration-150 ${active.size === 0 || active.has(id) ? "opacity-100" : "opacity-35"}`}><span className="flex h-7 w-7 items-center justify-center rounded-full bg-white ring-1 ring-[#E2E8F0]"><PlatformIcon platform={id} /></span>{name}</li>)}
                </ul>
              </div>
              {limited && <div className="mb-6"><ErrorNote error={error} /></div>}
              {!!error && !limited && (
                <div role="alert" className="pop-in mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4">
                  <p className="text-[14px] font-semibold text-rose-900">We couldn't send your request</p>
                  <p className="mt-0.5 text-[13px] text-rose-800">{error instanceof Error ? error.message : "Something went wrong. Please try again."} Your details are still here.</p>
                  <button type="button" onClick={() => void submit()} disabled={!confirm} className="press mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#0A0F24] hover:bg-[#F8FAFC]"><RefreshCw className="h-3.5 w-3.5" aria-hidden />Try again</button>
                </div>
              )}
              <form onSubmit={(e) => void submit(e)} className="space-y-5">
                <fieldset className="space-y-2">
                  <legend className={LABEL}>Your profile links <span className="font-normal text-[#475569]">(up to 3)</span></legend>
                  {urls.map((u, i) => (
                    <input key={i} value={u} onChange={(e) => setUrls((prev) => prev.map((p, j) => (j === i ? e.target.value : p)))} inputMode="url" placeholder={i === 0 ? "https://www.instagram.com/username" : "Another profile (optional)"} aria-label={`Profile link ${i + 1}`} className={FIELD} />
                  ))}
                </fieldset>
                <div>
                  <label className={LABEL} htmlFor="rm-reason-choice">Reason for removal</label>
                  <select id="rm-reason-choice" value={choice} onChange={(e) => setChoice(e.target.value)} className={FIELD}>{REASONS.map(([v, l]) => <option key={l} value={v}>{l}</option>)}</select>
                  <textarea aria-label="More details (optional)" maxLength={400} value={details} onChange={(e) => setDetails(e.target.value)} rows={2} placeholder="More details (optional)" className={`${FIELD} mt-2`} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="rm-email">Your email</label>
                  <input id="rm-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={FIELD} />
                  <p className="mt-1 text-[13px] text-[#475569]">Used only to send you updates about this request.</p>
                </div>
                <input tabIndex={-1} autoComplete="off" aria-hidden value={website} onChange={(e) => setWebsite(e.target.value)} className="absolute left-[-9999px] h-0 w-0 opacity-0" name="website" />
                <label className="flex items-start gap-2.5 text-[13px] text-[#475569]">
                  <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0A0F24]" />
                  I am this creator, or I am authorised to act for them.
                </label>
                <div ref={humanCheck} className="w-full empty:hidden" />
                <button type="submit" disabled={state === "sending" || wait > 0 || !confirm || !urls[0]?.trim() || !email.trim()} className="press flex w-full items-center justify-center gap-2 rounded-xl bg-[#0A0F24] px-4 py-3 text-[14px] font-semibold text-white hover:bg-[#151e42] disabled:opacity-50">
                  {state === "sending" ? "Sending…" : <>Send removal request<ArrowRight className="h-4 w-4" aria-hidden /></>}
                </button>
                <p className="text-center text-[13px] text-[#475569]">Your profile is hidden from brands while we review it.</p>
              </form>
            </section>
          )}
        </div>
      </main>
      <footer className="border-t border-[#E2E8F0] bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-4 px-4 py-8 md:flex-row md:px-8">
          <p className="text-[13px] text-[#475569]">© 2026 MUSHIN. All rights reserved.</p>
          <nav aria-label="Footer" className="flex flex-wrap gap-6 text-[13px] text-[#475569]"><a href="/terms" className="hover:text-[#0E7490] hover:underline">Terms of Service</a><a href="/privacy" className="hover:text-[#0E7490] hover:underline">Privacy Policy</a></nav>
        </div>
      </footer>
    </div>
  );
}
