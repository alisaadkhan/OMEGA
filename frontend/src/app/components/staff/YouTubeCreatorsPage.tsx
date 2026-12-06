import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { RefreshCw, Search, X } from "lucide-react";
import { z } from "zod";
import { adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Avatar } from "./AccountDrawer";
import { Empty, errText, fmtAgo, fmtNum, fmtWhen } from "./kit";
import { LiveScansPage } from "./LiveScansPage";

const STATES = ["fresh", "due", "approaching", "failing", "cleared"] as const;
type State = (typeof STATES)[number];
const channelsSchema = z.object({
  channels: z.array(z.object({
    creatorId: z.string(), name: z.string(), handle: z.string(), avatarUrl: z.string().nullable(), subscribers: z.number().nullable(), inSearch: z.boolean(),
    lastReadAt: z.string().nullable(), day: z.number(), clearsAt: z.string(), state: z.enum(STATES),
    lastRefresh: z.object({ at: z.string(), status: z.string(), by: z.string(), account: z.string().nullable(), reason: z.string().nullable() }).nullable(),
  })),
  total: z.number(), counts: z.record(z.enum(STATES), z.number()), refreshedToday: z.object({ customers: z.number(), automatic: z.number() }), quotaUnitsToday: z.number(),
});
const historySchema = z.object({ events: z.array(z.object({ at: z.string(), kind: z.enum(["refresh", "lifecycle"]), status: z.string(), by: z.string(), account: z.string().nullable(), reason: z.string().nullable(), credits: z.number().nullable() })) });

const LABEL: Record<State, string> = { fresh: "Fresh", due: "Due for refresh", approaching: "Approaching the limit", failing: "Failing", cleared: "Cleared" };
const TONE: Record<State, string> = {
  fresh: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  due: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  approaching: "bg-amber-50 text-amber-900 ring-amber-200",
  failing: "bg-rose-50 text-rose-800 ring-rose-200",
  cleared: "bg-slate-100 text-slate-700 ring-slate-200",
};
const BAR: Record<State, string> = { fresh: "bg-emerald-500", due: "bg-cyan-500", approaching: "bg-amber-500", failing: "bg-rose-500", cleared: "bg-slate-400" };

/**
 * YouTube Creators (owner, 6 Dec; replaces Live Scans): every YouTube channel on YouTube's 30-day data clock. Refresh is
 * due at day 20, a warning from day 27, the data is cleared at day 30. Shows who last refreshed a channel and why a
 * refresh failed. Live Scans (customer runs, uploads, refreshes) stays as the second tab.
 */
export function YouTubeCreatorsPage({ canAct }: { canAct: boolean }) {
  const [tab, setTab] = useState<"youtube" | "scans">("youtube");
  return (
    <div>
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-[28px] font-bold leading-9 tracking-tight text-slate-900">YouTube Creators</h1>
          <p className="mt-0.5 text-[13.5px] text-slate-600">Every YouTube channel and its 30-day data clock.</p>
        </div>
        <div role="tablist" className="flex gap-1.5">
          {([["youtube", "YouTube channels"], ["scans", "All scans"]] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-xl px-3 py-1.5 text-[12.5px] font-semibold ${tab === id ? "bg-[#131b2e] text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>{label}</button>
          ))}
        </div>
      </div>
      {tab === "youtube" ? <Channels /> : <LiveScansPage canAct={canAct} />}
    </div>
  );
}

