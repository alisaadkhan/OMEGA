import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, X } from "lucide-react";
import { staffJobDetailSchema, staffJobListSchema } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { JobActions } from "../admin/OpsControls";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { errText, fmtAgo, fmtNum, initials } from "./kit";

type Job = ReturnType<typeof staffJobListSchema.parse>["jobs"][number];
type Pill = "all" | "running" | "stuck" | "completed" | "failed";
const KIND: Record<string, string> = { live: "Find new creators", add_by_url: "Upload / add by link", refresh: "Refresh" };
const STUCK_MIN = 30;
const isOpen = (j: Job) => j.status === "queued" || j.status === "running";
const stuck = (j: Job) => isOpen(j) && Date.now() - Date.parse(j.createdAt) > STUCK_MIN * 60_000;
const stateOf = (j: Job): Exclude<Pill, "all"> => (stuck(j) ? "stuck" : isOpen(j) ? "running" : j.status === "failed" || j.status === "canceled" ? "failed" : "completed");
const PILL_STYLE: Record<Exclude<Pill, "all">, string> = { running: "bg-[#acedff] text-[#001f26]", stuck: "bg-slate-200 text-slate-900", completed: "bg-[#dae2fd] text-[#3f465c]", failed: "bg-[#ffdad6] text-[#93000a]" };
const PILL_LABEL: Record<Exclude<Pill, "all">, string> = { running: "Running", stuck: "Stuck", completed: "Done", failed: "Failed" };

