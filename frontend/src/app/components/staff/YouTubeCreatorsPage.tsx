import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CreditCard, RefreshCw, Search, X } from "lucide-react";
import { z } from "zod";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Avatar } from "./AccountDrawer";
import { Empty, errText, fmtNum, fmtWhen } from "./kit";
import { LiveScansPage } from "./LiveScansPage";

const STATES = ["fresh", "due", "approaching", "failing", "cleared"] as const;
type State = (typeof STATES)[number];
const channelSchema = z.object({
  creatorId: z.string(), name: z.string(), handle: z.string(), avatarUrl: z.string().nullable(), subscribers: z.number().nullable(), inSearch: z.boolean(),
  lastReadAt: z.string().nullable(), day: z.number(), clearsAt: z.string(), state: z.enum(STATES),
  lastRefresh: z.object({ at: z.string(), status: z.string(), by: z.string(), account: z.string().nullable(), reason: z.string().nullable(), staff: z.boolean() }).nullable(),
});
type Channel = z.infer<typeof channelSchema>;
const channelsSchema = z.object({
  channels: z.array(channelSchema),
  total: z.number(), counts: z.record(z.enum(STATES), z.number()),
  refreshedToday: z.object({ customers: z.number(), automatic: z.number(), staff: z.number() }),
  canRefresh: z.boolean(),
  quotaUnitsToday: z.number(),
});
const historySchema = z.object({ events: z.array(z.object({ at: z.string(), kind: z.enum(["refresh", "staff_refresh", "lifecycle"]), status: z.string(), by: z.string(), account: z.string().nullable(), reason: z.string().nullable(), credits: z.number().nullable() })) });

