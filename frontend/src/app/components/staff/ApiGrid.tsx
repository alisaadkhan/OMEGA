import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { providerControlListSchema, staffApiCallsSchema, staffApiKeysSchema, type StaffApiKey } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ReasonAction } from "../admin/staff-ui";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Empty, errText, fmtAgo, fmtNum, fmtWhen, Pills } from "./kit";

type State = "online" | "warning" | "critical" | "paused" | "not_set";
type Filter = "all" | "online" | "warning" | "paused";

/** The provider family a key belongs to, as paused from the console (all AI keys pause together). */
const family = (key: string): string | null => {
  const base = key.replace(/-\d+$/, "");
  if (["groq", "gemini", "openrouter", "ollama"].includes(base)) return "llm";
  return ["apify", "serper", "youtube", "yepapi"].includes(base) ? base : null;
};
const FAMILY_NAME: Record<string, string> = { llm: "all AI models", apify: "Apify", serper: "Serper", youtube: "YouTube", yepapi: "YepAPI" };

const quotaPct = (k: StaffApiKey) => (k.quota && k.quota.limit > 0 ? Math.min(100, Math.round((k.quota.used / k.quota.limit) * 100)) : null);
function stateOf(k: StaffApiKey, paused: boolean): State {
  if (!k.configured) return "not_set";
  if (paused) return "paused";
  const pct = quotaPct(k) ?? 0;
  if (pct >= 85 || (k.calls24h > 0 && k.errors24h >= k.calls24h)) return "critical";
  if (pct >= 60 || k.errors24h > 0) return "warning";
  return "online";
}
const STYLE: Record<State, { dot: string; pill: string; bar: string; label: string }> = {
  online: { dot: "bg-emerald-500", pill: "border-emerald-200 bg-emerald-50 text-emerald-700", bar: "bg-[#06B6D4]", label: "Online" },
  warning: { dot: "bg-amber-500", pill: "border-amber-200 bg-amber-50 text-amber-800", bar: "bg-amber-500", label: "Warning" },
  critical: { dot: "bg-rose-500", pill: "border-rose-200 bg-rose-50 text-rose-700", bar: "bg-rose-500", label: "Critical" },
  paused: { dot: "bg-slate-400", pill: "border-slate-200 bg-slate-100 text-slate-700", bar: "bg-slate-400", label: "Paused" },
  not_set: { dot: "bg-slate-300", pill: "border-slate-200 bg-slate-50 text-slate-600", bar: "bg-slate-300", label: "Not set" },
};
const usd = (n: number) => `$${n.toFixed(2)}`;
const quotaText = (k: StaffApiKey) => (k.quota ? `${fmtNum(Math.round(k.quota.used))} / ${fmtNum(Math.round(k.quota.limit))} ${k.quota.unit}` : k.metered ? `${fmtNum(k.callsMonth)} calls this month` : "Not counted per request");
const footNote = (k: StaffApiKey) =>
  !k.configured ? "Not set on this server" : k.lastErrorCode && k.errors24h > 0 ? `Last error: ${k.lastErrorCode}` : k.calls24h > 0 ? `${fmtNum(k.calls24h)} calls · ${Math.round((k.errors24h / k.calls24h) * 100)}% errors (24 h)` : k.lastCallAt ? `Last used ${fmtAgo(k.lastCallAt)}` : k.metered ? "Not used this month" : "Set on this server";

