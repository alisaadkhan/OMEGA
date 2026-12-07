import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supportPerformanceSchema, trialApprovalResultSchema, trialFeedbackListSchema, trialRequestListSchema, trialRequestSchema, type TrialRequest } from "@mushin/contracts";
import type { AdminRole } from "../../admin/AdminAuthContext";
import { adminRequest } from "../../admin/adminApi";
import { formatTrialDate } from "../../api/trial";
import { useConfirm, useToast } from "../../lib/toast";
import { csvCell } from "../../lib/csv";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { CheckCircle2, Clock, Download, FileText, MessageSquare, ShieldCheck, User } from "lucide-react";
import { Drawer, Empty, initials } from "../staff/kit";
import { AccountDrawer } from "../staff/AccountDrawer";
import { withNote } from "./staff-ui";
import { useTrialTerms } from "../../api/public-plans";

type Status = TrialRequest["status"];
const STATUS_LABEL: Record<Status, string> = { new: "New", contacted: "Contacted", approved: "Approved", rejected: "Rejected" };
const WINDOW_LABEL: Record<TrialRequest["callbackWindow"], string> = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", anytime: "Any time" };

/**
 * Founder-assisted trial queue (mandate v4 Phase 3). Everyone calls people back and records it; only Super Admins
 * approve or reject, and the API enforces that (with the hardware-key step-up) whatever this screen shows.
 */
