import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Layers, Search, Star, Users } from "lucide-react";
import { catalogueStatsSchema, creatorStatsSchema, supportPerformanceSchema } from "@mushin/contracts";
import type { AdminRole } from "../../admin/AdminAuthContext";
import { adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { PlatformIcon, type Platform } from "../dashboard/PlatformIcon";
import { Kpi, PageHeader, Pills, errText, fmtNum, initials } from "./kit";
import { fmtFollowers } from "./creatorTypes";
import { navigate } from "../../lib/route";

type Window = "7" | "30" | "90";
const PLATFORMS: Platform[] = ["instagram", "youtube", "tiktok"];
const NAME: Record<string, string> = { instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", any: "Any platform" };
const BAR: Record<string, string> = { instagram: "bg-pink-500", youtube: "bg-rose-600", tiktok: "bg-slate-800" };
const open = (id: string) => () => navigate(`checks?id=${id}`);

function NicheBars({ rows, bar }: { rows: { label: string; count: number }[]; bar: string }) {
  const total = rows.reduce((a, r) => a + r.count, 0);
  const max = Math.max(1, ...rows.map((r) => r.count));
  if (rows.length === 0) return <p className="text-[12.5px] text-slate-500">No searches with a niche in this window.</p>;
  return (
    <ol className="space-y-3.5">
      {rows.slice(0, 7).map((n, i) => (
        <li key={n.label}>
          <div className="mb-1.5 flex items-center justify-between text-[12.5px] tabular-nums">
            <span className="flex items-center gap-2"><span className="w-4 text-[11px] font-extrabold text-slate-500">{i + 1}</span><span className="font-bold text-[#0f172a]">{n.label}</span></span>
            <span className="font-extrabold text-slate-800">{fmtNum(n.count)} searches · <span className="text-[#00687a]">{Math.round((n.count / total) * 100)}%</span></span>
          </div>
          <div className="pl-6"><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.max(6, (n.count / max) * 100)}%` }} /></div></div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Stats & Usage (owner design, 29 Nov): the searchable catalogue, the creators customers open and save most (overall and
 * per platform), the niches searched overall and per platform, and how support is doing. Every figure is a count from
 * MUSHIN's own records; no search text is stored.
 */
/** A creator's photo, or their initials when there is none or it fails to load (owner, 30 Nov: complete cards). */
function CreatorPhoto({ src, name, small }: { src: string | null; name: string; small?: boolean }) {
  const [broken, setBroken] = useState(false);
  const box = small ? "h-8 w-8 text-[11px]" : "h-11 w-11 text-[12px]";
  if (!src || broken) return <span className={`flex ${box} shrink-0 items-center justify-center rounded-full bg-[#131b2e] font-extrabold text-[#06B6D4]`}>{initials(name)}</span>;
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={`${box} shrink-0 rounded-full bg-slate-100 object-cover`} />;
}

export function StatsPage({ role }: { role: AdminRole }) {
  const [days, setDays] = useState<Window>("30");
  const [find, setFind] = useState("");
  const [niche, setNiche] = useState("");
  const [tab, setTab] = useState<Platform>("instagram");
  const cat = useQuery({ queryKey: ["admin", "catalogue-stats", days], queryFn: () => adminRequest(`/admin/v1/analytics/catalogue-stats?days=${days}`, catalogueStatsSchema) });
  const st = useQuery({ queryKey: ["admin", "creator-stats", days], queryFn: () => adminRequest(`/admin/v1/analytics/creator-stats?days=${days}&limit=10`, creatorStatsSchema) });
  const c = cat.data;
  const s = st.data;
  const niches = (s?.byNiche ?? []).filter((n) => n.label !== "Any niche");
  const nicheTotal = niches.reduce((a, n) => a + n.count, 0);
  const perf = useQuery({ queryKey: ["admin", "usage", "perf", days], queryFn: () => adminRequest(`/admin/v1/support/performance?days=${days}`, supportPerformanceSchema), enabled: role === "super_admin" });
  const top = c?.topCreators.filter((x) => (!niche || x.niche === niche) && (!find.trim() || `${x.name} ${x.handle}`.toLowerCase().includes(find.trim().toLowerCase()))) ?? [];
  const onTab = (c?.nichesByPlatform ?? []).filter((n) => n.platform === tab).map((n) => ({ label: n.niche, count: n.count }));
  const catTotal = Math.max(1, c?.catalogue.total ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Creators" title="Stats & Usage" sub="Top creators, each platform and the niches customers search for." actions={<Pills<Window> value={days} onChange={setDays} label="Time window" options={[{ id: "7", label: "7 days" }, { id: "30", label: "30 days" }, { id: "90", label: "90 days" }]} />} />
      {cat.isPending || st.isPending ? <LoadingBlock lines={6} /> : cat.isError ? <ErrorState body={errText(cat.error)} onRetry={() => void cat.refetch()} /> : st.isError ? <ErrorState body={errText(st.error)} onRetry={() => void st.refetch()} /> : c && s && (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Creators in search" value={fmtNum(c.catalogue.total)} icon={<Users className="h-4 w-4" />} tone="cyan" hint={`${fmtNum(c.catalogue.added)} added in the last ${days} days`} />
            <Kpi label="Platforms" value={fmtNum(c.catalogue.platforms.length)} icon={<Layers className="h-4 w-4" />} tone="indigo" hint={<span className="flex flex-wrap gap-1.5">{c.catalogue.platforms.map((p) => <span key={p.platform} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700"><PlatformIcon platform={p.platform as Platform} className="h-3 w-3" />{NAME[p.platform] ?? p.platform}</span>)}</span>} />
            <Kpi label="Most searched niche" value={niches[0]?.label ?? "—"} icon={<Star className="h-4 w-4" />} tone="emerald" hint={niches[0] ? `${Math.round((niches[0].count / nicheTotal) * 100)}% of searches with a niche` : "No niche searched yet"} />
            <Kpi label="Customer searches" value={fmtNum(s.totals.searches)} icon={<Search className="h-4 w-4" />} tone="amber" hint={`${fmtNum(s.totals.opened)} profiles opened · ${fmtNum(s.totals.listed + s.totals.campaigned)} saves`} />
          </section>

          <section aria-label="Overall top creators" className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
            <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 lg:flex-row lg:items-center">
              <div>
                <h2 className="text-[16.5px] font-extrabold text-[#0f172a]">Overall top creators</h2>
                <p className="mt-0.5 text-[12.5px] text-slate-500">Creators customers opened or saved most come first; the rest follow by followers. Open one in Creator Checks.</p>
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Filter creators" placeholder="Filter creator or handle…" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12.5px] focus:border-[#06B6D4] focus:outline-none sm:w-52" />
                <select value={niche} onChange={(e) => setNiche(e.target.value)} aria-label="Filter by niche" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12.5px] font-bold text-slate-800 focus:outline-none">
                  <option value="">All niches</option>
                  {[...new Set(c.topCreators.map((x) => x.niche).filter((x): x is string => !!x))].sort().map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </div>
            {top.length === 0 ? <p className="p-8 text-center text-[12.5px] text-slate-500">No creator matches the filter.</p> : (
              <ul className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
                {top.map((x, i) => (
                  <li key={x.creatorId}>
                    {/* Owner, 1 Dec: the same card customers see in search (photo first, platform over it, two headline figures). */}
                    <button type="button" onClick={open(x.creatorId)} className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left shadow-sm transition-all duration-300 ease-out hover:-translate-y-1.5 hover:border-[#06B6D4]/60 hover:shadow-[0_18px_40px_-12px_rgba(6,182,212,0.35)]">
                      <span className="relative block aspect-[4/4.4] w-full overflow-hidden bg-slate-100">
                        <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-slate-100 to-cyan-50"><CreatorPhoto src={null} name={x.name} /></span>
                        {x.avatarUrl && <img src={x.avatarUrl} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} className="relative h-full w-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-105" />}
                        <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/20" />
                        <span className="absolute left-3 top-3 rounded-full bg-slate-900/80 px-2.5 py-1 text-xs font-semibold text-white">#{i + 1}</span>
                        <span className="absolute bottom-3 right-3 flex items-center gap-1 rounded-full bg-white/90 px-2 py-1">{x.platforms.map((p) => <PlatformIcon key={p} platform={p as Platform} className="h-3.5 w-3.5" />)}</span>
                      </span>
                      <span className="flex flex-1 flex-col justify-between p-5">
                        <span>
                          <span className="block truncate text-base font-bold tracking-tight text-slate-900 group-hover:text-teal-700">{x.name}</span>
                          <span className="mb-2 block text-xs font-medium text-slate-500">@{x.handle}</span>
                          <span className="block truncate text-xs font-medium text-slate-600">{[x.city, x.niche].filter(Boolean).join(" • ") || "Place and niche not known yet"}</span>
                        </span>
                        <span className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 tabular-nums">
                          <span><span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">Followers</span><span className="text-lg font-bold leading-none text-slate-900">{fmtFollowers(x.followers)}</span></span>
                          <span className="border-l border-slate-200/60 pl-3"><span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">Engagement</span><span className="text-lg font-bold leading-none text-emerald-700">{x.engagementRate === null ? "—" : `${x.engagementRate.toFixed(1)}%`}</span></span>
                        </span>
                        <span className="mt-2.5 block text-[11.5px] font-medium text-slate-500">Opened <span className="font-bold text-[#00687a]">{fmtNum(x.views)}</span> · saved <span className="font-bold text-[#00687a]">{fmtNum(x.saves)}</span></span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3">
            <div><h2 className="text-[16.5px] font-extrabold text-[#0f172a]">Creators by platform</h2><p className="mt-0.5 text-[12.5px] text-slate-500">Creators customers can find on each platform, its most common niche and its most opened creators.</p></div>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {PLATFORMS.map((p) => {
                const meta = c.catalogue.platforms.find((x) => x.platform === p);
                const rows = c.topByPlatform.filter((x) => x.platform === p);
                return (
                  <div key={p} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
                      <span className="flex items-center gap-2"><span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[12px] font-extrabold"><PlatformIcon platform={p} className="h-3.5 w-3.5" />{NAME[p]}</span><span className="text-[11.5px] font-bold text-slate-500 tabular-nums">{Math.round(((meta?.creators ?? 0) / catTotal) * 100)}% share</span></span>
                      <span className="text-[12px] font-extrabold tabular-nums text-slate-900">{fmtNum(meta?.creators ?? 0)} creators</span>
                    </div>
                    <div className="my-3 flex items-center justify-between rounded-xl border border-slate-200/70 bg-slate-50 px-2.5 py-2 text-[11.5px]"><span className="font-medium text-slate-500">Top niche on {NAME[p]}:</span><span className="font-extrabold text-[#0f172a]">{meta?.topNiche ?? "—"}</span></div>
                    {rows.length === 0 ? <p className="text-[12px] text-slate-500">No creators on {NAME[p]} yet.</p> : (
                      <ol className="space-y-1">
                        {rows.map((x, i) => (
                          <li key={x.creatorId}>
                            <button type="button" onClick={open(x.creatorId)} className="group flex w-full items-center justify-between gap-2.5 rounded-xl p-2.5 text-left hover:bg-slate-50">
                              <span className="flex min-w-0 items-center gap-2.5"><span className="w-4 shrink-0 text-[11px] font-extrabold text-slate-500">{i + 1}</span><CreatorPhoto src={x.avatarUrl} name={x.name} small /><span className="min-w-0"><span className="block truncate text-[12.5px] font-bold text-slate-900 group-hover:text-[#00687a]">{x.name}</span><span className="block truncate text-[11px] text-slate-500">{x.niche ?? "Niche not set"} · {fmtFollowers(x.followers)}{x.engagementRate === null ? "" : ` · ${x.engagementRate.toFixed(1)}% ER`}</span></span></span>
                              <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-extrabold tabular-nums text-slate-800">{fmtNum(x.views)} opens</span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="mb-1 flex items-center justify-between gap-2"><h2 className="text-[16px] font-extrabold text-[#0f172a]">Top niches overall</h2><span className="rounded-full border border-cyan-100 bg-cyan-50 px-2.5 py-0.5 text-[10.5px] font-bold text-[#00687a]">All platforms</span></div>
              <p className="mb-5 text-[12px] text-slate-500">Niches customers picked when searching.</p>
              <NicheBars rows={niches} bar="bg-[#06B6D4]" />
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="mb-1 flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
                <h2 className="text-[16px] font-extrabold text-[#0f172a]">Top niches on each platform</h2>
                <div role="group" aria-label="Platform" className="inline-flex items-center gap-1 self-start rounded-xl border border-slate-200/70 bg-slate-100 p-1">
                  {PLATFORMS.map((p) => <button key={p} type="button" aria-pressed={tab === p} onClick={() => setTab(p)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11.5px] font-bold ${tab === p ? "bg-[#131b2e] text-white" : "text-slate-600 hover:text-slate-900"}`}><PlatformIcon platform={p} className="h-3.5 w-3.5" />{NAME[p]}</button>)}
                </div>
              </div>
              <p className="mb-5 text-[12px] text-slate-500">Niches searched when {NAME[tab]} was the chosen platform.</p>
              <NicheBars rows={onTab} bar={BAR[tab] ?? "bg-slate-800"} />
            </div>
          </section>

          {role === "super_admin" && (
            <section aria-label="Support performance" className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div><h2 className="text-[15.5px] font-extrabold text-[#0f172a]">Support performance</h2><p className="mt-0.5 text-[12px] text-slate-500">Tickets per team member in this window.</p></div>
                {perf.data && <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold tabular-nums text-emerald-700">Open backlog: {perf.data.backlog}</span>}
              </div>
              {perf.isPending ? <LoadingBlock lines={2} /> : perf.isError ? <ErrorState body={errText(perf.error)} /> : perf.data.people.length === 0 ? <p className="text-[12px] text-slate-500">No tickets in this window.</p> : (
                <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full border-collapse text-left text-[12px] tabular-nums">
                    <thead><tr className="border-b border-slate-200/80 bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500"><th className="px-4 py-2.5">Team member</th><th className="px-3 py-2.5 text-right">Active</th><th className="px-3 py-2.5 text-right">Resolved</th><th className="px-3 py-2.5 text-right">First reply</th><th className="px-4 py-2.5 text-right">Time to resolve</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {perf.data.people.map((x) => (
                        <tr key={x.staffId ?? "none"}><td className="px-4 py-2.5 font-bold text-[#0f172a]">{x.name}</td><td className="px-3 py-2.5 text-right">{x.pending}</td><td className="px-3 py-2.5 text-right font-extrabold">{x.resolved}</td><td className="px-3 py-2.5 text-right">{x.firstResponseMinutes === null ? "—" : `${x.firstResponseMinutes.toFixed(1)} min`}</td><td className="px-4 py-2.5 text-right">{x.resolutionMinutes === null ? "—" : `${x.resolutionMinutes.toFixed(1)} min`}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
          <p className="text-[11px] text-slate-500">Search filters are counted from 25 November 2026.</p>
        </>
      )}
    </div>
  );
}
