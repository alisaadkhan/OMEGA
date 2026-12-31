import { useState, type ReactNode } from "react";
import { BadgeCheck, ExternalLink } from "lucide-react";
import type { CreatorMarketplace } from "@mushin/contracts";
import { useCreatorMarketplace } from "../../api/creator";
import { useCreatorDealReviews } from "../../api/escrow";
import { navigate } from "../../lib/route";
import { FundedOrderButton } from "../orders/Orders";
import { Stars } from "../orders/WorkroomParts";
import { RatingBadge } from "../orders/Reviews";
import { PLATFORM_LABEL } from "./PlatformIcon";

const AVAILABILITY = { available: "Taking new work", busy: "Busy for now", paused: "Not taking work" } as const;
const GROUPS = [["countries", "Countries"], ["cities", "Cities"], ["ages", "Ages"], ["gender", "Gender"]] as const;
const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;

function Audience({ d }: { d: CreatorMarketplace["demographics"][number] }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-slate-800">{PLATFORM_LABEL[d.platform]} · @{d.handle}</span>
        {d.status === "verified"
          ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800">Checked by MUSHIN from insights</span>
          : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900">Self-reported by the creator</span>}
      </div>
      <dl className="grid gap-2 sm:grid-cols-2">
        {GROUPS.filter(([k]) => d.breakdown[k].length > 0).map(([k, label]) => (
          <div key={k}>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
            <dd className="text-[12.5px] text-slate-800">{d.breakdown[k].slice(0, 4).map((s) => <span key={s.label} className="mr-2 inline-block tabular-nums">{s.label} {Math.round(s.pct)}%</span>)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * Brand view of what the creator published in the creator portal (Stage 2): their own words, rate card, audience (with
 * whether MUSHIN checked it) and past work. Only published data; MUSHIN's measured figures stay in the panel above.
 */
/** Stage 3: a funded order through MUSHIN escrow, for a claimed creator or one MUSHIN holds the money for until they claim. */
function OrderAction({ creatorId, creatorName, claimed }: { creatorId: string; creatorName: string; claimed: boolean }) {
  const [sent, setSent] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FundedOrderButton creatorId={creatorId} creatorName={creatorName} claimed={claimed} onCreated={() => setSent(true)} />
      {sent && <p className="text-[12.5px] text-emerald-800" role="status">Order sent. <button type="button" onClick={() => navigate("dashboard/orders")} className="font-semibold underline">Open Orders</button> to pay the deposit once the creator accepts.</p>}
    </div>
  );
}

/** "Start a funded order" anywhere in the brand app (Approach, campaign terms): reads whether the creator claimed their profile. */
export function FundedOrderAction({ creatorId, creatorName }: { creatorId: string; creatorName: string }) {
  const m = useCreatorMarketplace(creatorId).data;
  if (!m) return null;
  return <OrderAction creatorId={creatorId} creatorName={creatorName} claimed={m.claimed} />;
}

function DealReviews({ creatorId }: { creatorId: string }) {
  const r = useCreatorDealReviews(creatorId).data;
  if (!r || r.count === 0) return <p className="flex items-center gap-2 text-[12px] text-slate-600"><span className="font-semibold text-slate-800">Reviews:</span><RatingBadge average={null} count={0} /> Reviews come only from orders completed through MUSHIN.</p>;
  return (
    <div>
      <h4 className="mb-1.5 flex items-center gap-2 text-[12px] font-bold uppercase tracking-wide text-slate-500">Reviews from MUSHIN orders <RatingBadge average={r.average} count={r.count} className="normal-case tracking-normal" /></h4>
      <ul className="space-y-2">
        {r.reviews.slice(0, 5).map((x, i) => (
          <li key={i} className="text-[13px]"><Stars value={x.rating} />{x.comment && <span className="mt-0.5 block whitespace-pre-wrap text-slate-700">{x.comment}</span>}{x.reply && <span className="mt-1 block border-l-2 border-slate-300 pl-2 text-[12.5px] text-slate-600"><span className="font-semibold">Creator's reply:</span> {x.reply}</span>}</li>
        ))}
      </ul>
    </div>
  );
}

type Tab = "evaluation" | "audience" | "packages" | "reviews";
const TABS: [Tab, string][] = [["evaluation", "Evaluation"], ["audience", "Audience"], ["packages", "Packages & Work"], ["reviews", "Reviews"]];

/**
 * The profile's tabs (owner's 31 Dec design): Evaluation (MUSHIN's measured figures, then the creator's own words),
 * Audience, Packages & Work and Reviews, on every profile. An unclaimed creator's tabs say plainly what is not added yet.
 */
export function CreatorMarketplaceSection({ creatorId, creatorName, measured }: { creatorId: string; creatorName: string; measured?: ReactNode }) {
  const [tab, setTab] = useState<Tab>("evaluation");
  const q = useCreatorMarketplace(creatorId);
  const reviewCount = useCreatorDealReviews(creatorId).data?.count ?? 0;
  const m = q.data;
  if (!m) return <>{measured}</>;
  const claimed = m.claimed;
  const own = claimed ? m.creatorProvided : null;
  const empty = (text: string) => <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-[13px] text-[#475569]">{text}</p>;
  const panels: Record<Tab, ReactNode> = {
    evaluation: (
      <div className="space-y-4">
        {measured}
        {!claimed ? empty("Not yet claimed by the creator. Everything here is measured by MUSHIN; the creator has not added their own bio, rates, audience or past work yet.")
          : own?.bio ? <p className="whitespace-pre-wrap text-[13px] leading-5 text-slate-800">{own.bio}</p> : empty("The creator hasn't written a bio yet.")}
        {own && (own.languages.length > 0 || own.niches.length > 0 || own.city) && (
          <p className="text-[12.5px] text-slate-600">{[own.city, own.languages.join(", "), own.niches.join(" · ")].filter(Boolean).join(" — ")}</p>
        )}
        {own && own.brandSafety.length > 0 && <p className="text-[12.5px] text-slate-600"><span className="font-semibold text-slate-800">Won't promote:</span> {own.brandSafety.join(", ")}</p>}
        {claimed && <p className="text-[11.5px] text-slate-500">Written by the creator. Contact details are hidden; talk to them through MUSHIN.</p>}
      </div>
    ),
    audience: claimed && m.demographics.length > 0 ? (
      <div className="space-y-2">
        <h4 className="text-[12px] font-bold uppercase tracking-wide text-slate-500">Audience</h4>
        {m.demographics.map((d) => <Audience key={`${d.platform}-${d.handle}`} d={d} />)}
      </div>
    ) : empty("Audience details not added yet. MUSHIN only shows checked or creator-submitted audience breakdowns, never estimates."),
    packages: (
      <div className="space-y-4">
        {claimed && m.rateCard.length > 0 ? (
          <div>
            <h4 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-slate-500">Rate card, set by the creator</h4>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {m.rateCard.map((t, i) => (
                <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-[13px]">
                  <span className="font-semibold text-slate-900">{t.service}</span>
                  <span className="font-bold text-slate-900 tabular-nums">{t.amountLabel ?? rs(t.amount)}</span>
                  <span className="w-full text-[11.5px] text-slate-600">{[t.turnaroundDays && `${t.turnaroundDays} days`, t.revisions !== null && `${t.revisions} revision${t.revisions === 1 ? "" : "s"}`, t.usageRights, t.exclusivityFee !== null && `exclusivity ${rs(t.exclusivityFee)}`].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : empty("No fixed packages listed yet.")}
        {claimed && m.portfolio.length > 0 ? (
          <div>
            <h4 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-slate-500">Past work</h4>
            <ul className="space-y-1.5">
              {m.portfolio.map((p) => (
                <li key={p.id} className="text-[13px]">
                  {p.url ? <a href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-[#0E7490] hover:underline">{p.title}<ExternalLink className="h-3 w-3" aria-hidden /></a> : <span className="font-semibold text-slate-900">{p.title}</span>}
                  {p.kind === "mushin_order" && <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">Done through MUSHIN</span>}
                  {p.description && <span className="block text-[12px] text-slate-600">{p.description}</span>}
                </li>
              ))}
            </ul>
          </div>
        ) : empty("No past work added yet.")}
      </div>
    ),
    reviews: <DealReviews creatorId={creatorId} />,
  };
  return (
    <section aria-label="Creator profile details" className="space-y-4">
      {claimed && (
        <div className="flex flex-wrap items-center gap-2">
          <BadgeCheck className="h-4 w-4 text-[#047857]" aria-hidden />
          <h3 className="text-sm font-bold text-slate-900">Confirmed by the creator</h3>
          <span className="text-[12px] text-slate-600">Verified on {m.verifiedPlatforms.map((p) => PLATFORM_LABEL[p]).join(", ")}</span>
          {own?.availability && <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{AVAILABILITY[own.availability]}</span>}
        </div>
      )}
      <div role="tablist" aria-label="Creator profile sections" className="no-scrollbar -mx-4 flex gap-5 overflow-x-auto border-b border-[#E2E8F0] px-4">
        {TABS.map(([id, label]) => (
          <button key={id} id={`cp-tab-${id}`} role="tab" type="button" aria-selected={tab === id} aria-controls="cp-panel" onClick={() => setTab(id)}
            className={`-mb-px shrink-0 border-b-2 pb-2.5 text-[13px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] ${tab === id ? "border-[#06B6D4] text-[#0A0F24]" : "border-transparent text-[#475569] hover:text-[#0A0F24]"}`}>{id === "reviews" ? <>{label} <span className="tabular-nums">({reviewCount})</span></> : label}</button>
        ))}
      </div>
      <div key={tab} id="cp-panel" role="tabpanel" aria-labelledby={`cp-tab-${tab}`} className="rise">{panels[tab]}</div>
      <OrderAction creatorId={creatorId} creatorName={creatorName} claimed={claimed} />
    </section>
  );
}
