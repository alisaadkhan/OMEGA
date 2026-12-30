import { useEffect, useState } from "react";
import { BarChart3, BriefcaseBusiness, Handshake, Home, LogOut, MessageSquare, Settings as SettingsIcon, Tag, UserRound, Wallet, type LucideIcon } from "lucide-react";
import { CREATOR_AGREEMENT_VERSION, type CreatorStudio } from "@mushin/contracts";
import { useAcceptAgreement, useCreatorPortalData, useCreatorStudio } from "../../api/creator";
import { useAccount } from "../../api/account";
import { useAuth } from "../../auth/AuthContext";
import { LegalGate } from "../dashboard/LegalGate";
import { navigate, onRouteChange, routePath } from "../../lib/route";
import { AddAccount, ClaimCard, ClaimLinkPage, OAuthReturn } from "./ClaimFlow";
import { DemographicsEditor, OwnReviews, PortfolioEditor, ProfileEditor, RatesEditor } from "./PortalEditors";
import { CreatorSettings, Messages } from "./PortalInbox";
import { Orders } from "../orders/Orders";
import { Payouts } from "./Payouts";
import { RoleLinks } from "../dashboard/BrandHome";
import { BTN_CYAN, BTN_PRIMARY, Note, Section, errorText } from "./parts";
import { MISSING_COPY } from "./copy";
import { creatorPath, creatorRoute, pendingClaimToken, saveRole, takeClaimTokenFromAddress, type CreatorRoute, type CreatorView } from "./views";

const NAV: { id: CreatorView; label: string; icon: LucideIcon }[] = [
  { id: "home", label: "Overview", icon: Home },
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "rates", label: "Rates", icon: Tag },
  { id: "demographics", label: "Audience", icon: BarChart3 },
  { id: "portfolio", label: "Past work", icon: BriefcaseBusiness },
  { id: "messages", label: "Messages", icon: MessageSquare },
  { id: "orders", label: "Orders", icon: Handshake },
  { id: "payouts", label: "Payouts", icon: Wallet },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

function Onboarding({ onAccepted }: { onAccepted: () => void }) {
  const accept = useAcceptAgreement();
  const [agreed, setAgreed] = useState(false);
  return (
    <Section title="Welcome to MUSHIN for creators" sub="Claim your profile, set your rates and talk to brands, all through MUSHIN.">
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-4 text-[13.5px] leading-6 text-slate-700">
          <h3 className="mb-2 font-bold text-slate-900">Creator Agreement, in short</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>You only claim accounts that are yours, or that you manage with the creator's permission.</li>
            <li>MUSHIN measures followers and engagement; you cannot change them.</li>
            <li>You keep talking to brands through MUSHIN. Contact details in messages are hidden, and repeated sharing can lead to warnings.</li>
            <li>What you publish (bio, rates, audience, past work) is shown to brands on MUSHIN.</li>
            <li>You can ask to delete your creator account at any time.</li>
          </ul>
          <p className="mt-3 text-[12px] text-slate-500">Version <span className="font-mono">{CREATOR_AGREEMENT_VERSION}</span>. It applies together with MUSHIN's <a href="/terms" className="font-semibold text-[#0E7490] underline">Terms</a> and <a href="/privacy" className="font-semibold text-[#0E7490] underline">Privacy Policy</a>.</p>
        </div>
        <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-800">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0E7490]" />
          I have read and accept the Creator Agreement.
        </label>
        {accept.error && <Note tone="error">{errorText(accept.error)}</Note>}
        <button type="button" disabled={!agreed || accept.isPending} onClick={() => accept.mutate(undefined, { onSuccess: onAccepted })} className={BTN_PRIMARY}>{accept.isPending ? "Saving…" : "Accept and continue"}</button>
      </div>
    </Section>
  );
}

