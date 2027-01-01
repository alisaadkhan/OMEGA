import { useEffect, useState } from "react";
import { CREATOR_AGREEMENT_VERSION } from "@mushin/contracts";
import { useAcceptAgreement, useCreatorStudio } from "../../api/creator";
import { useAccount } from "../../api/account";
import { useAuth } from "../../auth/AuthContext";
import { LegalGate } from "../dashboard/LegalGate";
import { navigate, onRouteChange, routePath } from "../../lib/route";
import { ClaimLinkPage, OAuthReturn } from "./ClaimFlow";
import { ConfirmAccounts } from "./ConfirmAccounts";
import { CreatorHome } from "./CreatorHome";
import { DealsInbox } from "./DealsInbox";
import { HowPayments } from "./HowPayments";
import { MediaKit } from "./MediaKit";
import { CreatorSettings } from "./CreatorSettings";
import { Payouts } from "./Payouts";
import { BTN_PRIMARY, Section, ErrorNote } from "./parts";
import { CreatorShell, PageHead, groupOf } from "./Shell";
import { creatorPath, creatorRoute, pendingClaimToken, saveRole, takeClaimTokenFromAddress, type CreatorRoute, type CreatorView } from "./views";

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
        {accept.error && <ErrorNote error={accept.error} />}
        <button type="button" disabled={!agreed || accept.isPending} onClick={() => accept.mutate(undefined, { onSuccess: onAccepted })} className={BTN_PRIMARY}>{accept.isPending ? "Saving…" : "Accept and continue"}</button>
      </div>
    </Section>
  );
}

/** /creator/*: the creator side of the same MUSHIN account (Stage 2). No payouts until escrow (Stage 3). */
export function CreatorPortal({ onBrand, onExit }: { onBrand: () => void; onExit: () => void }) {
  const { logout, user } = useAuth();
  const [route, setRoute] = useState<CreatorRoute>(() => creatorRoute(routePath()) ?? { kind: "portal", view: "home" });
  const [token] = useState(() => (creatorRoute(routePath())?.kind === "claim" ? takeClaimTokenFromAddress() : pendingClaimToken()));
  useEffect(() => onRouteChange(() => { const r = creatorRoute(routePath()); if (r) setRoute(r); }), []);
  useEffect(() => { saveRole("creator"); document.title = "MUSHIN for creators"; }, []);
  const studio = useCreatorStudio();
  // One role per account (owner, 30 Dec): a brand account (a claim link sent to a brand's email, say) is told so here,
  // before the creator agreement, instead of being refused at the last step. The server refuses it as well.
  const roles = useAccount().data?.roles;
  const brandOnly = !!roles && roles.brand.enabled && !roles.creator.enabled;
  const go = (v: CreatorView, id?: string) => { navigate(creatorPath(v, id)); setRoute({ kind: "portal", view: v, ...(id ? { id } : {}) }); window.scrollTo(0, 0); };
  const s = studio.data;
  const needsAgreement = s && (!s.account || s.account.agreementVersion !== s.agreementVersion);
  const view = route.kind === "portal" ? route.view : null;
  const id = route.kind === "portal" ? route.id ?? null : null;
  const name = user?.name ?? "Creator";
  const anchor = s?.claims.find((c) => c.isAnchor);

  let body: React.ReactNode;
  if (studio.isPending) body = <div className="space-y-4" role="status" aria-label="Loading your portal"><div className="skeleton h-12 w-64 rounded-xl" /><div className="skeleton h-24 rounded-2xl" /><div className="grid gap-6 md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-28 rounded-2xl" />)}</div></div>;
  else if (studio.error || !s) body = <ErrorNote error={studio.error} fallback="Could not load your portal." onRetry={() => void studio.refetch()} />;
  else if (brandOnly && !s.account) body = (
    <Section title="This is a brand account" sub="An account is either a brand or a creator.">
      <p className="text-[13.5px] text-slate-700">To claim a creator profile, sign up for a creator account with a different email and ask MUSHIN for a claim link sent to that email.</p>
      <button type="button" onClick={() => { saveRole("brand"); onBrand(); }} className={`${BTN_PRIMARY} mt-4`}>Go to the brand dashboard</button>
    </Section>
  );
  else if (needsAgreement) body = <Onboarding onAccepted={() => (token ? (navigate("creator/claim"), setRoute({ kind: "claim" })) : go("home"))} />;
  else if (route.kind === "claim") body = <ClaimLinkPage token={token} onDone={() => go("home")} />;
  else if (route.kind === "oauth") body = <OAuthReturn onDone={() => go("home")} />;
  else if (view === "home" || route.kind === "onboarding") body = <CreatorHome studio={s} name={name} go={go} openDeal={(d) => go("orders", d)} />;
  else if (view === "messages" || view === "orders") body = <DealsInbox studio={s} view={view} id={id} go={go} />;
  else if (view === "payouts") body = <><PageHead title="Payouts" sub="What MUSHIN holds for you, where you are paid, and what you were paid." /><Payouts onSignInAgain={() => void logout()} /></>;
  else if (view === "payments") body = <HowPayments go={go} />;
  else if (view === "settings") body = <CreatorSettings studio={s} />;
  else if (view === "accounts") body = <ConfirmAccounts studio={s} go={go} />;
  else body = <MediaKit view={view ?? "profile"} studio={s} go={go} />;

  const signOut = () => { void logout(); onExit(); };
  // Claim, OAuth and the agreement are focused steps: the frame shows, the page sits in a narrow column.
  const narrow = !s || needsAgreement || route.kind === "claim" || route.kind === "oauth" || (brandOnly && !s.account);
  return (
    <>
      {/* MUSHIN's Terms (2026-12-14) apply to creators too; the Creator Agreement is accepted next to them, never instead. */}
      <LegalGate />
      <CreatorShell active={groupOf(view)} unread={s?.unreadMessages ?? 0} name={name} avatarUrl={anchor?.avatarUrl ?? null} onGo={go} onSignOut={signOut}>
        {narrow ? <div className="mx-auto max-w-[560px]">{body}</div> : body}
      </CreatorShell>
    </>
  );
}
