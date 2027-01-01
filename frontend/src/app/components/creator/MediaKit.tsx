import { useState } from "react";
import { CircleDashed, Lock, ShieldCheck } from "lucide-react";
import type { CreatorPortalData, CreatorStudio } from "@mushin/contracts";
import { useCreatorPortalData } from "../../api/creator";
import { PlatformIcon } from "../dashboard/PlatformIcon";
import { MISSING_COPY } from "./copy";
import { Note, ErrorNote } from "./parts";
import { DemographicsEditor, OwnReviews, PortfolioEditor, ProfileEditor, RatesEditor } from "./PortalEditors";
import { PageHead } from "./Shell";
import { BTN_LIGHT, Bar, Card, Pill } from "./ui";
import type { CreatorView } from "./views";

/**
 * Media Kit & Prices (owner's mockup, 30 Dec): three tabs over the existing editors, an Edit / Preview switch that shows
 * what brands read, and the profile-strength rail. Followers and engagement stay MUSHIN-measured and locked.
 */
type Tab = "profile" | "audience" | "work";
const TABS: { id: Tab; label: string; view: CreatorView }[] = [
  { id: "profile", label: "Profile & Prices", view: "profile" },
  { id: "audience", label: "Audience", view: "demographics" },
  { id: "work", label: "Past work & Reviews", view: "portfolio" },
];
const tabOf = (v: CreatorView): Tab => (v === "demographics" ? "audience" : v === "portfolio" ? "work" : "profile");
const DONE = new Set(["verified_anchor", "auto_verified_via_anchor"]);