const OPERATION: Record<string, string> = {
  creator_assessment: "Checking a creator", niche_classification: "Working out a creator's niche", account_review: "Reviewing an account", search_understanding: "Understanding a customer's search",
  discovery_relevance: "Checking a new creator fits a search", scrape_instagram: "Reading an Instagram profile", scrape_tiktok: "Reading a TikTok profile", scrape_youtube: "Reading a YouTube channel",
  search_youtube_channel: "Searching YouTube", channel_search: "Searching YouTube", channel_lookup: "Looking up a YouTube channel", channel_for_handle: "Looking up a YouTube handle",
  channel_sections: "Reading a channel's linked channels", channels_stats: "Reading channel figures", web_search: "Searching Google for creators",
};
const ERROR: Record<string, string> = { rate_limit_exceeded: "Limit reached", rate_limited: "Limit reached", http_429: "Limit reached", quota: "Quota used up", quota_exceeded: "Quota used up", http_402: "Out of credit", budget_exceeded: "AI budget used up" };
function until(iso: string): string {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60_000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return h < 48 ? `${h} h ${mins % 60} min` : `${Math.round(h / 24)} days`;
}
function Fact({ label, value, hint, tone, wide }: { label: string; value: string; hint?: string; tone?: "bad"; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2 sm:col-span-3" : undefined}>
      <dt className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className={`mt-0.5 text-[13px] font-bold tabular-nums ${tone === "bad" ? "text-rose-700" : "text-[#0f172a]"}`}>{value}</dd>
      {hint && <dd className="text-[11px] text-slate-500">{hint}</dd>}
    </div>
  );
}

