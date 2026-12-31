import { ArrowLeft, BadgeCheck, Star } from "lucide-react";
import { useBrandProfile } from "../../api/escrow";
import { BTN_QUIET, Note, errorText } from "../creator/parts";
import { RatingBadge, StarRow } from "./Reviews";

/**
 * A brand's public profile (0165), as a creator sees it before or during a deal: the brand's name, MUSHIN's own trust
 * numbers and creators' revealed reviews. Nothing about the brand's billing, team or contacts is ever sent here.
 */
const CARD = "rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6";

function Skeleton() {
  return (
    <div className="grid gap-5 lg:grid-cols-12" aria-busy="true" aria-label="Loading the brand profile">
      <div className={`${CARD} h-56 animate-pulse motion-reduce:animate-none lg:col-span-8`} />
      <div className={`${CARD} h-56 animate-pulse motion-reduce:animate-none lg:col-span-4`} />
    </div>
  );
}

export function BrandProfile({ workspaceId, onBack }: { workspaceId: string; onBack: () => void }) {
  const q = useBrandProfile(workspaceId);
  const p = q.data;
  const back = <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#0E7490] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]"><ArrowLeft className="h-4 w-4" aria-hidden />Back to deal</button>;
  if (q.isPending) return <div className="space-y-4">{back}<Skeleton /></div>;
  if (q.error || !p) {
    return (
      <div className="space-y-4">{back}
        <Note tone="error"><span className="flex flex-wrap items-center justify-between gap-2">{errorText(q.error) ?? "Could not load this brand."}<button type="button" onClick={() => void q.refetch()} className={BTN_QUIET}>Retry</button></span></Note>
      </div>
    );
  }
  const max = Math.max(1, ...p.distribution);
  return (
    <div className="space-y-5">
      {back}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className={`${CARD} lg:col-span-8`} aria-labelledby="brand-name">
          <div className="flex items-start gap-4">
            <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#0A0F24] text-[16px] font-bold text-white sm:h-14 sm:w-14 sm:text-[18px]">{p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?"}</span>
            <div className="min-w-0">
              <h2 id="brand-name" className="flex flex-wrap items-center gap-2 text-xl font-extrabold tracking-tight text-[#0A0F24]">
                {p.name}
                {p.paymentVerified && <span className="inline-flex items-center gap-1 rounded-full border border-[#CFFAFE] bg-[#ECFEFF] px-2.5 py-0.5 text-[12px] font-semibold text-[#0E7490]"><BadgeCheck className="h-3.5 w-3.5 text-[#06B6D4]" aria-hidden />Confirmed workspace</span>}
              </h2>
              <p className="mt-1 text-[13px] text-[#475569]">
                {[p.city, p.country].filter(Boolean).join(", ") || "Location not shared"}{p.memberSince ? ` · On MUSHIN since ${p.memberSince}` : ""}
              </p>
              <div className="mt-2"><RatingBadge average={p.averageRating} count={p.reviewCount} /></div>
            </div>
          </div>

          <div className="mb-2 mt-6 flex items-center justify-between gap-3 border-t border-[#F1F5F9] pt-5"><h3 className="text-[18px] font-bold text-[#0A0F24]">Reviews from creators</h3>{p.reviews.length > 0 && <span className="text-[12px] font-medium text-[#64748B] tabular-nums">{p.reviews.length} of {p.reviewCount}</span>}</div>
          {p.reviews.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center">
              <Star className="mx-auto h-6 w-6 text-slate-300" aria-hidden />
              <p className="mt-1 text-[13px] font-semibold text-slate-800">No reviews yet</p>
              <p className="text-[12.5px] text-[#475569]">This brand hasn't finished a deal yet — ratings appear after a completed, paid deal.</p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {p.reviews.map((r, i) => (
                <li key={`${r.at}-${i}`} className="rounded-xl border border-[#E2E8F0] p-3.5 text-[13px]">
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold text-slate-900">A verified creator</span><StarRow value={r.rating} /></div>
                  {r.comment && <p className="mt-1 whitespace-pre-wrap text-slate-700">{r.comment}</p>}
                  <p className="mt-1 text-[11.5px] text-slate-500">{new Date(r.at).toLocaleDateString("en-PK", { month: "short", year: "numeric" })}</p>
                  {r.reply && <div className="mt-2 rounded-lg bg-[#F8FAFC] p-2.5 text-[12.5px] text-slate-700"><p className="font-semibold text-slate-800">The brand's reply</p><p className="whitespace-pre-wrap">{r.reply}</p></div>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="order-first space-y-5 lg:order-none lg:col-span-4 lg:sticky lg:top-24 lg:self-start">
          <section className={CARD} aria-labelledby="brand-trust">
            <h3 id="brand-trust" className="mb-3 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">Trust summary</h3>
            {p.averageRating !== null && p.reviewCount > 0 && <div className="mb-4"><p className="flex items-center gap-2 tabular-nums"><span className="text-[34px] font-bold leading-none tracking-tight text-[#0A0F24]">{p.averageRating.toFixed(1)}</span><Star className="h-5 w-5 fill-[#0E7490] text-[#0E7490]" aria-hidden /><span className="text-[12px] font-medium text-[#64748B]">({p.reviewCount} review{p.reviewCount === 1 ? "" : "s"})</span></p><p className="mt-1 text-[12px] text-[#64748B]">From paid, completed deals only.</p></div>}
            {p.completedDeals === 0 ? <p className="rounded-xl bg-[#FFFBEB] p-3 text-[12.5px] font-semibold text-[#92400E]">New — no completed deals yet</p> : (
              <dl className="grid grid-cols-2 gap-3 tabular-nums">
                <div><dt className="text-[11.5px] text-[#475569]">Completed deals</dt><dd className="text-lg font-bold text-slate-900">{p.completedDeals}</dd></div>
                <div><dt className="text-[11.5px] text-[#475569]">Deposits confirmed</dt><dd className="text-lg font-bold text-slate-900">{p.confirmedDeposits}</dd></div>
                <div className="col-span-2"><dt className="text-[11.5px] text-[#475569]">Average time to approve work</dt><dd className="text-lg font-bold text-slate-900">{p.averageApprovalHours === null ? "Not enough data" : `${p.averageApprovalHours} hours`}</dd></div>
              </dl>
            )}
          </section>
          {p.reviewCount > 0 && (
            <section className={CARD} aria-labelledby="brand-dist">
              <h3 id="brand-dist" className="mb-3 text-[13px] font-bold text-slate-900">Rating breakdown</h3>
              <ul className="space-y-1.5">
                {[5, 4, 3, 2, 1].map((n) => {
                  const c = p.distribution[n - 1] ?? 0;
                  return (
                    <li key={n} className="flex items-center gap-2 text-[12px] tabular-nums text-[#475569]">
                      <span className="w-6">{n} ★</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden><span className="block h-full origin-left rounded-full bg-[#06B6D4]" style={{ transform: `scaleX(${c / max})` }} /></span>
                      <span className="w-5 text-right" aria-label={`${c} review${c === 1 ? "" : "s"} with ${n} stars`}>{c}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