function Channels() {
  const [state, setState] = useState<State | null>(null);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"limit" | "subscribers" | "recent">("limit");
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { const t = window.setTimeout(() => { setQ(text.trim()); setOffset(0); }, 300); return () => window.clearTimeout(t); }, [text]);
  const list = useQuery({
    queryKey: ["admin", "youtube", state, q, sort, offset],
    queryFn: () => adminRequest(`/admin/v1/youtube/channels?${new URLSearchParams({ ...(state ? { state } : {}), q, sort, offset: String(offset) })}`, channelsSchema),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const d = list.data;
  const openRow = d?.channels.find((c) => c.creatorId === open) ?? null;
  return (
    <div className="space-y-4">
      {d && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {STATES.map((s) => (
            <button key={s} type="button" aria-pressed={state === s} onClick={() => { setState(state === s ? null : s); setOffset(0); }}
              className={`rounded-2xl border bg-white p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm ${state === s ? "border-[#06B6D4] ring-2 ring-[#06B6D4]/20" : "border-slate-200"}`}>
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">{LABEL[s]}</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">{fmtNum(d.counts[s] ?? 0)}</div>
            </button>
          ))}
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Refreshed today</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">{fmtNum(d.refreshedToday.customers + d.refreshedToday.automatic)}</div>
            <div className="text-[11px] text-slate-500">{d.refreshedToday.customers} by customers · {d.refreshedToday.automatic} automatic</div>
          </div>
        </div>
      )}
      {d && <p className="text-[12px] text-slate-600">YouTube quota used today: <span className="font-semibold tabular-nums">{fmtNum(Math.round(d.quotaUnitsToday))}</span> units (Google resets it at midnight Pacific time).</p>}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by channel name or @handle…" aria-label="Search channels" className="w-full rounded-lg bg-slate-100 py-2 pl-9 pr-3 text-[12.5px]" />
        </div>
        <select aria-label="Sort" value={sort} onChange={(e) => { setSort(e.target.value as typeof sort); setOffset(0); }} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[12.5px]">
          <option value="limit">Closest to the limit</option>
          <option value="subscribers">Most subscribers</option>
          <option value="recent">Recently refreshed</option>
        </select>
      </div>
      {list.isPending ? <LoadingBlock lines={6} /> : list.isError ? <ErrorState body={errText(list.error)} onRetry={() => void list.refetch()} /> : !d || d.channels.length === 0 ? <Empty title="No YouTube channels match" /> : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-[12.5px]">
            <thead><tr className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><th className="px-4 py-2.5">Channel</th><th className="px-4 py-2.5">Clock</th><th className="px-4 py-2.5">State</th><th className="px-4 py-2.5">Last refresh</th><th className="px-4 py-2.5 text-right">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {d.channels.map((c) => (
                <tr key={c.creatorId} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3"><span className="flex items-center gap-3"><Avatar src={c.avatarUrl} name={c.name} size="h-9 w-9 text-[11px]" /><span className="min-w-0"><span className="block truncate font-semibold text-slate-900">{c.name}</span><span className="block truncate text-[11px] text-slate-500">@{c.handle} · {c.subscribers === null ? "—" : fmtNum(c.subscribers)} subscribers{c.inSearch ? "" : " · not in search"}</span></span></span></td>
                  <td className="w-[220px] px-4 py-3">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${BAR[c.state]}`} style={{ width: `${Math.min(100, (c.day / 30) * 100)}%` }} /></div>
                    <div className="mt-1 text-[11px] text-slate-600">Day {Math.min(c.day, 30)} of 30 · {c.state === "cleared" ? "cleared" : `clears ${fmtWhen(c.clearsAt)}`}</div>
                  </td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${TONE[c.state]}`}>{LABEL[c.state]}</span></td>
                  <td className="px-4 py-3 text-[11.5px] text-slate-700">{c.lastRefresh ? <><div>{fmtAgo(c.lastRefresh.at)} · {c.lastRefresh.status}</div><div className="text-slate-500">{c.lastRefresh.account ? `${c.lastRefresh.account} (${c.lastRefresh.by})` : c.lastRefresh.by}</div>{c.lastRefresh.reason && <div className="text-rose-700">{c.lastRefresh.reason}</div>}</> : <span className="text-slate-500">Never refreshed</span>}</td>
                  <td className="px-4 py-3 text-right"><button type="button" onClick={() => setOpen(c.creatorId)} className="font-semibold text-[#00687a] hover:underline">Open</button></td>
                </tr>
              ))}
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
      {openRow && <ChannelPanel c={openRow} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ChannelPanel({ c, onClose }: { c: z.infer<typeof channelsSchema>["channels"][number]; onClose: () => void }) {
  const h = useQuery({ queryKey: ["admin", "youtube", "history", c.creatorId], queryFn: () => adminRequest(`/admin/v1/youtube/channels/${c.creatorId}/history`, historySchema) });
  const read = c.lastReadAt ? new Date(c.lastReadAt).getTime() : null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40" role="presentation" onClick={onClose}>
      <aside role="dialog" aria-label={`${c.name} on YouTube`} onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-[520px] flex-col bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div><div className="text-[10px] font-extrabold uppercase tracking-widest text-[#00687a]">YouTube channel</div><h2 className="mt-1 text-base font-bold text-slate-900">{c.name}</h2><p className="text-[12px] text-slate-500">@{c.handle}</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-[12.5px]">
          <dl className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Last read</dt><dd className="mt-0.5 font-bold">{c.lastReadAt ? fmtWhen(c.lastReadAt) : "Never"}</dd></div>
            <div className="rounded-xl bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Refresh due</dt><dd className="mt-0.5 font-bold">{read ? fmtWhen(new Date(read + 20 * 86_400_000).toISOString()) : "—"}</dd></div>
            <div className="rounded-xl bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Data clears</dt><dd className="mt-0.5 font-bold">{fmtWhen(c.clearsAt)}</dd></div>
          </dl>
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500"><RefreshCw className="h-3.5 w-3.5" />Refresh history</h3>
            {h.isPending ? <LoadingBlock lines={3} /> : h.isError ? <ErrorState body={errText(h.error)} onRetry={() => void h.refetch()} /> : h.data.events.length === 0 ? <p className="text-slate-500">No refresh recorded. Automatic and catalogue reads show as the last read date.</p> : (
              <ul className="space-y-1.5">
                {h.data.events.map((e, i) => (
                  <li key={`${e.at}-${i}`} className="rounded-xl border border-slate-200 p-2.5">
                    <div className="flex justify-between gap-2"><span className="font-semibold text-slate-900">{e.kind === "refresh" ? `Refresh · ${e.status}` : `Profile became ${e.status.replace(/_/g, " ")}`}</span><span className="font-mono text-[10.5px] text-slate-500">{fmtWhen(e.at)}</span></div>
                    <div className="text-[11.5px] text-slate-600">{e.account ? `${e.account} (${e.by})` : e.by}{e.credits ? ` · ${e.credits} credits` : ""}</div>
                    {e.reason && <div className="text-[11.5px] text-rose-700">{e.reason}</div>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <a href={`#checks?id=${c.creatorId}`} className="inline-block text-[12px] font-semibold text-[#00687a] hover:underline">Open in Creator Checks</a>
        </div>
      </aside>
    </div>
  );
}
