import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { staffAuditListSchema } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { errText } from "./kit";

export type Event = ReturnType<typeof staffAuditListSchema.parse>["events"][number];
type Cat = "all" | "credits" | "staff" | "sessions" | "moderation" | "support";
const CATS: { id: Cat; label: string; test: (a: string) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "credits", label: "Credits & plans", test: (a) => a.startsWith("billing.") || a.startsWith("credits.") || a.startsWith("ops.account") },
  { id: "staff", label: "Staff team", test: (a) => a.startsWith("staff.created") || a.startsWith("staff.password.reset") || a.startsWith("staff.role") || a.startsWith("staff.suspend") || a.startsWith("approvals.") },
  { id: "sessions", label: "Sign-ins & security", test: (a) => a.startsWith("staff.login") || a.startsWith("staff.logout") || a.startsWith("staff.session") || a.startsWith("staff.two_factor") || a.startsWith("staff.webauthn") || a.startsWith("staff.super_admin") },
  { id: "moderation", label: "Creators & scans", test: (a) => a.startsWith("catalogue.") || a.startsWith("creators.") || a.startsWith("ops.job") },
  { id: "support", label: "Customers & tickets", test: (a) => a.startsWith("support.") || a.startsWith("trials.") || a.startsWith("ops.workspaces") || a.startsWith("feedback.") },
];