/** One scan: its funnel, decisions and provider calls with their cost (opening it is audited). */
function ScanDetail({ job, onClose }: { job: Job; onClose: () => void }) {
  const d = useQuery({ queryKey: ["admin", "job", job.id], queryFn: () => adminRequest(`/admin/v1/ops/jobs/${job.id}`, staffJobDetailSchema) });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Scan ${job.id.slice(0, 8)}`} onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-md bg-[#acedff] px-2.5 py-1 font-mono text-[11px] font-bold text-[#001f26]">#{job.id.slice(0, 8)}</span>
            <div><h3 className="text-[16px] font-bold text-slate-900">{job.workspaceName} · {KIND[job.kind] ?? job.kind}</h3><p className="text-[12px] text-slate-600">{job.brief ?? (job.handle ? `@${job.handle}` : "—")}</p></div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200"><X className="h-4 w-4" /></button>
        </div>
        <div className="max-h-[70vh] space-y-5 overflow-y-auto p-6 text-xs">
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-100 p-3.5"><span className="block text-[10px] font-bold uppercase text-slate-600">Creators found</span><span className="mt-0.5 block text-[20px] font-bold text-slate-900">{job.found}{job.maxNew ? ` / ${job.maxNew}` : ""}</span></div>
            <div className="rounded-xl bg-slate-100 p-3.5"><span className="block text-[10px] font-bold uppercase text-slate-600">New to MUSHIN</span><span className="mt-0.5 block text-[20px] font-bold text-[#00687a]">{job.new}</span></div>
            <div className="rounded-xl bg-slate-100 p-3.5"><span className="block text-[10px] font-bold uppercase text-slate-600">Credits charged</span><span className="mt-0.5 block text-[20px] font-bold text-slate-900">{job.creditsCharged} / {job.maxCost}</span></div>
          </div>
          {d.isPending ? <LoadingBlock lines={3} /> : d.isError ? <ErrorState body={errText(d.error)} /> : (
            <div className="grid gap-4 md:grid-cols-3">
              <div><div className="mb-1 font-bold text-slate-900">Steps</div><dl>{Object.entries(d.data.progress).map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-slate-600">{k.replace(/_/g, " ")}</dt><dd className="tabular-nums">{v}</dd></div>)}</dl></div>
              <div><div className="mb-1 font-bold text-slate-900">Creators kept or dropped</div>{d.data.decisions.length === 0 ? <p className="text-slate-600">None recorded.</p> : <ul>{d.data.decisions.map((x) => <li key={`${x.stage}${x.decision}${x.reason}`} className="flex justify-between gap-2"><span className="text-slate-600">{x.decision}{x.reason ? `: ${x.reason.replace(/_/g, " ")}` : ""}</span><span className="tabular-nums">{x.count}</span></li>)}</ul>}</div>
              <div><div className="mb-1 font-bold text-slate-900">Data providers</div>{d.data.providerCalls.length === 0 ? <p className="text-slate-600">None recorded.</p> : <ul>{d.data.providerCalls.map((c) => <li key={`${c.provider}${c.operation}${c.model}${c.status}${c.errorCode}`} className="flex justify-between gap-2"><span className="text-slate-600">{c.provider} {c.operation}{c.status !== "ok" ? ` (${c.errorCode ?? c.status})` : ""}</span><span className="tabular-nums">{c.calls}</span></li>)}</ul>}<p className="mt-1 tabular-nums text-slate-600">Cost ${d.data.cost.totalUsd.toFixed(4)}</p></div>
            </div>
          )}
          {job.errorCode && <p className="rounded-lg bg-rose-50 p-3 text-rose-800"><strong>Error:</strong> {job.errorMessage ?? job.errorCode}</p>}
        </div>
      </div>
    </div>
  );
}

/**
 * Live Scans (owner design, 29 Nov): customer searches for new creators, uploads and refreshes, newest first, with what
 * each is doing now. Stuck means queued or running for over 30 minutes. Figures come from the last 100 jobs.
 */
export function LiveScansPage({ canAct }: { canAct: boolean }) {
  const q = useQuery({ queryKey: ["admin", "jobs", ""], queryFn: () => adminRequest("/admin/v1/ops/jobs?limit=100", staffJobListSchema), refetchInterval: 10_000 });
  const [pill, setPill] = useState<Pill>("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Job | null>(null);
  const jobs = q.data?.jobs ?? [];
  const day = jobs.filter((j) => Date.now() - Date.parse(j.createdAt) < 86_400_000);
  const count = (p: Exclude<Pill, "all">) => jobs.filter((j) => stateOf(j) === p).length;
  const done24 = day.filter((j) => stateOf(j) === "completed").length;
  const ended24 = day.filter((j) => !isOpen(j)).length;
  const term = search.trim().toLowerCase();
  const shown = jobs.filter((j) => (pill === "all" || stateOf(j) === pill) && (!term || [j.id, j.workspaceName, j.brief ?? "", j.handle ?? "", j.status].some((v) => v.toLowerCase().includes(term))));
  const kpis: [string, string, string, string][] = [
    ["Scans today", fmtNum(day.length), "Started in the last 24 hours", "bg-black"],
    ["Running now", fmtNum(count("running")), "Queued or working", "bg-[#4cd7f6]"],
    ["Needs review", fmtNum(count("stuck")), count("stuck") ? `Over ${STUCK_MIN} minutes without finishing` : "All clear", "bg-[#ba1a1a]"],
    ["Completed (24h)", fmtNum(done24), ended24 ? `${Math.round((done24 / ended24) * 100)}% finished without an error` : "Nothing finished yet", "bg-black"],
  ];
  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#acedff] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#001f26]"><span className="h-1.5 w-1.5 rounded-full bg-[#00687a]" />Live</span>
          <h1 className="mt-1.5 text-[28px] font-bold leading-tight tracking-tight text-slate-900">Live Scans</h1>
          <p className="text-[14px] text-slate-600">Customer searches for new creators, uploads and refreshes, as they run.</p>
        </div>
        <span className="inline-flex items-center gap-2 self-start rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-slate-700 shadow-sm sm:self-auto"><RefreshCw aria-hidden className="h-3.5 w-3.5 text-[#00687a]" />Syncing every 10s</span>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map(([label, value, sub, bar]) => (
          <div key={label} className="rounded-xl border border-slate-200/60 bg-white p-5 shadow-sm">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">{label}</div>
            <div className="mt-3 text-[28px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">{q.data ? value : "—"}</div>
            <div className="mt-2 text-[12px] text-slate-600">{sub}</div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${bar}`} style={{ width: value === "0" ? "0%" : "100%" }} /></div>
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200/60 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200/60 p-4 sm:p-5 lg:flex-row lg:items-center">
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search scans" placeholder="Search by account, scan id or what was searched…" className="w-full max-w-xl rounded-xl bg-slate-100 px-4 py-2.5 text-[13px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-black/20" />
          <div role="group" aria-label="Filter scans" className="flex flex-wrap items-center gap-2">
            {(["all", "running", "stuck", "completed", "failed"] as const).map((p) => (
              <button key={p} type="button" aria-pressed={pill === p} onClick={() => setPill(p)} className={`rounded-lg px-3.5 py-1.5 text-[12px] font-semibold transition-colors ${pill === p ? "bg-black text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"}`}>
                {p === "all" ? "All" : PILL_LABEL[p]} ({p === "all" ? jobs.length : count(p)})
              </button>
            ))}
          </div>
        </div>
        {q.isPending ? <div className="p-5"><LoadingBlock lines={5} /></div> : q.isError ? <div className="p-5"><ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /></div> : shown.length === 0 ? <p className="px-6 py-14 text-center text-[13px] text-slate-600">No scans here.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-left text-[13px]">
              <thead><tr className="border-b border-slate-200/60 text-[10px] font-bold uppercase tracking-wider text-slate-600"><th className="px-5 py-3.5">Scan</th><th className="px-4 py-3.5">Account</th><th className="px-4 py-3.5">What was asked</th><th className="px-4 py-3.5">Progress</th><th className="px-4 py-3.5">Status</th><th className="px-5 py-3.5 text-right">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((j) => {
                  const st = stateOf(j);
                  const goal = j.maxNew ?? (j.kind === "live" ? null : 1);
                  const pct = goal ? Math.min(100, Math.round((j.found / goal) * 100)) : st === "completed" ? 100 : 0;
                  return (
                    <tr key={j.id} className={st === "stuck" ? "bg-[#fff5f5] hover:bg-[#ffeded]" : "hover:bg-slate-50"}>
                      <td className="px-5 py-4 align-top"><div className="font-mono text-[12.5px] font-bold text-slate-900">#{j.id.slice(0, 8)}</div><div className="mt-0.5 text-[11px] text-slate-600">{isOpen(j) ? "Started" : "Ended"} {fmtAgo(j.createdAt)}</div></td>
                      <td className="px-4 py-4 align-top">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-[12px] font-bold text-slate-900">{initials(j.workspaceName)}</div>
                          <div><div className="text-[13px] font-bold leading-snug text-slate-900">{j.workspaceName}</div><div className="mt-0.5 text-[11px] text-slate-600">{j.requestedBy ?? "No person (system)"}</div></div>
                        </div>
                      </td>
                      <td className="max-w-[18rem] px-4 py-4 align-top">
                        <div className="mb-2 text-[12.5px] leading-snug text-slate-900">{j.brief ?? (j.handle ? `@${j.handle}` : "—")}</div>
                        <div className="flex flex-wrap gap-1.5"><span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{KIND[j.kind] ?? j.kind}</span>{j.platform && <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">{j.platform}</span>}</div>
                      </td>
                      <td className="px-4 py-4 align-top">
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px]"><span className={`truncate ${st === "stuck" || st === "failed" ? "font-semibold text-[#ba1a1a]" : "font-medium text-slate-900"}`}>{st === "failed" ? j.errorCode ?? "Failed" : st === "stuck" ? "No progress for a while" : st === "completed" ? `${j.new} new creator${j.new === 1 ? "" : "s"} added` : (j.step ?? "Waiting to start").replace(/_/g, " ")}</span><span className="shrink-0 font-bold text-[#00687a] tabular-nums">{j.found}{goal ? ` / ${goal}` : ""}</span></div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${st === "stuck" || st === "failed" ? "bg-[#ba1a1a]" : st === "completed" ? "bg-black" : "bg-[#4cd7f6]"}`} style={{ width: `${pct}%` }} /></div>
                        <div className="mt-1.5 text-[11px] text-slate-600">{j.creditsCharged} of {j.maxCost} credits charged{j.cancelRequested ? " · stop requested" : ""}</div>
                      </td>
                      <td className="px-4 py-4 align-top"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${PILL_STYLE[st]}`}>{PILL_LABEL[st]}</span></td>
                      <td className="px-5 py-4 text-right align-top">
                        <div className="flex flex-wrap justify-end gap-2">
                          {canAct && <JobActions id={j.id} kind={j.kind} status={j.status} cancelRequested={j.cancelRequested} createdAt={j.createdAt} />}
                          <button type="button" onClick={() => setOpen(j)} className="rounded-lg bg-slate-100 px-3 py-1.5 text-[12px] font-semibold text-slate-900 hover:bg-slate-200">View</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-slate-200/60 px-5 py-3.5 text-[12px] text-slate-600">Showing {shown.length} of the latest {jobs.length} scans.</div>
      </div>
      {open && <ScanDetail job={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
