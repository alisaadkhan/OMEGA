import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Activity, Flag, MessageSquare, ShieldCheck } from "lucide-react";
import { creatorFlagListSchema, eligibilityCoverageSchema, staffFeatureUsageSchema, staffJobListSchema, staffOverviewSchema } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Card, Empty, errText, fmtAgo, fmtNum } from "./kit";
import { ApiGrid } from "./ApiGrid";
import { staffCreatorListSchema } from "./creatorTypes";
import { navigate } from "../../lib/route";

/**
 * Overview (owner design, 23 Nov): four counters, provider budgets, feature use, the live job stream and the catalogue
 * qualification audit. Every figure is read from the database or the providers just now; nothing is simulated, and a
 * figure the console does not measure is left out rather than estimated. Spend is in USD, the currency providers bill in.
 */

type Accent = "slate" | "rose" | "amber" | "cyan" | "indigo" | "emerald";
const ICON_BG: Record<Accent, string> = {
  slate: "bg-slate-100 text-slate-600",
  rose: "bg-rose-50 text-rose-600",
  amber: "bg-amber-50 text-amber-600",
  cyan: "bg-cyan-50 text-[#00687a]",
  indigo: "bg-indigo-50 text-indigo-600",
  emerald: "bg-emerald-50 text-emerald-600",
};
// 700 shades: the 600s fail WCAG AA contrast for small text on white (found by the staff e2e a11y check, 24 Nov).
const TEXT: Record<Accent, string> = { slate: "text-slate-600", rose: "text-rose-700", amber: "text-amber-700", cyan: "text-[#00687a]", indigo: "text-indigo-700", emerald: "text-emerald-700" };
const BAR: Record<Accent, string> = { slate: "bg-[#0f172a]", rose: "bg-rose-500", amber: "bg-amber-500", cyan: "bg-[#06B6D4]", indigo: "bg-indigo-500", emerald: "bg-emerald-500" };
const go = (view: string) => () => navigate(view);

function Counter({ label, value, note, accent, icon, onOpen }: { label: string; value: string; note: string; accent: Accent; icon: ReactNode; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-[0_10px_24px_-14px_rgba(6,182,212,0.55)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${ICON_BG[accent]}`}>{icon}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-2.5">
        <span className="text-3xl font-extrabold leading-none text-[#0f172a] tabular-nums">{value}</span>
        <span className={`text-[12px] font-bold tabular-nums ${TEXT[accent]}`}>{note}</span>
      </div>
    </button>
  );
}

function Counters() {
  const o = useQuery({ queryKey: ["admin", "overview"], queryFn: () => adminRequest("/admin/v1/ops/overview", staffOverviewSchema), refetchInterval: 30_000 });
  const flags = useQuery({ queryKey: ["admin", "nav", "flags"], queryFn: () => adminRequest("/admin/v1/catalogue/flags?status=pending", creatorFlagListSchema), refetchInterval: 60_000 });
  const checks = useQuery({ queryKey: ["admin", "creators", "qualified", null, "", 0], queryFn: () => adminRequest("/admin/v1/catalogue/all?filter=qualified&q=&offset=0", staffCreatorListSchema) });
  if (o.isPending) return <LoadingBlock lines={2} />;
  if (o.isError) return <ErrorState body={errText(o.error)} onRetry={() => void o.refetch()} />;
  const d = o.data;
  const reported = flags.data?.counts.pending ?? null;
  const c = checks.data?.counts;
  const waiting = c ? c.country + c.organisation + c.minor + c.assessment + c.wrong_contact : null;
  return (
    <section aria-label="Counters" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Counter label="Open support tickets" value={fmtNum(d.openTickets)} accent={d.openTickets > 0 ? "rose" : "emerald"} note={d.openTickets > 0 ? "Waiting for a reply" : "All answered"} icon={<MessageSquare className="h-4 w-4" />} onOpen={go("tickets")} />
      <Counter label="Reported profiles" value={reported === null ? "—" : fmtNum(reported)} accent={reported ? "rose" : "emerald"} note={reported ? "Waiting for a decision" : "None waiting"} icon={<Flag className="h-4 w-4" />} onOpen={go("reports")} />
      <Counter label="Discovery jobs running" value={fmtNum(d.openJobs)} accent={d.stuckJobs > 0 ? "rose" : "cyan"} note={d.stuckJobs > 0 ? `${fmtNum(d.stuckJobs)} stuck over 30 min` : "None stuck"} icon={<Activity className="h-4 w-4" />} onOpen={go("scans")} />
      <Counter label="Creators to check" value={waiting === null ? "—" : fmtNum(waiting)} accent="indigo" note={c ? `${fmtNum(c.qualified)} qualify and can be reached` : ""} icon={<ShieldCheck className="h-4 w-4" />} onOpen={go("checks")} />
    </section>
  );
}

function FeatureUse() {
  const q = useQuery({ queryKey: ["admin", "feature-usage"], queryFn: () => adminRequest("/admin/v1/ops/feature-usage", staffFeatureUsageSchema), refetchInterval: 120_000 });
  const tones: Accent[] = ["slate", "cyan", "indigo", "amber", "emerald", "rose"];
  return (
    <Card className="!p-6">
      <h2 className="text-base font-bold text-[#0f172a]">Feature adoption</h2>
      <p className="mt-0.5 text-[12.5px] text-slate-500">How often customers used each feature in the last 7 days, and by how many accounts</p>
      {q.isPending ? <LoadingBlock lines={4} /> : q.isError ? <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /> : (() => {
        const total = q.data.features.reduce((s, f) => s + f.count, 0);
        if (total === 0) return <div className="mt-5"><Empty title="No customer activity in the last 7 days" /></div>;
        return (
          <div className="mt-5 space-y-4">
            {[...q.data.features].sort((x, y) => y.count - x.count).map((f, i) => {
              const pct = Math.round((f.count / total) * 100);
              const t = tones[i % tones.length] as Accent;
              return (
                <div key={f.key}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="font-bold text-slate-800">{f.label}</span>
                    <span className="text-[12px] text-slate-600 tabular-nums">{fmtNum(f.count)} · {fmtNum(f.accounts)} account{f.accounts === 1 ? "" : "s"} <strong className={`ml-1 font-extrabold ${t === "slate" ? "text-[#0f172a]" : TEXT[t]}`}>{pct}%</strong></span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${BAR[t]}`} style={{ width: `${pct}%` }} /></div>
                </div>
              );
            })}
          </div>
        );
      })()}
    </Card>
  );
}

