import { useState } from "react";
import { Bell, KeyRound, Lock, ShieldAlert, ShieldCheck, UserRound } from "lucide-react";
import type { CreatorStudio } from "@mushin/contracts";
import { useAccount } from "../../api/account";
import { useRequestDeletion, useUpdateCreatorAccount } from "../../api/creator";
import { useAuth } from "../../auth/AuthContext";
import { supabase } from "../../lib/supabase";
import { Toggle } from "../../ui/kit";
import { BTN_PRIMARY, BTN_QUIET, Dialog, Note, errorText } from "./parts";
import { PageHead } from "./Shell";
import { Card, Pill } from "./ui";

/**
 * Account Settings & Notifications (owner's mockup, 30 Dec) for creators. No "default mode" (Brand / Creator): an
 * account is one or the other (owner, 30 Dec). Payout changes are always notified, so that row is locked on.
 */
const SECTIONS = [["profile-role", "Profile & Role", UserRound], ["login-security", "Login & Security", KeyRound], ["notifications", "Notifications", Bell], ["privacy-account", "Privacy & Account", ShieldAlert]] as const;
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

function Block({ id, title, sub, right, children }: { id: string; title: string; sub: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div id={id} className="scroll-mt-32"><Card className="p-5 md:p-8" as="section" label={title}>
      <div className="flex flex-col justify-between gap-3 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-center">
        <div><h2 className="text-[20px] font-semibold text-[#0A0F24]">{title}</h2><p className="mt-1 text-[14px] text-[#475569]">{sub}</p></div>
        {right && <div className="self-start sm:self-auto">{right}</div>}
      </div>
      <div className="pt-5">{children}</div>
    </Card></div>
  );
}

function Security({ twoStep }: { twoStep: boolean | undefined }) {
  const { user, requestPasswordReset } = useAuth();
  const [sent, setSent] = useState<"reset" | "others" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (what: "reset" | "others") => {
    setBusy(true); setError(null);
    try {
      if (what === "reset") await requestPasswordReset(user?.email ?? "");
      else { const { error: e } = await supabase.auth.signOut({ scope: "others" }); if (e) throw e; }
      setSent(what);
    } catch (e) { setError(errorText(e) ?? "Please try again."); } finally { setBusy(false); }
  };
  return (
    <div className="divide-y divide-[#E2E8F0]">
      <div className="flex flex-col justify-between gap-3 pb-5 sm:flex-row sm:items-center">
        <div><h3 className="text-[16px] font-semibold text-[#0A0F24]">Change password</h3><p className="mt-1 text-[13px] text-[#475569]">MUSHIN emails a secure link to {user?.email ?? "your address"} to set a new password.</p></div>
        <button type="button" disabled={busy || !user?.email} onClick={() => void run("reset")} className={BTN_QUIET}>Email me a link</button>
      </div>
      <div className="flex flex-col justify-between gap-3 py-5 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5"><h3 className="text-[16px] font-semibold text-[#0A0F24]">Two-step sign-in</h3>{twoStep !== undefined && <Pill tone={twoStep ? "cyan" : "amber"}>{twoStep ? "On" : "Off"}</Pill>}</div>
          <p className="mt-1 text-[13px] text-[#475569]">A 6-digit code from an authenticator app when you sign in. Turning it on for creator accounts is coming soon.</p>
        </div>
      </div>
      <div className="flex flex-col justify-between gap-3 pt-5 sm:flex-row sm:items-center">
        <div><h3 className="text-[16px] font-semibold text-[#0A0F24]">Other devices</h3><p className="mt-1 text-[13px] text-[#475569]">Sign out everywhere else you are signed in. This device stays signed in.</p></div>
        <button type="button" disabled={busy} onClick={() => void run("others")} className={BTN_QUIET}>Sign out other devices</button>
      </div>
      {(sent || error) && <div className="pt-4"><Note tone={error ? "error" : "ok"}>{error ?? (sent === "reset" ? "Check your email for the link." : "Other devices are signed out.")}</Note></div>}
    </div>
  );
}