function Overview({ studio }: { studio: CreatorStudio }) {
  const { percent, missing } = studio.completeness;
  const r = studio.reliability;
  return (
    <div className="space-y-6">
      {studio.protectedMinor && <Note tone="warn">This account belongs to a protected minor. Your portal is read-only and messages stay closed until MUSHIN staff review it with a parent or guardian.</Note>}
      {studio.account?.status === "suspended" && <Note tone="error">Your creator account is suspended. Contact MUSHIN support.</Note>}
      <Section title="Your profile" sub={studio.verified ? "Brands see your published profile." : "Verify one account to publish your profile to brands."}>
        <div className="flex items-center gap-3">
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile complete">
            <div className="h-full rounded-full bg-[#06B6D4]" style={{ width: `${percent}%` }} />
          </div>
          <span className="text-sm font-bold text-slate-900 tabular-nums">{percent}%</span>
        </div>
        {missing.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">{missing.map((m) => <li key={m} className="rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-semibold text-slate-700">{MISSING_COPY[m] ?? m}</li>)}</ul>
        )}
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[["Deals done on MUSHIN", String(r.completedDeals)], ["Reply time", r.responseTimeHours === null ? "—" : `${r.responseTimeHours} h`], ["On time", r.onTimeDeliveryPct === null ? "—" : `${r.onTimeDeliveryPct}%`], ["Completed", r.completionRatePct === null ? "—" : `${r.completionRatePct}%`]].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-slate-50 p-3"><dt className="text-[11.5px] text-slate-600">{k}</dt><dd className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">{v}</dd></div>
          ))}
        </dl>
        <p className="mt-2 text-[12px] text-slate-500">Measured by MUSHIN from deals done through MUSHIN, never typed in.</p>
      </Section>
      <section aria-label="Your accounts" className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Your accounts</h2>
        {studio.claims.length === 0 ? <p className="text-sm text-slate-600">No accounts yet. Add one below.</p> : studio.claims.map((c) => <ClaimCard key={c.id} claim={c} />)}
      </section>
      {!studio.protectedMinor && studio.account?.status === "active" && <AddAccount verified={studio.verified} />}
    </div>
  );
}

function Editors({ view, studio }: { view: CreatorView; studio: CreatorStudio }) {
  const data = useCreatorPortalData(true);
  const readOnly = studio.protectedMinor || studio.account?.status !== "active";
  if (data.isPending) return <p className="text-sm text-slate-500" role="status">Loading…</p>;
  if (data.error) return <Note tone="error">{errorText(data.error)}</Note>;
  const d = data.data;
  if (view === "profile") return <div className="space-y-6"><ProfileEditor data={d} verified={studio.verified} readOnly={readOnly} /><OwnReviews /></div>;
  if (view === "rates") return <RatesEditor data={d} verified={studio.verified} readOnly={readOnly} />;
  if (view === "demographics") return <DemographicsEditor data={d} readOnly={readOnly} />;
  return <PortfolioEditor data={d} verified={studio.verified} readOnly={readOnly} />;
}