export function TrialRequests({ role }: { role: AdminRole }) {
  const owner = role === "super_admin";
  const { days, credits } = useTrialTerms();
  const [status, setStatus] = useState<Status>("new");
  const [tab, setTab] = useState<"requests" | "feedback">("requests");
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [form, setForm] = useState<TrialRequest | null>(null);
  // The account a request became (owner, 25 Nov: "assign them a plan and see their usage").
  const [account, setAccount] = useState<TrialRequest | null>(null);
  const list = useQuery({ queryKey: ["admin", "trials", status], queryFn: () => adminRequest(`/admin/v1/trial-requests?status=${status}`, trialRequestListSchema), enabled: tab === "requests" });
  const feedback = useQuery({ queryKey: ["admin", "trial-feedback"], queryFn: () => adminRequest("/admin/v1/trial-feedback", trialFeedbackListSchema), enabled: owner && tab === "feedback" });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin", "trials"] });
  const contacted = useMutation({ mutationFn: (id: string) => adminRequest(`/admin/v1/trial-requests/${id}/contacted`, trialRequestSchema, { method: "POST" }), onSettled: refresh });
  const approve = useMutation({
    mutationFn: (a: { id: string; accountEmail: string; note?: string }) =>
      adminRequest(`/admin/v1/trial-requests/${a.id}/approve`, trialApprovalResultSchema, { method: "POST", body: { accountEmail: a.accountEmail, note: a.note } }),
    onSettled: refresh,
  });
  const reject = useMutation({ mutationFn: (a: { id: string; note: string }) => adminRequest(`/admin/v1/trial-requests/${a.id}/reject`, trialRequestSchema, { method: "POST", body: { note: a.note } }), onSettled: refresh });

  async function onApprove(r: TrialRequest) {
    const accountEmail = (emails[r.id] ?? r.email ?? "").trim();
    if (!accountEmail) return toast.error("Enter the email the person signed up with");
    const ok = await confirm({ title: `Start a ${days} trial for ${accountEmail}?`, body: `Their own account gets ${credits} for the ${days} trial. Nothing is charged when it ends. A person can have one free trial.`, confirmLabel: "Approve trial", cancelLabel: "Cancel" });
    if (!ok) return;
    approve.mutate(
      { id: r.id, accountEmail },
      { onSuccess: (res) => toast.success("Trial started", `${formatTrialDate(res.trialStartedAt)} to ${formatTrialDate(res.trialEndsAt)}`), onError: (e) => toast.error("Couldn't approve", e instanceof Error ? e.message : undefined) },
    );
  }

  function downloadCsv() {
    const rows = feedback.data?.feedback ?? [];
    const head = ["createdAt", "workspaceName", "searchQuality", "contactAccuracy", "easeOfUse", "savedTime", "wouldPay", "preferredPlan", "missingFeatures", "comments"] as const;
    // Feedback is customer-written: a cell starting with = or + must not run as a formula in staff's spreadsheet.
    const csv = [head.join(","), ...rows.map((r) => head.map((h) => csvCell(r[h])).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `mushin-trial-feedback-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const reqs = list.data?.requests ?? [];
  const pendingCount = status === "new" || status === "contacted" ? reqs.length : null;
  return (
    // Owner design (25 Nov): the request queue as cards, then the help desk's numbers.
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#00687a]">Live pipeline <span className="h-1.5 w-1.5 rounded-full bg-[#06B6D4]" /><span className="font-medium normal-case tracking-normal text-slate-500">Synced</span></p>
          <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-tight text-slate-900">Trials</h1>
          <p className="mt-1 text-[14px] text-slate-600">Free-trial requests from the website and the help desk's performance.</p>
        </div>
        {owner && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setTab(tab === "requests" ? "feedback" : "requests")} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] font-semibold text-slate-800 hover:bg-slate-50">{tab === "requests" ? "Trial feedback" : "Trial requests"}</button>
            {tab === "feedback" && <button type="button" onClick={downloadCsv} disabled={!feedback.data?.feedback.length} className="inline-flex items-center gap-2 rounded-xl bg-[#0A0F24] px-3.5 py-2.5 text-[13px] font-semibold text-white hover:bg-black disabled:opacity-50"><Download className="h-4 w-4" />Export CSV</button>}
          </div>
        )}
      </div>

      {tab === "requests" && (
        <section aria-label="Free trial requests" className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
          <div className="mb-5 flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
            <div>
              <h2 className="flex items-center gap-2 text-[17px] font-bold text-slate-900">Free trial requests{pendingCount !== null && <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-slate-700">{pendingCount} {STATUS_LABEL[status].toLowerCase()}</span>}</h2>
              <p className="mt-1 text-[13px] text-slate-500">Brands asking for a free trial. Call them back, then approve or decline.</p>
            </div>
            <div role="group" aria-label="Request status" className="flex flex-wrap gap-1.5">
              {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
                <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)} className={`rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${status === s ? "bg-[#0A0F24] text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{STATUS_LABEL[s]}</button>
              ))}
            </div>
          </div>
          {list.isPending && <LoadingBlock lines={4} />}
          {list.isError && <ErrorState body={list.error instanceof Error ? list.error.message : undefined} onRetry={() => void list.refetch()} />}
          {list.data && reqs.length === 0 && <Empty title={`No ${STATUS_LABEL[status].toLowerCase()} requests`} body="Requests from the website's free-trial form appear here." />}
          <div className="space-y-4">
            {reqs.map((r) => (
              <article key={r.id} className="rounded-2xl border border-slate-200/90 p-5">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0A0F24] text-[13px] font-bold text-white">{initials(r.businessName)}</span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><h3 className="text-[15px] font-bold text-slate-900">{r.businessName}</h3><span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-600">{STATUS_LABEL[r.status]}</span></div>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-slate-600"><User className="h-3.5 w-3.5 text-slate-400" />{r.contactName}
                        {r.email && <> · <a href={`mailto:${r.email}`} className="hover:underline">{r.email}</a></>}
                        {r.phone && <> · <a href={`tel:${r.phone.replace(/[\s()-]/g, "")}`} className="hover:underline">{r.phone}</a></>}
                      </p>
                    </div>
                  </div>
                  <dl className="flex shrink-0 divide-x divide-slate-200 rounded-xl border border-slate-200 text-[12px]">
                    <div className="px-4 py-2.5"><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Call back</dt><dd className="mt-0.5 font-bold text-slate-900">{WINDOW_LABEL[r.callbackWindow]}</dd></div>
                    <div className="px-4 py-2.5"><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{r.contactedAt ? "Called" : "Received"}</dt><dd className="mt-0.5 font-bold text-[#00687a]">{formatTrialDate(r.contactedAt ?? r.createdAt)}</dd></div>
                  </dl>
                </div>
                {r.useCase && <p className="mt-4 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[12.5px] text-slate-700"><FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><span><span className="font-semibold text-slate-900">What they need: </span><span className="italic">“{r.useCase}”</span></span></p>}
                {r.decidedAt && <p className="mt-3 text-[12px] text-slate-500">{STATUS_LABEL[r.status]} by {r.decidedBy} on {formatTrialDate(r.decidedAt)}{r.decisionNote ? `: ${r.decisionNote}` : ""}</p>}
                <div className="mt-4 flex flex-col justify-between gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
                  <span className="flex items-center gap-1.5 text-[12px] text-slate-500"><Clock className="h-3.5 w-3.5" />Request received: {formatTrialDate(r.createdAt)} · Status: <span className="font-semibold text-slate-700">{STATUS_LABEL[r.status]}</span></span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setForm(r)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50"><FileText className="h-4 w-4" />Open form</button>
                    {r.workspaceId && <button type="button" onClick={() => setAccount(r)} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50">Open account</button>}
                    {(r.status === "new" || r.status === "contacted") && (
                      <>
                        {!r.email && <input aria-label="Account email" placeholder="Email they signed up with" value={emails[r.id] ?? ""} onChange={(e) => setEmails((p) => ({ ...p, [r.id]: e.target.value }))} className="min-w-52 rounded-xl border border-slate-200 px-3 py-2 text-[12.5px] focus:border-cyan-600 focus:outline-none" />}
                        {r.status === "new" && <button type="button" onClick={() => contacted.mutate(r.id, { onError: (e) => toast.error("Couldn't update", e instanceof Error ? e.message : undefined) })} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50">Mark as called</button>}
                        <button type="button" disabled={reject.isPending} onClick={() => reject.mutate({ id: r.id, note: withNote("", "Declined the trial request") }, { onSuccess: () => toast.success("Request declined"), onError: (e) => toast.error("Couldn't decline", e instanceof Error ? e.message : undefined) })} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">Decline</button>
                        <button type="button" disabled={approve.isPending} onClick={() => void onApprove(r)} className="inline-flex items-center gap-1.5 rounded-xl bg-[#00687a] px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-[#005566] disabled:opacity-50"><CheckCircle2 className="h-4 w-4" />Approve {days} trial</button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {form && (
        <Drawer eyebrow="Free trial form" title={form.businessName} sub={`Sent ${formatTrialDate(form.createdAt)}`} onClose={() => setForm(null)}>
          <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {([
              ["Your name", form.contactName || "Not given"],
              ["Business name", form.businessName || "Not given"],
              ["Business email", form.email ?? "Not given"],
              ["Phone", form.phone ?? "Not given"],
              ["Best time to call", WINDOW_LABEL[form.callbackWindow]],
              ["What they would use MUSHIN for", form.useCase ?? "Not given"],
              ["Agreed to be contacted", formatTrialDate(form.consentAt)],
              ["Status", STATUS_LABEL[form.status]],
              ...(form.contactedAt ? [["Called", formatTrialDate(form.contactedAt)]] : []),
              ...(form.decidedAt ? [[`${STATUS_LABEL[form.status]} by`, `${form.decidedBy ?? "Staff"} on ${formatTrialDate(form.decidedAt)}${form.decisionNote ? ` (${form.decisionNote})` : ""}`]] : []),
            ] as [string, string][]).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[150px_1fr] gap-3 px-4 py-3"><dt className="text-[11.5px] font-semibold text-slate-500">{k}</dt><dd className="whitespace-pre-wrap break-words text-[12.5px] text-slate-900">{v}</dd></div>
            ))}
          </dl>
        </Drawer>
      )}

      {owner && tab === "feedback" && (
        <section aria-label="Trial feedback" className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
          <h2 className="text-[17px] font-bold text-slate-900">Trial feedback</h2>
          <p className="text-[13px] text-slate-500">Answers from trial accounts, newest first. Only real customer answers are stored here.</p>
          {feedback.isPending && <LoadingBlock lines={4} />}
          {feedback.isError && <ErrorState body={feedback.error instanceof Error ? feedback.error.message : undefined} onRetry={() => void feedback.refetch()} />}
          {feedback.data?.feedback.length === 0 && <Empty title="No feedback yet" body="Answers from trial accounts appear here." />}
          {feedback.data?.feedback.map((f) => (
            <div key={f.id} className="rounded-2xl border border-slate-200/90 p-5 text-[12.5px] text-slate-700">
              <div className="flex justify-between"><span className="text-[14px] font-bold text-slate-900">{f.workspaceName}</span><span className="text-slate-400">{formatTrialDate(f.createdAt)}</span></div>
              <p className="mt-1">Search {f.searchQuality ?? "–"}/5 · Contacts {f.contactAccuracy ?? "–"}/5 · Ease {f.easeOfUse ?? "–"}/5 · Saved time: {f.savedTime ?? "–"} · Would pay: {f.wouldPay ?? "–"} · Plan: {f.preferredPlan ?? "–"}</p>
              {f.missingFeatures && <p className="mt-1">Missing: {f.missingFeatures}</p>}
              {f.comments && <p className="mt-1">{f.comments}</p>}
            </div>
          ))}
        </section>
      )}

      {owner && <HelpDeskStats />}
      {account?.workspaceId && (
        <AccountDrawer
          key={account.workspaceId}
          role={role}
          onClose={() => setAccount(null)}
          workspace={{ id: account.workspaceId, name: account.businessName, ownerEmail: account.email ?? "", ownerAvatarUrl: null, createdAt: account.decidedAt ?? account.createdAt, members: 1, subscriptionStatus: null, jobs30d: 0, openTickets: 0 }}
        />
      )}
    </div>
  );
}

const mins = (m: number | null) => (m === null ? "—" : m < 60 ? `${Math.round(m)}m` : `${Math.floor(m / 60)}h ${Math.round(m % 60)}m`);

/** Help desk stats (owner design, 25 Nov), from the support performance read: real tickets only, no ratings invented. */
function HelpDeskStats() {
  const perf = useQuery({ queryKey: ["admin", "usage", "perf", "30"], queryFn: () => adminRequest("/admin/v1/support/performance?days=30", supportPerformanceSchema) });
  const people = perf.data?.people ?? [];
  const solved = people.reduce((s, p) => s + p.resolved, 0);
  const avg = (key: "firstResponseMinutes" | "resolutionMinutes") => {
    const xs = people.filter((p) => p[key] !== null && p.resolved > 0);
    const w = xs.reduce((s, p) => s + p.resolved, 0);
    return w ? xs.reduce((s, p) => s + (p[key] ?? 0) * p.resolved, 0) / w : null;
  };
  return (
    <section aria-label="Help desk stats" className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div><h2 className="text-[17px] font-bold text-slate-900">Help desk stats (last 30 days)</h2><p className="mt-1 text-[13px] text-slate-500">Tickets solved, how fast the team first replies and how long a ticket takes to resolve.</p></div>
        {perf.data && <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12px] font-semibold text-slate-700">Open backlog: {perf.data.backlog}</span>}
      </div>
      {perf.isPending ? <LoadingBlock lines={3} /> : perf.isError ? <ErrorState body={perf.error instanceof Error ? perf.error.message : undefined} onRetry={() => void perf.refetch()} /> : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {([["Tickets solved", String(solved), `Open backlog ${perf.data.backlog}`, ShieldCheck], ["Average first reply", mins(avg("firstResponseMinutes")), "From the customer's first message", MessageSquare], ["Average resolution", mins(avg("resolutionMinutes")), `Across ${solved} solved ticket${solved === 1 ? "" : "s"}`, Clock]] as const).map(([label, value, hint, Icon]) => (
              <div key={label} className="flex items-start justify-between rounded-2xl border border-slate-200/80 p-5">
                <div><div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</div><div className="mt-2 text-[26px] font-bold tabular-nums text-slate-900">{value}</div><div className="mt-1 text-[12px] text-slate-500">{hint}</div></div>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500"><Icon className="h-4 w-4" /></span>
              </div>
            ))}
          </div>
          <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200/80">
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/80 px-5 py-3.5"><span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Staff performance leaderboard</span><span className="text-[11.5px] text-slate-500">Ranked by tickets solved</span></div>
            {people.length === 0 ? <p className="p-6 text-center text-[12.5px] text-slate-500">No tickets in the last 30 days.</p> : (
              <table className="w-full min-w-[640px] border-collapse text-left text-[13px] tabular-nums">
                <thead><tr className="border-b border-slate-200/80 text-[10.5px] font-bold uppercase tracking-wider text-slate-500"><th className="px-5 py-3">Staff member</th><th className="px-4 py-3 text-right">Tickets solved</th><th className="px-4 py-3 text-right">Avg first reply</th><th className="px-4 py-3 text-right">Resolution time</th><th className="px-5 py-3 text-right">Active now</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {[...people].sort((a, b) => b.resolved - a.resolved).map((x) => (
                    <tr key={x.staffId ?? "none"}>
                      <td className="px-5 py-3.5"><span className="flex items-center gap-3"><span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0A0F24] text-[11px] font-bold text-white">{initials(x.name)}</span><span className="font-semibold text-slate-900">{x.name}</span></span></td>
                      <td className="px-4 py-3.5 text-right font-bold text-slate-900">{x.resolved}</td>
                      <td className="px-4 py-3.5 text-right font-semibold text-[#00687a]">{mins(x.firstResponseMinutes)}</td>
                      <td className="px-4 py-3.5 text-right text-slate-700">{mins(x.resolutionMinutes)}</td>
                      <td className="px-5 py-3.5 text-right text-slate-700">{x.pending}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}