function Connected({ studio, go }: { studio: CreatorStudio; go: (v: CreatorView) => void }) {
  return (
    <Card className="p-5 sm:p-6" label="Connected accounts">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div><h2 className="text-[18px] font-bold text-[#0A0F24]">Connected accounts</h2><p className="mt-0.5 text-[13px] text-[#475569]">Confirm your accounts to show MUSHIN-measured follower counts to brands.</p></div>
        <button type="button" onClick={() => go("accounts")} className={`${BTN_LIGHT} min-h-9 shrink-0 text-[12px]`}>Manage</button>
      </div>
      {studio.claims.length === 0 ? <p className="text-[13px] text-[#475569]">No accounts yet.</p> : (
        <ul className="divide-y divide-[#E2E8F0]">
          {studio.claims.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9]"><PlatformIcon platform={c.platform} className="h-5 w-5" /></span>
                <div className="min-w-0"><p className="truncate text-[14px] font-semibold text-[#0A0F24]">@{c.handle}</p><p className="truncate text-[13px] text-[#475569] tabular-nums">{c.followerBand ? `${c.followerBand} followers` : c.platform === "facebook" ? "Followers not measured" : "Not measured yet"}</p></div>
              </div>
              {DONE.has(c.state) ? <Pill tone="cyan"><Lock className="h-3 w-3" aria-hidden />Confirmed</Pill> : c.state === "pending_review" ? <Pill>Under review</Pill> : <Pill tone="amber">Not confirmed</Pill>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Strength({ studio, go }: { studio: CreatorStudio; go: (v: CreatorView) => void }) {
  const { percent, missing } = studio.completeness;
  const r = studio.reliability;
  const label = percent >= 100 ? "Complete" : percent >= 70 ? "Strong" : percent >= 40 ? "Good start" : "Just started";
  const to = (m: string): CreatorView => (m === "verification" ? "accounts" : m === "rates" ? "rates" : m === "demographics" ? "demographics" : m === "portfolio" ? "portfolio" : "profile");
  return (
    <aside className="space-y-6 lg:sticky lg:top-24">
      <Card className="p-5 sm:p-6" label="Profile strength">
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-[18px] font-bold text-[#0A0F24]">Profile strength: <span className="tabular-nums">{percent}%</span></h2><Pill tone="cyan">{label}</Pill></div>
        <Bar value={percent} label="Profile complete" className="mb-4 h-2.5" />
        {missing.length > 0 ? (
          <>
            <p className="mb-4 text-[13px] text-[#475569]">Finish {missing.length === 1 ? "the last item" : `the remaining ${missing.length} items`} so brands find a complete profile.</p>
            <ul className="space-y-2.5">
              {missing.map((m) => (
                <li key={m}><button type="button" onClick={() => go(to(m))} className="press flex w-full items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-left hover:border-[#CBD5E1]"><CircleDashed className="h-4 w-4 shrink-0 text-[#92400E]" aria-hidden /><span className="text-[12px] font-semibold text-[#0A0F24]">{MISSING_COPY[m] ?? m}</span></button></li>
              ))}
            </ul>
          </>
        ) : <p className="text-[13px] text-[#475569]">Everything brands look for is filled in.</p>}
      </Card>
      <Card className="p-5 sm:p-6" label="Track record">
        <h2 className="mb-3 text-[16px] font-bold text-[#0A0F24]">Track record</h2>
        <dl className="grid grid-cols-2 gap-2.5 tabular-nums">
          {[["Deals done", String(r.completedDeals)], ["Reply time", r.responseTimeHours === null ? "—" : `${r.responseTimeHours} h`], ["On time", r.onTimeDeliveryPct === null ? "—" : `${r.onTimeDeliveryPct}%`], ["Completed", r.completionRatePct === null ? "—" : `${r.completionRatePct}%`]].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-[#F8FAFC] p-3"><dt className="text-[11px] text-[#475569]">{k}</dt><dd className="mt-0.5 text-[16px] font-bold text-[#0A0F24]">{v}</dd></div>
          ))}
        </dl>
        <p className="mt-2 text-[12px] text-[#475569]">Measured by MUSHIN from deals done through MUSHIN, never typed in.</p>
      </Card>
      <div className="rounded-2xl bg-[#0A0F24] p-5 text-white shadow-sm sm:p-6">
        <div className="mb-2 flex items-center gap-2.5"><ShieldCheck className="h-5 w-5 text-[#06B6D4]" aria-hidden /><h3 className="text-[16px] font-semibold">Payment protected</h3></div>
        <p className="text-[13px] text-slate-300">Brands pay MUSHIN before you start. MUSHIN holds the money and pays you after the brand approves your post.</p>
      </div>
    </aside>
  );
}

/** What a brand reads on your profile, built from your saved profile, rates and past work. */
function Preview({ d }: { d: CreatorPortalData }) {
  const f = d.profile.fields;
  return (
    <Card className="pop-in space-y-5 p-5 sm:p-6" label="Preview">
      <Note tone="info">This is what brands see once your profile is published. Contact details in it are hidden from brands.</Note>
      <div><h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#475569]">About</h2><p className="mt-1 whitespace-pre-wrap text-[14px] text-[#0A0F24]">{f.bio || "No bio yet."}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">{[f.city, ...(f.niches ?? []), ...(f.languages ?? [])].filter(Boolean).map((x) => <Pill key={x as string}>{x}</Pill>)}</div></div>
      <div><h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#475569]">Packages &amp; prices</h2>
        {d.rates.tiers.length === 0 ? <p className="mt-1 text-[14px] text-[#475569]">Rate not listed.</p> : (
          <ul className="mt-2 space-y-2">{d.rates.tiers.map((t, i) => <li key={i} className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"><span className="text-[14px] font-semibold text-[#0A0F24]">{t.service}{t.turnaroundDays ? <span className="block text-[12px] font-normal text-[#475569]">Delivery in {t.turnaroundDays} days</span> : null}</span><span className="text-[16px] font-bold text-[#0A0F24] tabular-nums">PKR {t.amount.toLocaleString("en-PK")}</span></li>)}</ul>
        )}</div>
      <div><h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#475569]">Past work</h2>
        {d.portfolio.items.length === 0 ? <p className="mt-1 text-[14px] text-[#475569]">No past work added yet.</p> : (
          <ul className="mt-2 grid gap-3 sm:grid-cols-3">{d.portfolio.items.map((p) => <li key={p.id} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"><p className="text-[14px] font-semibold text-[#0A0F24]">{p.title}</p>{p.description && <p className="mt-1 line-clamp-2 text-[13px] text-[#475569]">{p.description}</p>}</li>)}</ul>
        )}</div>
    </Card>
  );
}

export function MediaKit({ view, studio, go }: { view: CreatorView; studio: CreatorStudio; go: (v: CreatorView) => void }) {
  const data = useCreatorPortalData(true);
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const tab = tabOf(view);
  const readOnly = studio.protectedMinor || studio.account?.status !== "active";
  const toggle = (
    <div role="group" aria-label="View mode" className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] p-1">
      {(["edit", "preview"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`press rounded-lg px-3.5 py-1.5 text-[12px] font-semibold ${mode === m ? "bg-white text-[#0A0F24] shadow-sm" : "text-[#475569] hover:text-[#0A0F24]"}`}>{m === "edit" ? "Edit" : "Preview"}</button>)}
    </div>
  );
  let body: React.ReactNode;
  if (data.isPending) body = <div className="space-y-4" role="status" aria-label="Loading"><div className="skeleton h-64 rounded-2xl" /><div className="skeleton h-40 rounded-2xl" /></div>;
  else if (data.error) body = <ErrorNote error={data.error} onRetry={() => void data.refetch()} />;
  else if (mode === "preview") body = <Preview d={data.data} />;
  else if (tab === "profile") body = <div className="space-y-6"><ProfileEditor data={data.data} verified={studio.verified} readOnly={readOnly} /><Connected studio={studio} go={go} /><RatesEditor data={data.data} verified={studio.verified} readOnly={readOnly} /></div>;
  else if (tab === "audience") body = <DemographicsEditor data={data.data} readOnly={readOnly} />;
  else body = <div className="space-y-6"><PortfolioEditor data={data.data} verified={studio.verified} readOnly={readOnly} /><OwnReviews /></div>;
  return (
    <div>
      <PageHead title="Media Kit & Prices" sub="Your public creator profile, confirmed reach, and collaboration rates." right={toggle} />
      <div role="tablist" aria-label="Media Kit sections" className="no-scrollbar mb-6 flex items-center gap-6 overflow-x-auto border-b border-[#E2E8F0]">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => go(t.view)}
            className={`-mb-px whitespace-nowrap border-b-2 pb-3 text-[14px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] ${tab === t.id ? "border-[#06B6D4] text-[#0A0F24]" : "border-transparent text-[#475569] hover:text-[#0A0F24]"}`}>{t.label}</button>
        ))}
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div key={`${tab}-${mode}`} role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label} className="rise min-w-0 lg:col-span-8">{body}</div>
        <div className="order-first lg:order-none lg:col-span-4"><Strength studio={studio} go={go} /></div>
      </div>
    </div>
  );
}
