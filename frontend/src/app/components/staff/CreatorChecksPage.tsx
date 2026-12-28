import { Avatar } from "./AccountDrawer";
import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BadgeCheck, ChevronLeft, ChevronRight, Flag, Search, ShieldCheck } from "lucide-react";
import { adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { PlatformIcon } from "../dashboard/PlatformIcon";
import { CreatorInspector } from "./CreatorInspector";
import { Empty, errText, fmtNum } from "./kit";
import { FILTER_HELP, FILTER_LABEL, FILTERS, NICHES, REVIEW_FILTERS, TABS, problemLabel, REPORT_REASON, TRASH_DAYS, fmtFollowers, staffCreatorListSchema, trashDaysLeft, type Filter, type StaffCreator } from "./creatorTypes";
import { navigate, routeQuery } from "../../lib/route";

const PAGE = 50;
const GAP_LABEL: Record<string, string> = { gap_niche: "Niche not identified", gap_city: "City not known", gap_contact: "Not reachable (no email or phone)", gap_assessment: "Not assessed yet", search_missing_email: "Missing email", search_missing_niche: "No niche", search_missing_location: "Missing location", search_missing_metrics: "Missing followers", search_unverified_creator: "Not a creator / Unverified" };

/** The line under a creator's name: what needs attention first. */
function note(c: StaffCreator): string {
  if (c.reports > 0) return `Reported: ${c.reportReasons.map((r) => REPORT_REASON[r] ?? r).join(", ") || "no reason given"}`;
  if (c.status === "trashed") return `${c.trashBanned ? "Banned" : "In Trash"}: erased in ${trashDaysLeft(c.trashedAt) ?? TRASH_DAYS} days`;
  if (c.status === "hidden") return `Hidden: ${c.hiddenReason ?? "by staff"}`;
  if (c.isMinor) return `Possible minor${c.minorReason ? `: ${c.minorReason}` : ""}`;
  if (c.organisationCategory) return `Looks like an organisation: ${c.organisationCategory}`;
  if (!c.eligible && c.hiddenBecause.length) return `Doesn't qualify: ${c.hiddenBecause.map(problemLabel).join(", ")}`;
  const p = c.profiles[0];
  if (p && (p.countryStatus === "unknown" || p.countryStatus === "conflicting")) return `Country ${p.countryStatus}`;
  return [c.nicheMain, c.city].filter(Boolean).join(" · ") || (c.eligible ? "In customer search" : "Not in customer search");
}

/**
 * Creator Checks (owner design, 22 Nov): every creator MUSHIN holds, reported ones first and highlighted, with a queue
 * filter per kind of check and a search; the selected creator opens in the editor on the right.
 */
/** "/_omega_/checks?q=handle&filter=all" opens one creator (a Reported profiles link, owner 25 Nov). */
function fromHash(): { q: string; filter: Filter | null; id: string | null } {
  const p = routeQuery();
  const f = p.get("filter");
  const id = p.get("id");
  return { q: (p.get("q") ?? "").slice(0, 100), filter: (FILTERS as readonly string[]).includes(f ?? "") ? (f as Filter) : null, id: id && /^[0-9a-f-]{36}$/i.test(id) ? id : null };
}

export function CreatorChecksPage({ canEdit, canManageRates = false }: { canEdit: boolean; canManageRates?: boolean }) {
  const [start] = useState(fromHash);
  const [filter, setFilter] = useState<Filter>(start.filter ?? "in_search");
  // One problem at a time inside "Doesn't qualify" (owner, 25 Nov), so each kind is verified together.
  const [problem, setProblem] = useState<string | null>(null);
  const [text, setText] = useState(start.q);
  const [q, setQ] = useState(start.q);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  // One creator opened from Reported Profiles (by id, so it is found on whatever page it is, owner 29 Nov).
  const [only, setOnly] = useState<string | null>(start.id);
  // Owner, 1 Dec: narrow any list to one platform.
  const [platform, setPlatform] = useState<"" | "instagram" | "tiktok" | "youtube" | "facebook">("");
  const [niche, setNiche] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => { setQ(text.trim()); setOffset(0); }, 350);
    return () => window.clearTimeout(t);
  }, [text]);
  const list = useQuery({
    queryKey: ["admin", "creators", filter, problem, q, offset, only, platform, niche],
    queryFn: () => adminRequest(`/admin/v1/catalogue/all?filter=${filter}${problem ? `&problem=${problem}` : ""}&q=${encodeURIComponent(q)}&offset=${offset}${only ? `&id=${only}` : ""}${platform ? `&platform=${platform}` : ""}${niche ? `&niche=${encodeURIComponent(niche)}` : ""}`, staffCreatorListSchema),
    placeholderData: keepPreviousData,
  });
  const items = list.data?.items ?? [];
  const current = items.find((c) => c.id === selected) ?? items[0] ?? null;
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE));
  const page = Math.floor(offset / PAGE) + 1;
  const counts = list.data?.counts;
  // "Only location unproven" first: the owner reviews these one by one (25 Nov); then the rest, most common first.
  const gaps = Object.entries(list.data?.problems ?? {}).filter(([r, n]) => (filter === "search_incomplete" ? r.startsWith("search_") : r.startsWith("gap_")) && n > 0 && !(filter === "unreachable" && r === "gap_contact"));
  const problems = Object.entries(list.data?.problems ?? {}).filter(([r, n]) => n > 0 && !r.startsWith("gap_") && !r.startsWith("search_")).sort((a, b) => Number(b[0] === "location_only") - Number(a[0] === "location_only") || b[1] - a[1]);
  const pickProblem = (r: string | null) => { setProblem(r); setOffset(0); setSelected(null); };

  return (
    <div>
      <div className="mb-6 flex flex-col justify-between gap-4 xl:flex-row xl:items-center">
        <div>
          <div className="mb-1.5 flex items-center gap-2"><span className="text-[11px] font-extrabold uppercase tracking-wider text-[#00687a]">Moderation &amp; provenance</span></div>
          <h1 className="text-[28px] font-bold leading-9 tracking-tight text-slate-900">Creator Checks</h1>
          <p className="mt-0.5 text-[13.5px] text-slate-600">Every creator MUSHIN holds: check locations, account types and reports, and edit any detail.</p>
        </div>
        {counts && (
          <div className="flex items-center gap-3 self-start rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_8px_rgba(0,0,0,0.02)] xl:self-auto">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#acedff]/70 text-[#00687a]"><ShieldCheck className="h-5 w-5" /></div>
            <div>
              <div className="text-[13.5px] font-bold text-slate-900">{fmtNum(counts.country + counts.organisation + counts.minor + counts.assessment)} creators waiting for a check</div>
              <div className="mt-0.5 text-[11.5px] text-slate-600">{fmtNum(counts.reported)} reported by customers · {fmtNum(counts.all)} creators in all</div>
            </div>
            <span className="ml-2 rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-600">{canEdit ? "Admin access" : "Read only"}</span>
          </div>
        )}
      </div>

      {/* Sub-pages (owner, 23 Nov): who qualifies, who cannot be reached, who does not qualify, then the review queues. */}
      {/* Every category in one row, each named after what it holds (owner, 29 Nov: "I only see three, why not the others"). */}
      <nav aria-label="Creator pages" className="mb-4 space-y-2">
        {only && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-cyan-50 px-3 py-2 text-xs text-cyan-900 ring-1 ring-cyan-200">
            <span>Showing the creator you opened from Reported Profiles.</span>
            <button type="button" onClick={() => { setOnly(null); setSelected(null); navigate("checks", { replace: true }); }} className="btn btn-outline btn-sm">Show all creators</button>
          </div>
        )}
        {/* Owner, 30 Nov: reported creators stand out on every tab, one click away. */}
        {!only && filter !== "reported" && (counts?.reported ?? 0) > 0 && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-3.5 py-2.5 text-[12.5px] text-rose-900 ring-1 ring-rose-200">
            <span className="flex items-center gap-2 font-semibold"><Flag className="h-4 w-4" />{fmtNum(counts?.reported ?? 0)} creator{counts?.reported === 1 ? " was" : "s were"} reported by customers. Reported creators are marked in red in every list.</span>
            <button type="button" onClick={() => { setFilter("reported"); setProblem(null); setOffset(0); setSelected(null); }} className="btn btn-sm bg-rose-600 text-white hover:bg-rose-700">Show reported creators</button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {TABS.map((tab) => {
            const inReview = filter === "needs_review" || (REVIEW_FILTERS as readonly string[]).includes(filter);
            const on = !only && (tab === "needs_review" ? inReview : filter === tab);
            const n = counts ? counts[tab] : null;
            const go: Filter = tab;
            const alert = tab === "needs_review" && (counts?.reported ?? 0) > 0;
            return (
              <button key={tab} type="button" aria-pressed={on} onClick={() => { setOnly(null); setFilter(go); setProblem(null); setOffset(0); setSelected(null); }}
                className={`rounded-xl px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${on ? "bg-[#131b2e] text-white" : alert ? "bg-rose-50 text-rose-800 ring-1 ring-rose-200 hover:bg-rose-100" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
                {FILTER_LABEL[tab]}{n !== null ? ` (${fmtNum(n)})` : ""}
              </button>
            );
          })}
        </div>
        {!only && (filter === "needs_review" || (REVIEW_FILTERS as readonly string[]).includes(filter)) && (
          <div role="group" aria-label="Needs review" className="flex flex-wrap items-center gap-1.5">
            <button type="button" aria-pressed={filter === "needs_review"} onClick={() => { setFilter("needs_review"); setOffset(0); setSelected(null); }}
              className={`rounded-lg px-2.5 py-1 text-[11.5px] font-semibold ${filter === "needs_review" ? "bg-[#00687a] text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
              All needs review{counts ? ` (${fmtNum(counts.needs_review)})` : ""}
            </button>
            {REVIEW_FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setProblem(null); setOffset(0); setSelected(null); }}
                className={`rounded-lg px-2.5 py-1 text-[11.5px] font-semibold ${filter === f ? "bg-[#00687a] text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
                {FILTER_LABEL[f]}{counts ? ` (${fmtNum(counts[f])})` : ""}
              </button>
            ))}
          </div>
        )}
        {!only && (
          <div role="group" aria-label="Platform" className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11.5px] font-semibold text-slate-500">Platform</span>
            {([["", "All platforms"], ["instagram", "Instagram"], ["tiktok", "TikTok"], ["youtube", "YouTube"], ["facebook", "Facebook"]] as const).map(([id, label]) => (
              <button key={id || "all"} type="button" aria-pressed={platform === id} onClick={() => { setPlatform(id); setOffset(0); setSelected(null); }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${platform === id ? "bg-[#00687a] text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
                {id && <PlatformIcon platform={id} className="h-3.5 w-3.5" />}{label}
              </button>
            ))}
          </div>
        )}
        {filter === "search_incomplete" && (
          <label className="flex items-center gap-2 rounded-xl bg-emerald-50/70 p-2 text-xs text-emerald-950 ring-1 ring-emerald-200/70">
            Niche
            <select value={niche} onChange={(e) => { setNiche(e.target.value); setOffset(0); setSelected(null); }} className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs text-slate-800">
              <option value="">All niches</option>{NICHES.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <span className="text-emerald-900">Incomplete profiles stay in the catalogue and enrichment queues.</span>
          </label>
        )}
        {filter === "unqualified" && problems.length > 0 && (
          <div role="group" aria-label="Problems" className="flex flex-wrap items-center gap-1.5 rounded-xl bg-amber-50/70 p-2 ring-1 ring-amber-200/70">
            <span className="mr-1 px-1 text-[10px] font-bold uppercase tracking-wider text-amber-800">Problem</span>
            <button type="button" aria-pressed={problem === null} onClick={() => pickProblem(null)}
              className={`rounded-full px-2.5 py-1 text-[11px] transition-colors ${problem === null ? "bg-amber-600 font-bold text-white" : "bg-white text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"}`}>
              Every problem{counts ? ` (${fmtNum(counts.unqualified)})` : ""}
            </button>
            {problems.map(([r, n]) => (
              <button key={r} type="button" aria-pressed={problem === r} onClick={() => pickProblem(r)}
                className={`rounded-full px-2.5 py-1 text-[11px] transition-colors ${problem === r ? "bg-amber-600 font-bold text-white" : "bg-white text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"}`}>
                {problemLabel(r)} ({fmtNum(n)})
              </button>
            ))}
          </div>
        )}
        {(filter === "qualified" || filter === "unreachable" || filter === "in_search" || filter === "search_incomplete") && gaps.length > 0 && (
          <div role="group" aria-label="Missing information" className="flex flex-wrap items-center gap-1.5 rounded-xl bg-cyan-50/70 p-2 ring-1 ring-cyan-200/70">
            <span className="mr-1 px-1 text-[10px] font-bold uppercase tracking-wider text-cyan-800">{filter === "search_incomplete" ? "Search gate needs" : "Still qualifies, but missing"}</span>
            <button type="button" aria-pressed={problem === null} onClick={() => pickProblem(null)}
              className={`rounded-full px-2.5 py-1 text-[11px] transition-colors ${problem === null ? "bg-cyan-700 font-bold text-white" : "bg-white text-cyan-900 ring-1 ring-cyan-200 hover:bg-cyan-100"}`}>
              Everyone
            </button>
            {gaps.map(([r, n]) => (
              <button key={r} type="button" aria-pressed={problem === r} onClick={() => pickProblem(r)}
                className={`rounded-full px-2.5 py-1 text-[11px] transition-colors ${problem === r ? "bg-cyan-700 font-bold text-white" : "bg-white text-cyan-900 ring-1 ring-cyan-200 hover:bg-cyan-100"}`}>
                {GAP_LABEL[r] ?? r} ({fmtNum(n)})
              </button>
            ))}
          </div>
        )}
        <p className="text-xs text-slate-500">{problem && (problem.startsWith("gap_") || problem.startsWith("search_")) ? `${problem.startsWith("search_") ? "Hidden from customer search. Missing: " : "Still qualifies, but missing: "}${(GAP_LABEL[problem] ?? problem).toLowerCase()}. Add or verify it in the editor.` : problem ? `Only creators whose problem is: ${problemLabel(problem).toLowerCase()}. Fix the detail in the editor, or move them to Trash.` : FILTER_HELP[filter]}</p>
      </nav>
      <div className="flex flex-col items-start gap-5 lg:flex-row">
        <section aria-label="Creators" className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_8px_rgba(0,0,0,0.03)] lg:sticky lg:top-4 lg:w-[40%]">
          <div className="space-y-3 border-b border-slate-100 p-4">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-500" />
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder="Search by name or @handle…" aria-label="Search creators" className="w-full rounded-lg bg-slate-100 py-2 pl-9 pr-3 text-[12.5px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-black/15" />
            </div>
          </div>
          {list.isPending ? <div className="p-4"><LoadingBlock lines={6} /></div> : list.isError ? <div className="p-4"><ErrorState body={errText(list.error)} onRetry={() => void list.refetch()} /></div> : items.length === 0 ? <div className="p-4"><Empty title="No creator matches" /></div> : (
            <ul className={`max-h-[70vh] divide-y divide-slate-100 overflow-y-auto ${list.isFetching ? "opacity-60" : ""}`}>
              {items.map((c) => {
                const on = current?.id === c.id;
                const p = c.profiles[0];
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => setSelected(c.id)} aria-current={on ? "true" : undefined} className={`group flex w-full items-start justify-between gap-2 border-l-[3.5px] p-4 text-left transition-all duration-200 hover:translate-x-0.5 ${on ? "border-l-[#4cd7f6] bg-[#f0fbfe]" : c.reports > 0 ? "border-l-rose-400 bg-rose-50/40 hover:bg-rose-50" : "border-l-transparent hover:bg-slate-50"}`}>
                      <span className="flex min-w-0 items-start gap-3">
                        <Avatar src={c.avatarUrl} name={c.displayName} size="h-10 w-10 text-[12px]" className="ring-2 ring-white transition-transform duration-200 group-hover:scale-110 group-hover:ring-cyan-200" />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5"><span className="truncate text-[13.5px] font-bold text-slate-900">{c.displayName}</span>{p?.verified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-500" aria-label="Verified" />}{c.claimed && <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-bold text-emerald-800 ring-1 ring-emerald-200">Claimed</span>}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-slate-600">{p ? `@${p.handle} · ${fmtFollowers(p.followers)} followers` : "No profile"}</span>
                          <span className="mt-1.5 line-clamp-2 block text-[11.5px] leading-snug text-slate-600">{note(c)}</span>
                        </span>
                      </span>
                      {c.reports > 0 ? <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800"><Flag className="h-3 w-3" />{c.reports}</span> : c.status === "hidden" ? <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">Hidden</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex items-center justify-between border-t border-slate-100 bg-[#f7f9fb] px-4 py-3 text-[11px] text-slate-600">
            <span>{list.data && list.data.total > 0 ? `Showing ${fmtNum(offset + 1)}–${fmtNum(Math.min(offset + PAGE, list.data.total))} of ${fmtNum(list.data.total)} · Page ${page} of ${pages}` : "No creators"}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={offset === 0} onClick={() => { setOffset(Math.max(0, offset - PAGE)); setSelected(null); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" />Previous</button>
              <button type="button" disabled={page >= pages} onClick={() => { setOffset(offset + PAGE); setSelected(null); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-40">Next<ChevronRight className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        </section>
        {current ? <CreatorInspector key={current.id} c={current} canEdit={canEdit} canManageRates={canManageRates} /> : <div className="flex-1"><Empty title="Pick a creator" body="Their details open here." /></div>}
      </div>
    </div>
  );
}
