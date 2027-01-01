import { useState } from "react";
import { Clock, Lock, ShieldCheck, Wallet, X } from "lucide-react";
import type { CreatorStudio } from "@mushin/contracts";
import { useCreatorThreads } from "../../api/creator";
import { useDeals, usePayouts } from "../../api/escrow";
import { PlatformIcon } from "../dashboard/PlatformIcon";
import { rupees } from "../orders/deal-copy";
import { CLAIM_STATE_COPY } from "./copy";
import { ErrorNote, Note } from "./parts";
import { TestModePill } from "./Shell";
import { BTN_DARK, BTN_LIGHT, Bar, Card, DealPill, Monogram, Pill, ago, day, isActiveDeal } from "./ui";
import type { CreatorView } from "./views";

/** Creator Home (owner's mockup "Creator Home", 30 Dec): only real data; nothing on this page is a placeholder. */
const DONE = new Set(["verified_anchor", "auto_verified_via_anchor"]);
const DISMISS = "mushin.creator.bannerDismissed";

function Banner({ studio, go }: { studio: CreatorStudio; go: (v: CreatorView) => void }) {
  const [hidden, setHidden] = useState(() => typeof sessionStorage !== "undefined" && sessionStorage.getItem(DISMISS) === "1");
  const total = studio.claims.length;
  const done = studio.claims.filter((c) => DONE.has(c.state)).length;
  if (hidden || (total > 0 && done === total)) return null;
  const left = total - done;
  const title = total === 0 ? "Add your first account" : `Finish confirming ${left} account${left === 1 ? "" : "s"}`;
  return (
    <Card className="rise flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:px-6" style={{ ["--i" as string]: 1 }}>
      <div className="flex items-start gap-3.5 sm:items-center">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ECFEFF] text-[#0E7490]"><ShieldCheck className="h-5 w-5" aria-hidden /></span>
        <div>
          <div className="flex flex-wrap items-center gap-2"><span className="text-[14px] font-bold text-[#0A0F24]">{title}</span>{total > 0 && <Pill tone="cyan"><span className="tabular-nums">{done} of {total} done</span></Pill>}</div>
          <p className="text-[13px] text-[#475569]">Confirm your social accounts to receive brand offers and protected payouts.</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" onClick={() => go("accounts")} className={`${BTN_DARK} w-full sm:w-auto`}>{total === 0 ? "Add account" : "Confirm accounts"}</button>
        <button type="button" aria-label="Dismiss" onClick={() => { sessionStorage.setItem(DISMISS, "1"); setHidden(true); }} className="press rounded-full p-2 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0A0F24]"><X className="h-4 w-4" aria-hidden /></button>
      </div>
    </Card>
  );
}