/** One API: what is left of its quota, this month's spend and the accounts whose work called it most recently. */
function Inspector({ k, state, onClose }: { k: StaffApiKey; state: State; onClose: () => void }) {
  const calls = useQuery({ queryKey: ["admin", "api-keys", k.key, "calls"], queryFn: () => adminRequest(`/admin/v1/ops/api-keys/${encodeURIComponent(k.key)}/calls?limit=50`, staffApiCallsSchema), enabled: k.metered });
  const st = STYLE[state];
  const pct = quotaPct(k);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label={`${k.name} details`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Escape" && onClose()} className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4 text-[#0f172a]">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} />
            <h3 className="truncate text-[15px] font-bold">{k.name}</h3>
            <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${st.pill}`}>{st.label}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X className="h-4 w-4" /></button>
        </div>
        <div className="max-h-[75vh] space-y-5 overflow-y-auto p-6 text-[12.5px]">
          <p className="text-slate-600">{k.purpose}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Quota left</span>
                {pct !== null && <span className="text-[11px] font-extrabold tabular-nums text-[#00687a]">{100 - pct}% left</span>}
              </div>
              <div className="text-[15px] font-extrabold tabular-nums text-[#0f172a]">{k.quota ? `${fmtNum(Math.max(0, Math.round(k.quota.limit - k.quota.used)))} ${k.quota.unit}` : "No cap reported"}</div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${st.bar}`} style={{ width: `${pct ?? 0}%` }} /></div>
              <div className="text-[11px] tabular-nums text-slate-500">{quotaText(k)}</div>
            </div>
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Spend</span>
              <div className="my-1 text-2xl font-extrabold tabular-nums text-[#0f172a]">{usd(k.costMonthUsd)}</div>
              <span className="text-[11px] text-slate-500">This month (USD)</span>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-slate-200 p-4 sm:grid-cols-3">
            <Fact label="Calls today" value={`${fmtNum(k.callsToday)}${k.errorsToday ? ` · ${fmtNum(k.errorsToday)} failed` : ""}`} />
            <Fact label="Calls this month" value={fmtNum(k.callsMonth)} />
            {k.unitsToday !== null && <Fact label="Quota units today" value={fmtNum(Math.round(k.unitsToday))} />}
            <Fact label="Limit reached today" value={k.limitHitsToday ? `${fmtNum(k.limitHitsToday)} times` : "No"} tone={k.limitHitsToday ? "bad" : undefined} />
            <Fact label="Last limit hit" value={k.lastLimitAt ? fmtAgo(k.lastLimitAt) : "Not this month"} />
            {k.reset && <Fact label="Resets" value={`in ${until(k.reset.at)}`} hint={k.reset.limit} />}
            {k.budget && <Fact label="AI budget this month" value={`${usd(k.budget.usedUsd)} of ${usd(k.budget.limitUsd)}`} hint="Shared by every AI key" />}
            <Fact label="Models" value={k.models.length ? k.models.join(", ") : "None recorded"} wide />
          </dl>
          <div>
            <div className="mb-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Who called it, and why</div>
            {!k.metered ? <p className="text-slate-500">Its use is not recorded per request.</p> : calls.isPending ? <LoadingBlock lines={3} /> : calls.isError ? <ErrorState body={errText(calls.error)} onRetry={() => void calls.refetch()} /> : calls.data.calls.length === 0 ? <p className="text-slate-500">No requests yet.</p> : (
              <div className="overflow-hidden rounded-2xl border border-slate-200">
                <table className="w-full border-collapse text-left text-[12px] tabular-nums">
                  <thead><tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500"><th className="px-4 py-2.5">Who</th><th className="px-4 py-2.5">Why</th><th className="px-4 py-2.5">Result</th><th className="px-4 py-2.5 text-right">When</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {calls.data.calls.map((c, i) => (
                      <tr key={`${c.at}-${i}`}>
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{c.account?.name ?? "MUSHIN (catalogue or system)"}{c.userEmail && <div className="truncate text-[11px] font-normal text-slate-500">{c.userEmail}</div>}</td>
                        <td className="px-4 py-2.5 text-slate-700">{OPERATION[c.operation] ?? c.operation.replace(/_/g, " ")}{c.job?.search ? <div className="truncate text-[11px] text-slate-500">Search: “{c.job.search}”</div> : c.job?.target ? <div className="truncate text-[11px] text-slate-500">{c.job.target}</div> : null}{c.model && <div className="truncate font-mono text-[10.5px] text-slate-400">{c.model}</div>}</td>
                        <td className={`px-4 py-2.5 ${c.status === "ok" ? "text-emerald-700" : "text-rose-700"}`}>{c.status === "ok" ? "OK" : ERROR[c.errorCode ?? ""] ?? c.errorCode ?? "Error"}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[11px] text-slate-500">{fmtWhen(c.at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="flex justify-end"><button type="button" onClick={onClose} className="rounded-xl bg-[#0f172a] px-4 py-2 text-[12px] font-bold text-white hover:bg-black">Done</button></div>
        </div>
      </div>
    </div>
  );
}

/**
 * Every API and key in one grid (owner design, 29 Nov): its state, quota, this month's spend and what it did in the last
 * day; open one for the accounts that used it. Figures come from recorded calls and the providers; none are estimated.
 */
export function ApiGrid({ canPause }: { canPause: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const keys = useQuery({ queryKey: ["admin", "api-keys"], queryFn: () => adminRequest("/admin/v1/ops/api-keys", staffApiKeysSchema), refetchInterval: 30_000 });
  const controls = useQuery({ queryKey: ["admin", "provider-controls"], queryFn: () => adminRequest("/admin/v1/ops/provider-controls", providerControlListSchema) });
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const paused = new Set((controls.data?.providers ?? []).filter((p) => p.paused).map((p) => p.provider));
  const controllable = new Set((controls.data?.providers ?? []).filter((p) => p.controllable).map((p) => p.provider));
  const [showUnused, setShowUnused] = useState(false);
  // Owner, 1 Dec: keys not set on this server, and backups nobody called this month, are hidden unless asked for.
  const isUnused = (k: StaffApiKey) => !k.configured || (k.metered && k.role === "backup" && k.callsMonth === 0);
  const every = (keys.data?.keys ?? []).map((k) => ({ k, state: stateOf(k, (family(k.key) && paused.has(family(k.key) as string)) || false) }));
  const unused = every.filter(({ k }) => isUnused(k)).length;
  const all = showUnused ? every : every.filter(({ k }) => !isUnused(k));
  const shown = all.filter(({ state }) => (filter === "all" ? true : filter === "online" ? state === "online" : filter === "warning" ? state === "warning" || state === "critical" : state === "paused"));
  const active = all.filter(({ state }) => state !== "paused" && state !== "not_set").length;
  const setPaused = async (fam: string, pause: boolean, reason: string) => {
    await adminRequest(`/admin/v1/ops/provider-controls/${fam}`, providerControlListSchema, { method: "PUT", body: { paused: pause, reason } });
    void qc.invalidateQueries({ queryKey: ["admin"] });
    toast.success(`${FAMILY_NAME[fam] ?? fam} ${pause ? "paused" : "resumed"}`);
  };
  const opened = every.find((x) => x.k.key === open);

  return (
    <section aria-label="Every API and key" className="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-extrabold tracking-tight text-[#0f172a]">Every API and key</h2>
            {keys.data && <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums text-[#00687a]">{active} / {all.length} active</span>}
          </div>
          <p className="mt-0.5 text-[12.5px] text-slate-500">Open one to see its quota, spend and the accounts that used it.</p>
        </div>
        <Pills<Filter> value={filter} onChange={setFilter} label="Filter APIs" options={[{ id: "all", label: "All" }, { id: "online", label: "Online" }, { id: "warning", label: "Warning" }, { id: "paused", label: "Paused" }]} />
      </div>
      {keys.isPending ? <LoadingBlock lines={4} /> : keys.isError ? <ErrorState body={errText(keys.error)} onRetry={() => void keys.refetch()} /> : shown.length === 0 ? <Empty title="No API matches this filter" /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map(({ k, state }) => {
            const st = STYLE[state];
            const pct = quotaPct(k);
            const fam = family(k.key);
            const canAct = canPause && fam !== null && controllable.has(fam) && k.configured;
            return (
              <div key={k.key} className="group flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 transition-all hover:border-[#06B6D4] hover:shadow-sm">
                <button type="button" onClick={() => setOpen(k.key)} className="space-y-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500" aria-label={`Open ${k.name}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
                        <span className="truncate text-[14px] font-bold text-[#0f172a] group-hover:text-[#00687a]">{k.name}</span>
                      </div>
                      <p className="text-[12px] leading-snug text-slate-500">{k.purpose}{k.role === "backup" ? " · backup" : ""}</p>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide tabular-nums ${st.pill}`}>{st.label}{pct !== null && state !== "paused" ? ` (${pct}%)` : ""}</span>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[12px] tabular-nums">
                      <span className="truncate text-slate-500">{quotaText(k)}</span>
                      <span className="shrink-0 font-bold text-[#0f172a]">{usd(k.costMonthUsd)}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${st.bar}`} style={{ width: `${pct ?? 0}%` }} /></div>
                  </div>
                </button>
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11.5px] tabular-nums">
                  <span className={`truncate ${state === "critical" ? "font-semibold text-rose-700" : "text-slate-500"}`}>{footNote(k)}</span>
                  {canAct && fam ? (
                    <ReasonAction label={state === "paused" ? "Resume" : "Pause"} confirmLabel={`${state === "paused" ? "Resume" : "Pause"} ${FAMILY_NAME[fam] ?? fam}`} destructive={state !== "paused"} onSubmit={(reason) => setPaused(fam, state !== "paused", reason)} />
                  ) : (
                    <button type="button" onClick={() => setOpen(k.key)} className="shrink-0 font-semibold text-slate-500 hover:text-[#00687a]">Open</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {unused > 0 && (
        <button type="button" onClick={() => setShowUnused((v) => !v)} className="text-[12px] font-semibold text-slate-500 hover:text-[#00687a]">
          {showUnused ? "Hide keys that are not set or not used" : `Show ${unused} key${unused === 1 ? "" : "s"} not set or not used this month`}
        </button>
      )}
      {opened && <Inspector k={opened.k} state={opened.state} onClose={() => setOpen(null)} />}
    </section>
  );
}