/** Plain words for each recorded action; anything not listed is shown readable rather than hidden. */
const TEXT: Record<string, string> = {
  "staff.login.succeeded": "Signed in",
  "staff.login.failed": "Failed sign-in attempt",
  "staff.logout": "Signed out",
  "staff.session.reuse_detected": "Old sign-in token reused (session ended)",
  "staff.two_factor.enabled": "Turned on two-factor sign-in",
  "staff.two_factor.disabled": "Turned off two-factor sign-in",
  "staff.two_factor.setup_started": "Started two-factor setup",
  "staff.webauthn.registered": "Added a passkey",
  "staff.webauthn.revoked": "Removed a passkey",
  "staff.webauthn.step_up": "Confirmed with a passkey",
  "staff.webauthn.failed": "Passkey check failed",
  "staff.webauthn.enrolment_code_issued": "Issued a passkey enrolment code",
  "staff.super_admin.bootstrapped": "CEO account created",
  "staff.created": "Added a staff member",
  "staff.password.reset": "Reset a staff member's password",
  "approvals.requested": "Asked for a change",
  "approvals.approved": "Approved a change",
  "approvals.rejected": "Rejected a change",
  "approvals.executed": "Carried out a change",
  "billing.plan_terms.changed": "Changed a plan's price or credits",
  "billing.action_cost.changed": "Changed what an action costs",
  "ops.account.viewed": "Opened a customer account",
  "ops.account.suspended": "Suspended a customer account",
  "ops.account.restored": "Restored a customer account",
  "ops.workspaces.searched": "Searched customer accounts",
  "ops.job.cancel_requested": "Stopped a scan",
  "ops.job.retried": "Retried a scan",
  "catalogue.creator_edited": "Edited a creator",
  "catalogue.creator_hidden": "Hid a creator from customers",
  "catalogue.creator_unhidden": "Showed a creator to customers again",
  "catalogue.creator_trashed": "Moved a creator to Trash",
  "catalogue.creator_banned": "Banned a creator",
  "catalogue.creator_restored": "Restored a creator from Trash",
  "catalogue.country_set": "Set a creator's country",
  "catalogue.minor_cleared": "Cleared a possible-minor flag",
  "catalogue.organisation_cleared": "Marked a brand page as a person",
  "catalogue.contact_added": "Added a creator contact",
  "catalogue.contact_verified": "Marked a creator contact right",
  "catalogue.contact_marked_wrong": "Marked a creator contact wrong",
  "creators.removal.approved": "Approved a data removal",
  "creators.removal.rejected": "Rejected a data removal",
  "creators.removal.staff_removed": "Erased a creator",
  "support.ticket.updated": "Replied to or updated a ticket",
  "support.ticket.noted": "Added a team note to a ticket",
  "support.ticket.assigned": "Assigned a ticket",
  "support.ticket.priority_set": "Changed a ticket's priority",
  "support.attachment.downloaded": "Opened a ticket attachment",
  "support.access.requested": "Asked a customer for access",
  "support.access.viewed": "Viewed a customer's account with consent",
  "support.access.ended": "Ended customer access",
  "trials.approved": "Approved a trial",
  "trials.rejected": "Rejected a trial",
  "trials.contacted": "Contacted a trial applicant",
  "catalogue.flag_resolve": "Marked a reported profile fixed",
  "catalogue.flag_dismiss": "Dismissed a report on a creator",
  "catalogue.flag_exclude": "Hid a reported creator from search",
  "credits.grant": "Added credits to an account",
  "staff.role.change": "Changed a staff member's role",
  "staff.suspend": "Revoked a staff member's access",
  "ops.provider.paused": "Paused an API",
  "ops.provider.resumed": "Resumed an API",
  "ops.alerts.test_sent": "Sent a test alert",
  "emails.test_sent": "Sent themselves a test email",
};
export const words = (e: Event) => {
  const base = TEXT[e.action] ?? e.action.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  const m = e.metadata;
  const type = typeof m["type"] === "string" ? ` (${String(m["type"]).replace(/[._]/g, " ")})` : "";
  const amount = typeof m["amount"] === "number" ? ` · ${m["amount"]} credits` : "";
  return `${base}${e.action.startsWith("approvals.") ? type : ""}${amount}`;
};
export const target = (e: Event) => {
  const m = e.metadata;
  const name = ["workspaceName", "displayName", "email", "name"].map((k) => m[k]).find((v) => typeof v === "string") as string | undefined;
  if (name) return name;
  if (e.workspaceId) return `Account ${e.workspaceId.slice(0, 8)}`;
  if (typeof m["creatorId"] === "string") return `Creator ${String(m["creatorId"]).slice(0, 8)}`;
  if (e.targetId) return `${e.targetType ?? "Item"} ${e.targetId.slice(0, 8)}`;
  return "—";
};
/** The console page each action belongs to (owner, 30 Nov: "what it did on each page"). */
export function pageOf(action: string): string {
  if (/^staff\.(login|logout|session|two_factor|webauthn|super_admin)/.test(action)) return "Sign-in & Settings";
  if (/^(staff\.(created|role|suspend|revoked|restored)|approvals\.)/.test(action)) return "Staff Team";
  if (action.startsWith("billing.")) return "Subscriptions";
  if (/^(credits\.|ops\.account|ops\.workspaces|support\.access)/.test(action)) return "Users";
  if (action.startsWith("ops.job")) return "Live Scans";
  if (action.startsWith("ops.provider") || action.startsWith("ops.alerts")) return "Overview";
  if (action.startsWith("catalogue.flag")) return "Reported Profiles";
  if (action.startsWith("catalogue.") || action.startsWith("creators.")) return "Creator Checks";
  if (action.startsWith("support.")) return "Tickets";
  if (action.startsWith("trials.")) return "Trials";
  if (action.startsWith("feedback.")) return "Stats & Usage";
  return "Console";
}
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/**
 * Activity Log (owner design, 29 Nov): every staff action and sign-in in plain words, newest first, with a search, a
 * category filter and a CSV download. The history is append-only; nothing here can change it.
 */