function Balances() {
  const q = usePayouts();
  const s = q.data;
  const tiles: { label: string; value: number; sub: string; icon: typeof Lock; dark?: boolean }[] = s ? [
    { label: "Held for active deals", value: s.balances.heldMinor, sub: "Paid by brands and held by MUSHIN", icon: Lock },
    { label: "Clearing soon", value: s.balances.pendingClearanceMinor, sub: "Approved work in the clearing period", icon: Clock },
    { label: "Ready to withdraw", value: s.balances.availableMinor, sub: s.liveMoney ? "Sent to you by MUSHIN" : "Ready when live payouts launch", icon: Wallet, dark: true },
  ] : [];
  return (
    <section aria-labelledby="balances-h" className="rise flex flex-col gap-3.5" style={{ ["--i" as string]: 2 }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="balances-h" className="text-[20px] font-bold text-[#0A0F24]">Balances</h2>
        {s && !s.liveMoney && <TestModePill />}
      </div>
      {q.isPending ? <div className="grid gap-3 md:grid-cols-3 md:gap-6">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[124px] rounded-2xl" />)}</div>
        : q.error ? <ErrorNote error={q.error} fallback="Could not load your balances." onRetry={() => void q.refetch()} />
        : !s ? <Note tone="info">Balances show here once you have a verified account.</Note>
        : (
          <div className="grid gap-3 md:grid-cols-3 md:gap-6">
            {tiles.map((t) => (
              <div key={t.label} className={`flex items-center justify-between gap-3 rounded-2xl border p-4 shadow-sm md:flex-col md:items-stretch md:p-6 ${t.dark ? "border-[#0A0F24] bg-[#0A0F24] text-white" : "border-[#E2E8F0] bg-white"}`}>
                <div className="flex min-w-0 flex-col gap-0.5 md:order-2 md:gap-1">
                  <p className={`text-[13px] font-medium md:hidden ${t.dark ? "text-slate-300" : "text-[#475569]"}`}>{t.label}</p>
                  <p className={`text-[24px] font-bold leading-8 tabular-nums ${t.dark ? "text-white" : "text-[#0A0F24]"}`}>{rupees(t.value)}</p>
                  <p className={`truncate text-[13px] ${t.dark ? "text-slate-300" : "text-[#475569]"}`}>{t.sub}</p>
                </div>
                <div className="flex items-center justify-between md:order-1">
                  <span aria-hidden className={`hidden text-[13px] font-medium md:inline ${t.dark ? "text-slate-300" : "text-[#475569]"}`}>{t.label}</span>
                  <span className={`flex h-10 w-10 items-center justify-center rounded-full md:h-8 md:w-8 ${t.dark ? "bg-white/10 text-[#06B6D4]" : "bg-[#ECFEFF] text-[#0E7490]"}`}><t.icon className="h-[18px] w-[18px]" aria-hidden /></span>
                </div>
              </div>
            ))}
          </div>
        )}
    </section>
  );
}

function Accounts({ studio, go }: { studio: CreatorStudio; go: (v: CreatorView) => void }) {
  const total = studio.claims.length;
  const done = studio.claims.filter((c) => DONE.has(c.state)).length;
  return (
    <Card className="rise overflow-hidden lg:col-span-7" label="Confirm your accounts" style={{ ["--i" as string]: 3 }}>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] px-4 py-4 sm:px-6 sm:py-5">
        <h2 className="text-[16px] font-bold text-[#0A0F24]">Confirm your accounts</h2>
        {total > 0 && <div className="flex w-full items-center gap-3 sm:w-auto"><span className="text-[13px] text-[#475569] tabular-nums">{done} of {total} confirmed</span><Bar value={(done / total) * 100} label="Accounts confirmed" className="flex-1 sm:w-24 sm:flex-none" /></div>}
      </div>
      {total === 0 ? (
        <div className="px-6 py-8 text-center"><p className="text-[14px] text-[#475569]">No accounts yet. Add your Instagram, TikTok, YouTube or Facebook profile to start.</p><button type="button" onClick={() => go("accounts")} className={`${BTN_DARK} mt-4`}>Add an account</button></div>
      ) : (
        <ul className="divide-y divide-[#E2E8F0]">
          {studio.claims.map((c) => {
            const ok = DONE.has(c.state);
            return (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#F8FAFC] sm:px-6 sm:py-4">
                <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] sm:h-10 sm:w-10"><PlatformIcon platform={c.platform} className="h-[18px] w-[18px]" /></span>
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-[#0A0F24]">@{c.handle}</p>
                    <p className="truncate text-[13px] text-[#475569] tabular-nums">{ok ? (c.followerBand ? `${c.followerBand} followers` : "Confirmed") : CLAIM_STATE_COPY[c.state].label}</p>
                  </div>
                </div>
                {ok ? <Pill tone="cyan"><Lock className="h-3 w-3" aria-hidden />Confirmed</Pill>
                  : c.state === "pending_review" ? <Pill tone="slate">Under review</Pill>
                  : <button type="button" onClick={() => go("accounts")} className={`${BTN_LIGHT} min-h-9 shrink-0 px-3 text-[12px]`}>Confirm</button>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Deals({ go, openDeal }: { go: (v: CreatorView) => void; openDeal: (id: string) => void }) {
  const q = useDeals("creator");
  const active = (q.data?.orders ?? []).filter((o) => isActiveDeal(o.status)).slice(0, 3);
  return (
    <section aria-labelledby="deals-h" className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 id="deals-h" className="text-[16px] font-bold text-[#0A0F24]">Active Deals</h2>
        <button type="button" onClick={() => go("orders")} className="text-[12px] font-semibold text-[#0E7490] hover:underline">View all deals</button>
      </div>
      {q.isPending ? <div className="skeleton h-[132px] rounded-2xl" /> : q.error ? <ErrorNote error={q.error} fallback="Could not load your deals." onRetry={() => void q.refetch()} /> : active.length === 0 ? (
        <Card className="p-5 text-[13px] text-[#475569]">No active deals yet. When a brand sends you an offer, it shows here.</Card>
      ) : active.map((o, i) => (
        <Card key={o.id} as="article" className="rise lift flex flex-col gap-4 p-4 sm:p-5" style={{ ["--i" as string]: 4 + i }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <Monogram name={o.brand.name} />
              <div className="min-w-0">
                <h3 className="text-[14px] font-semibold leading-snug text-[#0A0F24]">{o.brand.name} — {o.title}</h3>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[#475569] tabular-nums"><span className="font-semibold text-[#0A0F24]">{rupees(o.netMinor)}</span><span aria-hidden>·</span><span>Updated {day(o.updatedAt)}</span></p>
              </div>
            </div>
            <DealPill status={o.status} />
          </div>
          <div className="flex justify-end border-t border-[#E2E8F0] pt-3">
            <button type="button" onClick={() => openDeal(o.id)} className={`${BTN_LIGHT} min-h-9 w-full text-[12px] sm:w-auto`}>Open deal</button>
          </div>
        </Card>
      ))}
    </section>
  );
}

function Activity({ messagesOpen }: { messagesOpen: boolean }) {
  const deals = useDeals("creator");
  const threads = useCreatorThreads(messagesOpen);
  const rows = [
    ...(deals.data?.orders ?? []).map((o) => ({ key: o.id, who: o.brand.name, what: o.waitingFor, at: o.updatedAt })),
    ...(threads.data?.threads ?? []).map((t) => ({ key: t.id, who: t.brand, what: t.messages.at(-1)?.from === "creator" ? "you replied" : "sent you a message", at: t.lastMessageAt })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3);
  if (rows.length === 0) return null;
  return (
    <Card className="flex flex-col gap-2.5 px-5 py-4" label="Recent activity">
      <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[#475569]">Recent activity</h3>
      <ul className="flex flex-col gap-2 text-[13px] text-[#475569]">
        {rows.map((r) => <li key={r.key} className="flex items-center justify-between gap-2"><span className="truncate"><span className="font-medium text-[#0A0F24]">{r.who}</span> {r.what}</span><span className="shrink-0 text-[12px] text-[#64748B] tabular-nums">{ago(r.at)}</span></li>)}
      </ul>
    </Card>
  );
}

export function CreatorHome({ studio, name, go, openDeal }: { studio: CreatorStudio; name: string; go: (v: CreatorView) => void; openDeal: (id: string) => void }) {
  const first = name.split(/\s+/)[0] ?? name;
  return (
    <div className="flex flex-col gap-6">
      <section className="rise"><h1 className="text-[20px] font-bold tracking-tight text-[#0A0F24] sm:text-[24px]">Welcome back, {first}</h1><p className="mt-0.5 text-[13px] text-[#475569] sm:text-[14px]">Your creator storefront &amp; payouts</p></section>
      {studio.protectedMinor && <Note tone="warn">This account belongs to a protected minor. Your portal is read-only and messages stay closed until MUSHIN staff review it with a parent or guardian.</Note>}
      {studio.account?.status === "suspended" && <Note tone="error">Your creator account is suspended. Contact MUSHIN support.</Note>}
      <Banner studio={studio} go={go} />
      <Balances />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <Accounts studio={studio} go={go} />
        <div className="flex flex-col gap-5 lg:col-span-5">
          <Deals go={go} openDeal={openDeal} />
          <Activity messagesOpen={studio.verified && !studio.protectedMinor} />
        </div>
      </div>
    </div>
  );
}