const KIND: Record<string, { label: string; cls: string }> = {
  live: { label: "Live discovery", cls: "border-cyan-200 bg-cyan-50 text-[#00687a]" },
  add_by_url: { label: "Add by link", cls: "border-indigo-200 bg-indigo-50 text-indigo-700" },
  refresh: { label: "Update info", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
};

function LiveStream() {
  const [paused, setPaused] = useState(false);
  const q = useQuery({ queryKey: ["admin", "jobs", "stream"], queryFn: () => adminRequest("/admin/v1/ops/jobs?limit=8", staffJobListSchema), refetchInterval: paused ? false : 15_000 });
  return (
    <Card className="!p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-[#0f172a]">Live customer jobs</h2>
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${paused ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${paused ? "bg-amber-500" : "animate-pulse bg-emerald-500 motion-reduce:animate-none"}`} />
              {paused ? "Paused" : "Live"}
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-slate-500">Discovery, add-by-link and update jobs as customers start them, newest first</p>
        </div>
        <button type="button" onClick={() => setPaused((p) => !p)} className={`btn btn-sm ${paused ? "btn-warn" : "btn-soft"}`}>{paused ? "Resume feed" : "Pause feed"}</button>
      </div>
      {q.isPending ? <LoadingBlock lines={4} /> : q.isError ? <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /> : q.data.jobs.length === 0 ? <Empty title="No customer jobs yet" /> : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Live customer jobs">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-2">When</th><th className="px-2 py-2">Account</th><th className="px-2 py-2">Job</th><th className="py-2 pl-2 text-right">Brief or profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[12px]">
              {q.data.jobs.map((j) => {
                const k = KIND[j.kind] ?? { label: j.kind, cls: "border-slate-200 bg-slate-50 text-slate-700" };
                return (
                  <tr key={j.id} className="hover:bg-slate-50/90">
                    <td className="whitespace-nowrap py-3 pr-2 text-[11px] text-slate-400 tabular-nums">{fmtAgo(j.createdAt)}</td>
                    <td className="px-2 py-3"><div className="whitespace-nowrap font-bold text-slate-800">{j.workspaceName}</div>{j.requestedBy && <div className="max-w-[180px] truncate text-[10.5px] text-slate-500">{j.requestedBy}</div>}</td>
                    <td className="whitespace-nowrap px-2 py-3">
                      <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${j.status === "failed" ? "border-rose-200 bg-rose-50 text-rose-700" : k.cls}`}>{k.label}{j.status !== "completed" ? ` · ${j.status}` : ""}</span>
                    </td>
                    <td className="max-w-[200px] truncate py-3 pl-2 text-right text-[11.5px] font-semibold text-slate-700">{j.brief ? `"${j.brief}"` : j.handle ? `@${j.handle}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const REASON: Record<string, string> = {
  below_follower_minimum: "Below 10,000 followers",
  followers_unknown: "Follower count unknown",
  followers_stale: "Follower count older than 90 days",
  inactive: "No post in 90 days",
  invalid_profile_url: "Not an own profile link",
  profile_not_found: "Profile not found",
  profile_private: "Profile private",
  no_profile: "No profile",
  minor_protected: "Protected (possible minor)",
  account_not_individual_creator: "Brand, business or celebrity account",
  creator_not_active: "Removed or merged",
  evidence_expired: "Figures expired since indexing",
  country_unknown: "Location not proven Pakistani",
  country_not_pakistan: "Outside Pakistan",
};

function QualificationAudit() {
  const q = useQuery({ queryKey: ["admin", "eligibility"], queryFn: () => adminRequest("/admin/v1/ops/eligibility", eligibilityCoverageSchema), refetchInterval: 300_000 });
  const tones: Accent[] = ["slate", "cyan", "amber", "indigo", "rose", "emerald"];
  return (
    <section aria-label="Creator eligibility coverage" className="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      {q.isPending ? <LoadingBlock lines={4} /> : q.isError ? <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /> : (() => {
        const d = q.data;
        const out = d.total - d.eligible;
        const reasons = [...d.byReason].sort((a, b) => b.creators - a.creators);
        return (
          <>
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-bold text-[#0f172a]">Catalogue qualification audit</h2>
                <p className="mt-0.5 text-[12.5px] text-slate-500 tabular-nums">{d.eligible} of {d.total} creators in the search catalogue qualify ({d.policy} rules) and appear in search</p>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-center">
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-extrabold text-emerald-700 tabular-nums">Qualify ({fmtNum(d.eligible)})</span>
                <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-[11px] font-extrabold text-slate-800 tabular-nums">Don't qualify ({fmtNum(out)})</span>
              </div>
            </div>
            {reasons.length === 0 ? <p className="text-[12.5px] text-slate-500">No creator is held back.</p> : (
              <div className="space-y-4">
                {reasons.map((r, i) => {
                  const pct = out > 0 ? (r.creators / out) * 100 : 0;
                  const t = tones[i % tones.length] as Accent;
                  return (
                    <button key={r.reason} type="button" onClick={go("checks")} className="group block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500">
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[12.5px]">
                        <span className="font-bold text-slate-800 group-hover:text-[#0891B2]">{REASON[r.reason] ?? r.reason}</span>
                        <span className="shrink-0 text-[12px] text-slate-600 tabular-nums"><strong className={`font-extrabold ${t === "slate" ? "text-[#0f172a]" : TEXT[t]}`}>{fmtNum(r.creators)} creators</strong> ({pct.toFixed(1)}%)</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${BAR[t]}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                    </button>
                  );
                })}
                <p className="text-[11px] text-slate-500">A creator can be held back for more than one reason, so the shares can add up to more than 100%.</p>
              </div>
            )}
          </>
        );
      })()}
    </section>
  );
}

/** Owner, 10 Dec: the demo customers stay until real customers arrive; one small button removes them all. */
function DemoAccounts() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "demo-accounts"], queryFn: () => adminRequest("/admin/v1/ops/demo-accounts", z.object({ count: z.number().int() })), retry: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!q.data || (q.data.count === 0 && !msg)) return null;
  const remove = async () => {
    if (!window.confirm(`Remove all ${q.data.count} demo accounts? Their workspaces are deleted like a closed account. This cannot be undone.`)) return;
    setBusy(true);
    try {
      const r = await adminRequest("/admin/v1/ops/demo-accounts/remove", z.object({ removed: z.number().int() }), { method: "POST" });
      setMsg(`Removed ${r.removed} demo accounts.`);
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e) {
      setMsg(errText(e) ?? "Could not remove the demo accounts.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center justify-end gap-3 text-[12px] text-slate-500">
      {msg ? <span role="status">{msg}</span> : <span>{q.data.count} demo accounts in use</span>}
      {q.data.count > 0 && (
        <button type="button" disabled={busy} onClick={() => void remove()} className="rounded-md border border-rose-200 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
          {busy ? "Removing…" : "Remove demo accounts"}
        </button>
      )}
    </div>
  );
}

export function OverviewPage({ canTest }: { canTest: boolean }) {
  return (
    <div className="space-y-6">
      <h1 className="sr-only">Overview</h1>
      <Counters />
      <ApiGrid canPause={canTest} />
      <section className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12">
        <div className="xl:col-span-6"><FeatureUse /></div>
        <div className="xl:col-span-6"><LiveStream /></div>
      </section>
      <QualificationAudit />
      <DemoAccounts />
    </div>
  );
}