/** /creator/*: the creator side of the same MUSHIN account (Stage 2). No payouts until escrow (Stage 3). */
export function CreatorPortal({ onBrand, onExit }: { onBrand: () => void; onExit: () => void }) {
  const { logout } = useAuth();
  const [route, setRoute] = useState<CreatorRoute>(() => creatorRoute(routePath()) ?? { kind: "portal", view: "home" });
  const [token] = useState(() => (creatorRoute(routePath())?.kind === "claim" ? takeClaimTokenFromAddress() : pendingClaimToken()));
  useEffect(() => onRouteChange(() => { const r = creatorRoute(routePath()); if (r) setRoute(r); }), []);
  useEffect(() => { saveRole("creator"); document.title = "MUSHIN for creators"; }, []);
  const studio = useCreatorStudio();
  // One role per account (owner, 30 Dec): a brand account (a claim link sent to a brand's email, say) is told so here,
  // before the creator agreement, instead of being refused at the last step. The server refuses it as well.
  const roles = useAccount().data?.roles;
  const brandOnly = !!roles && roles.brand.enabled && !roles.creator.enabled;
  const go = (v: CreatorView) => { navigate(creatorPath(v)); setRoute({ kind: "portal", view: v }); window.scrollTo(0, 0); };
  const s = studio.data;
  const needsAgreement = s && (!s.account || s.account.agreementVersion !== s.agreementVersion);
  const view = route.kind === "portal" ? route.view : null;

  let body: React.ReactNode;
  if (studio.isPending) body = <p className="text-sm text-slate-500" role="status">Loading your portal…</p>;
  else if (studio.error || !s) body = <Note tone="error">{errorText(studio.error) ?? "Could not load your portal."}</Note>;
  else if (brandOnly && !s.account) body = (
    <Section title="This is a brand account" sub="An account is either a brand or a creator.">
      <p className="text-[13.5px] text-slate-700">To claim a creator profile, sign up for a creator account with a different email and ask MUSHIN for a claim link sent to that email.</p>
      <button type="button" onClick={() => { saveRole("brand"); onBrand(); }} className={`${BTN_PRIMARY} mt-4`}>Go to the brand dashboard</button>
    </Section>
  );
  else if (needsAgreement) body = <Onboarding onAccepted={() => (token ? (navigate("creator/claim"), setRoute({ kind: "claim" })) : go("home"))} />;
  else if (route.kind === "claim") body = <ClaimLinkPage token={token} onDone={() => go("home")} />;
  else if (route.kind === "oauth") body = <OAuthReturn onDone={() => go("home")} />;
  else if (view === "home" || route.kind === "onboarding") body = <Overview studio={s} />;
  else if (view === "messages") body = <Messages enabled={s.verified && !s.protectedMinor} />;
  else if (view === "orders") body = <Orders side="creator" />;
  else if (view === "payouts") body = <Payouts onSignInAgain={() => void logout()} />;
  else if (view === "settings") body = <CreatorSettings studio={s} />;
  else body = <Editors view={view ?? "home"} studio={s} />;

  const unread = s?.unreadMessages ?? 0;
  const items = NAV.map((n) => ({ ...n, active: view === n.id || (n.id === "home" && route.kind !== "portal") }));
  return (
    <div className="font-staff min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* MUSHIN's Terms (2026-12-14) apply to creators too; the Creator Agreement is accepted next to them, never instead. */}
      <LegalGate />
      <a href="#creator-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold">Skip to content</a>
      <div className="md:flex">
        <aside className="bg-[#0A0F24] text-white md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col">
          <div className="flex items-center justify-between gap-3 px-4 py-4 md:block md:px-5 md:py-6">
            <div>
              <div className="text-lg font-extrabold tracking-tight">MUSHIN</div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#06B6D4]">For creators</div>
            </div>
            <div className="flex gap-2 md:hidden"><RoleLinks current="creator" onBrand={onBrand} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-slate-200 ring-1 ring-white/15 hover:bg-white/10" /></div>
          </div>
          <nav aria-label="Creator portal" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-visible md:pb-0">
            {items.map((n) => (
              <button key={n.id} type="button" onClick={() => go(n.id)} aria-current={n.active ? "page" : undefined}
                className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] ${n.active ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"}`}>
                <n.icon className="h-4 w-4" aria-hidden />{n.label}
                {n.id === "messages" && unread > 0 && <span className="ml-auto rounded-full bg-[#06B6D4] px-1.5 text-[10.5px] font-bold text-[#0A0F24] tabular-nums">{unread}<span className="sr-only"> unread</span></span>}
              </button>
            ))}
          </nav>
          <div className="hidden space-y-2 p-3 md:block">
            {/* No brand switch (30 Dec): only the staff console link, for staff. */}
            <RoleLinks current="creator" onBrand={onBrand} className={`${BTN_CYAN} w-full`} />
            <button type="button" onClick={() => { void logout(); onExit(); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-slate-300 hover:bg-white/5 hover:text-white"><LogOut className="h-4 w-4" aria-hidden />Sign out</button>
          </div>
        </aside>
        <main id="creator-main" className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 md:py-10">
          <h1 className="mb-6 text-2xl font-extrabold tracking-tight text-[#0A0F24]">{route.kind === "claim" ? "Claim your profile" : NAV.find((n) => n.id === view)?.label ?? "Overview"}</h1>
          {body}
          <div className="mt-10 md:hidden"><button type="button" onClick={() => { void logout(); onExit(); }} className="text-sm font-semibold text-slate-600 hover:text-slate-900">Sign out</button></div>
        </main>
      </div>
    </div>
  );
}