/** YouTube Data API daily quota (Google's default for a project). */
const QUOTA = 10_000;
const CARD: Record<State, { label: string; sub: string }> = {
  fresh: { label: "Fresh", sub: "Day 0–19" },
  due: { label: "Due for refresh", sub: "Day 20–26" },
  approaching: { label: "Approaching the limit", sub: "Day 27–29" },
  failing: { label: "Failing", sub: "Last refresh failed" },
  cleared: { label: "Cleared", sub: "Data cleared at day 30" },
};
const PILL: Record<State, string> = { fresh: "Fresh", due: "Due", approaching: "Approaching", failing: "Failing", cleared: "Cleared" };
const TONE: Record<State, string> = {
  fresh: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  due: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  approaching: "bg-amber-50 text-amber-900 ring-amber-200",
  failing: "bg-rose-50 text-rose-800 ring-rose-200",
  cleared: "bg-slate-100 text-slate-700 ring-slate-200",
};
const BAR: Record<State, string> = { fresh: "bg-emerald-500", due: "bg-cyan-500", approaching: "bg-amber-500", failing: "bg-rose-500", cleared: "bg-slate-400" };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Karachi" });
const subs = (n: number | null) => (n === null ? "—" : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
/** Who did the last refresh: Staff, Customer or Automatic. */
const whoKind = (r: NonNullable<Channel["lastRefresh"]>) => (r.staff ? "Staff" : r.account ? "Customer" : "Automatic");

function nextAction(c: Channel): { text: string; tone: string } {
  if (c.state === "cleared") return { text: c.lastRefresh?.reason ?? "Refresh to restore its data", tone: "text-slate-600" };
  if (c.state === "failing") return { text: c.lastRefresh?.reason ?? "Retry the refresh", tone: "text-rose-700" };
  if (c.state === "approaching") {
    const left = Math.max(0, 30 - c.day);
    return { text: `Clears in ${left} day${left === 1 ? "" : "s"}`, tone: "text-amber-800 font-semibold" };
  }
  if (c.state === "due") return { text: "In the next daily automatic refresh", tone: "text-cyan-800" };
  return { text: "Up to date", tone: "text-slate-500" };
}

/**
 * YouTube Creators (owner's design, 6 Dec; replaces Live Scans): every YouTube channel on YouTube's 30-day data clock.
 * Refresh is due at day 20, a warning from day 27, the data is cleared at day 30. Admins can refresh a channel now
 * (YouTube API only). Live Scans (customer runs, uploads, refreshes) stays as the All Scans tab.
 */
export function YouTubeCreatorsPage({ canAct }: { canAct: boolean }) {
  const [tab, setTab] = useState<"youtube" | "scans">("youtube");
  // Read from the channel list (refreshed every 30 s), so the strip costs no extra request.
  const [used, setUsed] = useState<number | null>(null);
  const pct = used === null ? 0 : Math.min(100, (used / QUOTA) * 100);
  return (
    <div>
      <div className="mb-5 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[28px] font-bold leading-9 tracking-tight text-slate-900">YouTube Creators</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />Synced every 30 s
            </span>
          </div>
          <p className="mt-0.5 text-[13.5px] text-slate-600">Every YouTube channel and its 30-day data clock.</p>
        </div>
        {used !== null && (
          <div className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 lg:w-[320px]">
            <div className="flex items-baseline justify-between">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">YouTube API quota today</span>
              <span className="text-[13px] font-bold tabular-nums text-slate-900">{pct.toFixed(1)}%</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-500" : "bg-cyan-500"}`} style={{ width: `${pct}%` }} /></div>
            <p className="mt-1 text-[11px] text-slate-500"><span className="tabular-nums">{fmtNum(Math.round(used))} / {fmtNum(QUOTA)}</span> units used · Resets at midnight Pacific</p>
          </div>
        )}
      </div>
      <div role="tablist" className="mb-5 flex gap-6 border-b border-slate-200">
        {([["youtube", "All Channels"], ["scans", "All Scans"]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`-mb-px border-b-2 pb-2.5 text-[13px] font-semibold ${tab === id ? "border-[#06B6D4] text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{label}</button>
        ))}
      </div>
      {tab === "youtube" ? <Channels canAct={canAct} onQuota={setUsed} /> : <LiveScansPage canAct={canAct} />}
    </div>
  );
}

function useRefresh(id: string, name: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: () => adminRequest(`/admin/v1/youtube/channels/${id}/refresh`, z.object({ refreshed: z.boolean(), reason: z.string().nullable() }), { method: "POST", body: {} }),
    onSuccess: (r) => {
      if (r.refreshed) toast.success(`${name} was refreshed`, "Its 30-day clock starts again today.");
      else toast.error(`${name} was not refreshed`, r.reason ?? undefined);
      void qc.invalidateQueries({ queryKey: ["admin", "youtube"] });
    },
    onError: (e) => toast.error("Couldn't refresh the channel", errText(e)),
  });
}

function RefreshButton({ c, enabled, primary }: { c: Channel; enabled: boolean; primary?: boolean }) {
  const m = useRefresh(c.creatorId, c.name);
  return (
    <button
      type="button"
      disabled={!enabled || m.isPending}
      title={enabled ? "Read this channel again now through the YouTube API" : "YouTube refreshes are switched off on this server"}
      onClick={() => m.mutate()}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${primary ? "bg-[#131b2e] text-white hover:bg-slate-800" : "ring-1 ring-slate-200 text-slate-800 hover:bg-slate-50"}`}
    >
      <RefreshCw aria-hidden className={`h-3.5 w-3.5 ${m.isPending ? "animate-spin" : ""}`} />{m.isPending ? "Refreshing…" : "Refresh now"}
    </button>
  );
}

function Channels({ canAct, onQuota }: { canAct: boolean; onQuota: (units: number) => void }) {
  const [state, setState] = useState<State | null>(null);
  const [inSearch, setInSearch] = useState<"" | "yes" | "no">("");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"limit" | "subscribers" | "recent">("limit");
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { const t = window.setTimeout(() => { setQ(text.trim()); setOffset(0); }, 300); return () => window.clearTimeout(t); }, [text]);
  const list = useQuery({
    queryKey: ["admin", "youtube", state, inSearch, q, sort, offset],
    queryFn: () => adminRequest(`/admin/v1/youtube/channels?${new URLSearchParams({ ...(state ? { state } : {}), ...(inSearch ? { inSearch } : {}), q, sort, offset: String(offset) })}`, channelsSchema),
    placeholderData: keepPreviousData,
    // Audit 7 Dec (#16): every channel is read per request, so the page re-reads every 2 minutes, not every 30 s, and a
    // return to it within a minute uses what it has.
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const d = list.data;
  useEffect(() => { if (d) onQuota(d.quotaUnitsToday); }, [d, onQuota]);
  const canRefresh = canAct && !!d?.canRefresh;
  const openRow = d?.channels.find((c) => c.creatorId === open) ?? null;
  const pick = (s: State | null) => { setState(s); setOffset(0); };
  return (
    <div className="space-y-4">
      {d && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {STATES.map((s) => (
            <button key={s} type="button" aria-pressed={state === s} onClick={() => pick(state === s ? null : s)}
              className={`rounded-2xl border bg-white p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm ${state === s ? "border-[#06B6D4] ring-2 ring-[#06B6D4]/20" : "border-slate-200"}`}>
              <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500"><span className={`h-2 w-2 rounded-full ${BAR[s]}`} />{CARD[s].label}</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">{fmtNum(d.counts[s] ?? 0)}</div>
              <div className="text-[11px] text-slate-500">{CARD[s].sub}</div>
            </button>
          ))}
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Refreshed today</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">{fmtNum(d.refreshedToday.customers + d.refreshedToday.automatic + d.refreshedToday.staff)}</div>
            <div className="text-[11px] text-slate-500">{d.refreshedToday.automatic} Auto · {d.refreshedToday.staff} Staff · {d.refreshedToday.customers} Customer</div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by channel name or @handle…" aria-label="Search channels" className="w-full rounded-lg bg-slate-100 py-2 pl-9 pr-3 text-[12.5px]" />
        </div>
        <div role="group" aria-label="Customer search" className="flex rounded-lg bg-slate-100 p-0.5">
          {([["", "All"], ["yes", "In customer search"], ["no", "Not in search"]] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={inSearch === v} onClick={() => { setInSearch(v); setOffset(0); }} className={`rounded-md px-2.5 py-1.5 text-[12px] font-semibold ${inSearch === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>{label}</button>
          ))}
        </div>
        <div role="group" aria-label="State" className="flex flex-wrap gap-1">
          {([null, ...STATES] as const).map((s) => (
            <button key={s ?? "all"} type="button" aria-pressed={state === s} onClick={() => pick(s)} className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold ring-1 ${state === s ? "bg-[#131b2e] text-white ring-[#131b2e]" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}>{s ? PILL[s] : "All"}</button>
          ))}
        </div>
        <select aria-label="Sort" value={sort} onChange={(e) => { setSort(e.target.value as typeof sort); setOffset(0); }} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[12.5px]">
          <option value="limit">Closest to the limit first</option>
          <option value="subscribers">Most subscribers</option>
          <option value="recent">Recently refreshed</option>
        </select>
      </div>

      {list.isPending ? <LoadingBlock lines={6} /> : list.isError ? <ErrorState body={errText(list.error)} onRetry={() => void list.refetch()} /> : !d || d.channels.length === 0 ? <Empty title="No YouTube channels match" /> : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[980px] text-left text-[12.5px]">
            <thead><tr className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><th className="px-4 py-2.5">Channel</th><th className="px-4 py-2.5">30-day data clock</th><th className="px-4 py-2.5">State</th><th className="px-4 py-2.5">Last refresh</th><th className="px-4 py-2.5">Next action</th><th className="px-4 py-2.5 text-right">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {d.channels.map((c) => {
                const next = nextAction(c);
                return (
                  <tr key={c.creatorId} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3"><span className="flex items-center gap-3"><Avatar src={c.avatarUrl} name={c.name} size="h-9 w-9 text-[11px]" /><span className="min-w-0"><span className="block truncate font-semibold text-slate-900">{c.name}</span><span className="block truncate text-[11px] text-slate-500">@{c.handle} · {subs(c.subscribers)} subs{c.inSearch ? "" : " · not in search"}</span></span></span></td>
                    <td className="w-[210px] px-4 py-3">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${BAR[c.state]}`} style={{ width: `${Math.min(100, (c.day / 30) * 100)}%` }} /></div>
                      <div className="mt-1 text-[11px] text-slate-600">Day {Math.min(c.day, 30)} of 30 · {c.state === "cleared" ? `cleared on ${shortDay(c.clearsAt)}` : `clears on ${shortDay(c.clearsAt)}`}</div>
                    </td>
                    <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${TONE[c.state]}`}>{PILL[c.state]}</span></td>
                    <td className="px-4 py-3 text-[11.5px] text-slate-700">{c.lastRefresh ? (
                      <>
                        <div className="flex items-center gap-1.5">{day(c.lastRefresh.at)}<span className={`rounded px-1.5 text-[10px] font-bold ${c.lastRefresh.status === "failed" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{c.lastRefresh.status === "failed" ? "Failed" : "OK"}</span></div>
                        <div className="text-slate-500">{whoKind(c.lastRefresh)}{c.lastRefresh.staff ? ` · ${c.lastRefresh.by}` : c.lastRefresh.account ? ` · ${c.lastRefresh.account} (${c.lastRefresh.by})` : ""}</div>
                      </>
                    ) : <span className="text-slate-500">Never refreshed</span>}</td>
                    <td className={`max-w-[220px] px-4 py-3 text-[11.5px] ${next.tone}`}>{next.text}</td>
                    <td className="px-4 py-3"><span className="flex justify-end gap-2"><RefreshButton c={c} enabled={canRefresh} /><button type="button" onClick={() => setOpen(c.creatorId)} className="rounded-full px-3 py-1.5 text-[12px] font-semibold text-[#00687a] hover:bg-cyan-50">Open</button></span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-[11.5px] text-slate-600">
            <span>{fmtNum(d.total)} channels</span>
            <span className="flex gap-2">
              <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))} className="btn btn-outline btn-sm">Previous</button>
              <button type="button" disabled={offset + 50 >= d.total} onClick={() => setOffset(offset + 50)} className="btn btn-outline btn-sm">Next</button>
            </span>
          </div>
        </div>
      )}
      {openRow && <ChannelPanel c={openRow} canRefresh={canRefresh} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ChannelPanel({ c, canRefresh, onClose }: { c: Channel; canRefresh: boolean; onClose: () => void }) {
  const h = useQuery({ queryKey: ["admin", "youtube", "history", c.creatorId], queryFn: () => adminRequest(`/admin/v1/youtube/channels/${c.creatorId}/history`, historySchema) });
  const read = c.lastReadAt ? new Date(c.lastReadAt).getTime() : null;
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  // The billing note follows the newest customer refresh (credits are charged to the customer, returned on failure).
  const customer = h.data?.events.find((e) => e.kind === "refresh");
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40" role="presentation" onClick={onClose}>
      <aside role="dialog" aria-label={`${c.name} on YouTube`} onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-[520px] flex-col bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <span className="flex min-w-0 items-center gap-3">
            <Avatar src={c.avatarUrl} name={c.name} size="h-11 w-11 text-[12px]" />
            <span className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-900">{c.name}</h2>
              <span className="block text-[12px] text-slate-500">@{c.handle} · {subs(c.subscribers)} subs</span>
              <a href={`/_omega_/checks?id=${c.creatorId}`} className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold text-[#00687a] hover:underline">Open in Creator Checks<ArrowRight aria-hidden className="h-3 w-3" /></a>
            </span>
          </span>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-[12.5px]">
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Exact clock dates</h3>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${TONE[c.state]}`}>Day {Math.min(c.day, 30)} of 30</span>
            </div>
            <div className="mb-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${BAR[c.state]}`} style={{ width: `${Math.min(100, (c.day / 30) * 100)}%` }} /></div>
            <dl className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Last read</dt><dd className="mt-0.5 font-bold">{c.lastReadAt ? day(c.lastReadAt) : "Never"}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Refresh due</dt><dd className="mt-0.5 font-bold">{read ? day(new Date(read + 20 * 86_400_000).toISOString()) : "—"}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Data clears</dt><dd className="mt-0.5 font-bold">{day(c.clearsAt)}</dd></div>
            </dl>
          </section>
          {customer && (
            <div className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <CreditCard aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div>
                <div className="font-semibold text-slate-900">Customer-triggered refresh</div>
                <div className="text-[11.5px] text-slate-600">{customer.account ? `${customer.account} · ` : ""}{customer.credits ? `${customer.credits} credits charged` : "No credits charged"} · Returned automatically on failure</div>
              </div>
            </div>
          )}
          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Refresh history</h3>
            {h.isPending ? <LoadingBlock lines={3} /> : h.isError ? <ErrorState body={errText(h.error)} onRetry={() => void h.refetch()} /> : h.data.events.length === 0 ? <p className="text-slate-500">No refresh recorded. Automatic and catalogue reads show as the last read date.</p> : (
              <ol className="relative space-y-3 border-l border-slate-200 pl-4">
                {h.data.events.map((e, i) => {
                  const failed = e.status === "failed";
                  const who = e.kind === "staff_refresh" ? "Staff" : e.kind === "refresh" ? "Customer" : "Automatic";
                  return (
                    <li key={`${e.at}-${i}`} className="relative">
                      <span className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${failed ? "bg-rose-500" : e.kind === "lifecycle" ? "bg-slate-400" : "bg-emerald-500"}`} />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] text-slate-500">{fmtWhen(e.at)}</span>
                        {e.kind === "lifecycle" ? <span className="text-[11px] font-semibold text-slate-700">Profile became {e.status.replace(/_/g, " ")}</span> : <span className={`rounded px-1.5 text-[10px] font-bold ${failed ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{failed ? "Failed" : e.status === "completed" ? "OK" : e.status}</span>}
                      </div>
                      <div className="text-[11.5px] text-slate-700"><span className="font-semibold">{who}</span> · {e.account ? `${e.account} (${e.by})` : e.by}{e.credits ? ` · ${e.credits} credits` : ""}</div>
                      {e.reason && <div className={`text-[11.5px] ${failed ? "text-rose-700" : "text-slate-500"}`}>{e.reason}</div>}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <button type="button" onClick={onClose} className="rounded-full px-4 py-1.5 text-[12px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Close</button>
          <RefreshButton c={c} enabled={canRefresh} primary />
        </div>
      </aside>
    </div>
  );
}