export function CreatorSettings({ studio }: { studio: CreatorStudio }) {
  const update = useUpdateCreatorAccount();
  const deletion = useRequestDeletion();
  const account = useAccount().data;
  const { user } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [active, setActive] = useState<string>("profile-role");
  const a = studio.account;
  if (!a) return null;
  const jump = (id: string) => { setActive(id); document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); };
  const rows = [
    ["notifyMessages", "New brand messages and offers", "When a brand writes to you or sends an offer.", a.notifyMessages],
    ["notifyClaimAttempts", "Someone tries to claim my accounts", "When another person tries to claim one of your accounts.", a.notifyClaimAttempts],
  ] as const;
  return (
    <div>
      <PageHead title="Account Settings & Notifications" sub="Your profile, sign-in, alerts and account."
        right={studio.verified ? <Pill tone="cyan"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />Confirmed account</Pill> : undefined} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <aside className="sticky top-16 z-10 -mx-4 bg-[#F8FAFC]/95 px-4 py-2 backdrop-blur-sm lg:top-24 lg:col-span-3 lg:mx-0 lg:bg-transparent lg:p-0">
          <nav aria-label="Settings sections" className="no-scrollbar flex gap-2 overflow-x-auto lg:flex-col lg:gap-1 lg:rounded-2xl lg:border lg:border-[#E2E8F0] lg:bg-white lg:p-2.5 lg:shadow-sm">
            {SECTIONS.map(([id, label, Icon]) => (
              <button key={id} type="button" onClick={() => jump(id)} aria-current={active === id ? "true" : undefined}
                className={`press flex shrink-0 items-center gap-3 whitespace-nowrap rounded-full px-3.5 py-2 text-[12px] font-semibold lg:rounded-xl lg:py-2.5 lg:text-[14px] ${active === id ? "bg-[#0A0F24] text-white" : "border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0A0F24] lg:border-0 lg:hover:bg-[#F1F5F9]"}`}>
                <Icon className="hidden h-5 w-5 lg:block" aria-hidden />{label}
              </button>
            ))}
          </nav>
        </aside>
        <div className="space-y-6 lg:col-span-9">
          <Block id="profile-role" title="Profile & Role" sub="Who you are on MUSHIN, and whether you are taking new work." right={<Pill tone="cyan">Creator</Pill>}>
            <div className="mb-6 flex flex-col gap-2 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 sm:flex-1"><p className="truncate text-[14px] font-semibold text-[#0A0F24]">{user?.name}</p><p className="truncate text-[13px] text-[#475569]">{user?.email}</p></div>
              <span className="text-[12px] text-[#475569]">Your name and photo on brand pages come from your Media Kit.</span>
            </div>
            <h3 className="mb-2.5 text-[12px] font-semibold text-[#0A0F24]">Availability</h3>
            <div role="radiogroup" aria-label="Availability" className="grid gap-3 sm:grid-cols-3">
              {([["available", "Taking new work", "Brands see you are open to offers."], ["busy", "Busy for now", "Brands can still write; offers may wait."], ["paused", "Not taking work", "Brands see you are not taking offers."]] as const).map(([id, text, help]) => (
                <button key={id} type="button" role="radio" aria-checked={a.availability === id} disabled={update.isPending} onClick={() => update.mutate({ availability: id })}
                  className={`press rounded-xl border p-4 text-left ${a.availability === id ? "border-[#0A0F24] bg-[#F8FAFC]" : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1]"}`}>
                  <span className="block text-[14px] font-semibold text-[#0A0F24]">{text}</span><span className="mt-0.5 block text-[13px] text-[#475569]">{help}</span>
                </button>
              ))}
            </div>
            <p className="mt-4 text-[12px] text-[#475569]">Creator Agreement version <span className="font-mono">{a.agreementVersion}</span>, accepted alongside MUSHIN's Terms. An account is either a brand or a creator.</p>
          </Block>
          <Block id="login-security" title="Login & Security" sub="Keep your MUSHIN account and payouts protected."><Security twoStep={account?.user.twoStepEnabled} /></Block>
          <Block id="notifications" title="Notifications" sub="Choose which emails MUSHIN sends you. In-app alerts always show in Deals & Messages.">
            <div className="divide-y divide-[#E2E8F0]">
              {rows.map(([key, text, help, on]) => (
                <div key={key} className="flex items-center justify-between gap-4 py-4 first:pt-0">
                  <div className="min-w-0"><p className="text-[14px] font-semibold text-[#0A0F24]">{text}</p><p className="text-[13px] text-[#475569]">{help}</p></div>
                  <Toggle checked={on} label={text} disabled={update.isPending} onChange={(v) => update.mutate({ [key]: v })} />
                </div>
              ))}
              <div className="-mx-2 flex items-center justify-between gap-4 rounded-xl bg-[#F8FAFC] px-2 py-4">
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-[14px] font-semibold text-[#0A0F24]">Payout account changed</p><Pill tone="amber"><Lock className="h-3 w-3" aria-hidden />Always on</Pill></div><p className="text-[13px] text-[#475569]">A security alert whenever your payout details change. It cannot be turned off.</p></div>
                <Toggle checked label="Payout account changed (always on)" disabled onChange={() => undefined} />
              </div>
            </div>
            {update.error && <div className="mt-3"><Note tone="error">{errorText(update.error)}</Note></div>}
          </Block>
          <Block id="privacy-account" title="Privacy & Account" sub="Your claims and published profile are removed after MUSHIN reviews the request. Deals still open must be settled first.">
            {a.deletionRequestedAt ? <Note tone="info">Requested on {when(a.deletionRequestedAt)}. MUSHIN reviews it, then removes your creator data.</Note> : (
              <button type="button" onClick={() => setConfirming(true)} className={`${BTN_QUIET} text-rose-700 hover:bg-rose-50`}><ShieldAlert className="h-4 w-4" aria-hidden />Request deletion</button>
            )}
            {deletion.error && <div className="mt-3"><Note tone="error">{errorText(deletion.error)}</Note></div>}
          </Block>
        </div>
      </div>
      {confirming && (
        <Dialog label="Delete your creator account?" onClose={() => setConfirming(false)}>
          <p className="text-sm text-slate-700">MUSHIN removes your claims, rates, audience and past work from brand view. The catalogue entry MUSHIN measured stays unless you also ask for it to be removed from MUSHIN.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirming(false)} className={BTN_QUIET}>Keep my account</button>
            <button type="button" disabled={deletion.isPending} onClick={() => deletion.mutate(undefined, { onSuccess: () => setConfirming(false) })} className={`${BTN_PRIMARY} bg-rose-700 hover:bg-rose-800`}>Request deletion</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