export function ActivityLogPage({ meName }: { meName?: string } = {}) {
  const [before, setBefore] = useState<string | null>(null);
  const [cat, setCat] = useState<Cat>("all");
  const [search, setSearch] = useState("");
  // Owner, 30 Nov: the log opens on the CEO's own actions; "Everyone" and each staff member are one pick away.
  const [who, setWho] = useState<string>(meName ? "me" : "all");
  const q = useQuery({ queryKey: ["admin", "audit-search", before], queryFn: () => adminRequest(`/admin/v1/audit/search?limit=100${before ? `&before=${encodeURIComponent(before)}` : ""}`, staffAuditListSchema) });
  const events = q.data?.events ?? [];
  const term = search.trim().toLowerCase();
  const test = CATS.find((c) => c.id === cat)?.test ?? (() => true);
  const people = [...new Set(events.map((e) => e.staffName).filter((n): n is string => !!n))].sort();
  const byWho = (e: Event) => who === "all" || (who === "me" ? e.staffName === meName : e.staffName === who);
  const shown = events.filter((e) => byWho(e) && test(e.action) && (!term || [words(e), e.staffName ?? "", target(e), e.ip ?? "", e.action, pageOf(e.action)].some((v) => v.toLowerCase().includes(term))));
  const day = events.filter((e) => Date.now() - Date.parse(e.createdAt) < 86_400_000).length;
  const csv = () => {
    const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [["When", "What happened", "Page", "Who", "Role", "Target", "IP", "Action code"], ...shown.map((e) => [e.createdAt, words(e), pageOf(e.action), e.staffName ?? "", e.staffRole ?? "", target(e), e.ip ?? "", e.action])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "mushin-activity-log.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
        <div>
          <span className="flex items-center gap-2 text-[10px] font-semibold uppercase text-[#00687a]"><span className="h-2 w-2 rounded-full bg-[#00687a]" />Audit trail</span>
          <h1 className="text-2xl font-semibold text-slate-900">Activity Log</h1>
          <p className="text-[13px] text-slate-600">What you and your team did, on which page, in plain words. Nothing here can be edited.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="rounded-2xl bg-white px-5 py-3 shadow-sm"><div className="text-[10px] font-semibold uppercase text-slate-600">Events (24h)</div><div className="text-xl font-semibold tabular-nums text-slate-900">{q.data ? day : "—"}</div></div>
          <button type="button" onClick={csv} disabled={shown.length === 0} className="flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-[13px] font-medium text-slate-900 shadow-sm hover:bg-slate-50 disabled:opacity-50"><Download className="h-4 w-4 text-slate-600" />Export CSV</button>
        </div>
      </div>
      <div className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search activity" placeholder="Search by action, staff, target or IP…" className="h-10 w-full rounded-xl bg-slate-100 px-3 text-[13px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 lg:max-w-md" />
          <label className="flex items-center gap-2 text-[12px] font-semibold text-slate-600">
            Who
            <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Whose activity" className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-[12.5px] font-semibold text-slate-900">
              {meName && <option value="me">Only me ({meName})</option>}
              <option value="all">Everyone</option>
              {people.filter((n) => n !== meName).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <div role="group" aria-label="Filter activity" className="flex flex-wrap items-center gap-1">
            {CATS.map((c) => <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${cat === c.id ? "bg-[#131b2e] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{c.label}</button>)}
          </div>
        </div>
        {q.isPending ? <LoadingBlock lines={5} /> : q.isError ? <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /> : shown.length === 0 ? <p className="py-7 text-center text-[13px] text-slate-600">No activity matches.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px] text-slate-900">
              <thead><tr className="bg-slate-100 text-[10px] font-semibold uppercase text-slate-600"><th className="rounded-l-xl px-3 py-3">What happened</th><th className="px-3 py-3">Page</th><th className="px-3 py-3">Who did it</th><th className="px-3 py-3">Target</th><th className="px-3 py-3">IP</th><th className="rounded-r-xl px-3 py-3 text-right">When</th></tr></thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-3 py-3"><div>{words(e)}</div>{typeof e.metadata["reason"] === "string" && <div className="mt-0.5 line-clamp-2 text-xs text-slate-600">“{String(e.metadata["reason"])}”</div>}</td>
                    <td className="px-3 py-3"><span className="whitespace-nowrap rounded-full bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-800">{pageOf(e.action)}</span></td>
                    <td className="px-3 py-3"><div className="font-medium">{e.staffName ?? "—"}</div>{e.staffRole && <div className="text-xs text-slate-600">{e.staffRole === "super_admin" ? "CEO" : e.staffRole === "admin" ? "Admin" : "Support"}</div>}</td>
                    <td className="max-w-[16rem] truncate px-3 py-3">{target(e)}</td>
                    <td className="px-3 py-3 text-xs tabular-nums text-slate-600">{e.ip ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-xs tabular-nums text-slate-600">{when(e.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between pt-1 text-xs text-slate-600">
          <span>Showing {shown.length} of {events.length} events{before ? " (older page)" : ""}</span>
          <div className="flex gap-1">
            {before && <button type="button" onClick={() => setBefore(null)} className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold hover:bg-slate-200">Newest</button>}
            {events.length === 100 && <button type="button" onClick={() => setBefore(events.at(-1)?.createdAt ?? null)} className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold text-slate-900 hover:bg-slate-200">Older</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
