import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { approvalSchema, staffTicketDetailSchema, staffTicketListSchema } from "@mushin/contracts";
import type { AdminRole } from "../../admin/AdminAuthContext";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { TicketAttachments } from "../dashboard/TicketAttachments";
import { errText, needsKey, useStepUp } from "./staff-ui";

const STATUS = { open: "Open", in_progress: "In progress", waiting_on_customer: "Waiting on customer", resolved: "Resolved", closed: "Closed" } as const;
type Status = keyof typeof STATUS;
const TONE: Record<Status, string> = { open: "bg-cyan-50 text-cyan-800", in_progress: "bg-indigo-50 text-indigo-700", waiting_on_customer: "bg-amber-50 text-amber-800", resolved: "bg-emerald-50 text-emerald-700", closed: "bg-slate-100 text-slate-600" };
const PRIORITY = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low" } as const;
type Priority = keyof typeof PRIORITY;
const PRIORITY_STYLE: Record<Priority, string> = { urgent: "bg-rose-50 text-rose-700 ring-rose-200", high: "bg-amber-50 text-amber-800 ring-amber-200", medium: "bg-slate-100 text-slate-600 ring-slate-200", low: "bg-white text-slate-500 ring-slate-200" };

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
type Pill = "all" | "urgent" | "open" | "waiting" | "resolved";
const PILLS: { id: Pill; label: string; test: (t: { status: Status; priority: Priority }) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "urgent", label: "Urgent", test: (t) => t.priority === "urgent" && t.status !== "resolved" && t.status !== "closed" },
  { id: "open", label: "Open", test: (t) => t.status === "open" || t.status === "in_progress" },
  { id: "waiting", label: "Waiting", test: (t) => t.status === "waiting_on_customer" },
  { id: "resolved", label: "Resolved", test: (t) => t.status === "resolved" || t.status === "closed" },
];

/**
 * Help Desk (owner design, 29 Nov): the inbox on the left with search and status counts, the open ticket on the right
 * with the conversation, team notes and the reply box. Viewing and replying are audited by the API.
 */
export function SupportQueue({ me, canAssignOthers, role }: { me: string; canAssignOthers: boolean; role: AdminRole }) {
  const [pill, setPill] = useState<Pill>("all");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["admin", "tickets", ""], queryFn: () => adminRequest("/admin/v1/support/tickets", staffTicketListSchema), refetchInterval: 30_000 });
  const all = list.data?.tickets ?? [];
  const term = search.trim().toLowerCase();
  const shown = all.filter((t) => PILLS.find((p) => p.id === pill)?.test(t) && (!term || [t.id, t.subject, t.workspaceName, t.category].some((v) => v.toLowerCase().includes(term))));
  const current = openId ?? shown[0]?.id ?? null;
  const openCount = all.filter((t) => t.status !== "resolved" && t.status !== "closed").length;
  return (
    <div>
      <h1 className="sr-only">Tickets</h1>
      <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 shadow-sm">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-xs font-bold text-cyan-900"><span className="h-2 w-2 rounded-full bg-[#06b6d4]" />Support Inbox</span>
        <span className="text-xs font-semibold tabular-nums text-slate-700">{openCount} open ticket{openCount === 1 ? "" : "s"}</span>
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm lg:col-span-5">
          <div className="space-y-3 border-b border-slate-200 bg-slate-50/50 p-3.5">
            <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search tickets" placeholder="Search ticket, account or subject…" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500" />
            <div role="group" aria-label="Filter tickets" className="flex flex-wrap items-center gap-1.5">
              {PILLS.map((p) => (
                <button key={p.id} type="button" aria-pressed={pill === p.id} onClick={() => { setPill(p.id); setOpenId(null); }} className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${pill === p.id ? "bg-[#131b2e] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"}`}>
                  {p.label} ({all.filter(p.test).length})
                </button>
              ))}
            </div>
          </div>
          {list.isPending ? <div className="p-4"><LoadingBlock lines={4} /></div> : list.isError ? <div className="p-4"><ErrorState body={errText(list.error)} onRetry={() => void list.refetch()} /></div> : shown.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No tickets here.</p> : (
            <ul className="max-h-[740px] divide-y divide-slate-100 overflow-y-auto">
              {shown.map((t) => {
                const on = current === t.id;
                const done = t.status === "resolved" || t.status === "closed";
                return (
                  <li key={t.id}>
                    <button type="button" onClick={() => setOpenId(t.id)} aria-current={on} className={`block w-full space-y-1.5 border-l-[3.5px] p-3.5 text-left transition-colors ${on ? "border-l-cyan-600 bg-cyan-50/70" : "border-l-transparent hover:bg-slate-50"}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-slate-900">#{t.id.slice(0, 8)}</span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${done ? "border-emerald-200 bg-emerald-100 text-emerald-800" : t.priority === "urgent" ? "border-rose-200 bg-rose-100 text-rose-800" : t.priority === "high" ? "border-amber-200 bg-amber-100 text-amber-800" : "border-slate-200 bg-slate-100 text-slate-700"}`}>{done ? STATUS[t.status] : PRIORITY[t.priority]}</span>
                        </span>
                        <span className="text-[11px] font-medium text-slate-500">{ago(t.lastMessageAt)}</span>
                      </div>
                      <div className="text-xs font-semibold text-slate-900">{t.workspaceName} <span className="font-normal text-slate-500">· {t.category}</span></div>
                      <div className="line-clamp-1 text-[12px] font-medium text-slate-800">{t.subject}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="font-medium text-cyan-800">{done ? "Completed" : t.status === "waiting_on_customer" ? "Waiting on customer" : t.lastAuthor === "customer" ? "Needs a reply" : "Replied"}</span>
                        <span>{t.assignedStaffName ? (t.assignedStaffId === me ? "Yours" : t.assignedStaffName) : "Unassigned"} · {t.messages} msg</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="lg:col-span-7">{current ? <TicketPanel key={current} id={current} me={me} canAssignOthers={canAssignOthers} role={role} /> : <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Pick a ticket.</div>}</div>
      </div>
    </div>
  );
}

function TicketPanel({ id, me, canAssignOthers, role }: { id: string; me: string; canAssignOthers: boolean; role: AdminRole }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin", "ticket", id], queryFn: () => adminRequest(`/admin/v1/support/tickets/${id}`, staffTicketDetailSchema), refetchInterval: 10_000 });
  const update = useMutation({
    mutationFn: (body: { body?: string; status?: Status }) => adminRequest(`/admin/v1/support/tickets/${id}`, staffTicketDetailSchema, { method: "PATCH", body }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["admin"] }),
  });
  const [text, setText] = useState("");
  const [asNote, setAsNote] = useState(false);
  const end = useRef<HTMLLIElement>(null);
  const count = q.data?.messages.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count]);
  /** One click: a reply (optional) and the status it leaves the request in. The customer is notified and emailed (0100). */
  const act = (status: Status, done: string, body?: string) =>
    update.mutate({ ...(body ? { body } : {}), status }, { onSuccess: () => { if (body) setText(""); toast.success(done); }, onError: (err) => toast.error("Couldn't update the request", err instanceof Error ? err.message : undefined) });
  const step = useStepUp();
  const staff = useQuery({ queryKey: ["admin", "assignable"], queryFn: () => adminRequest("/admin/v1/staff/assignable", z.object({ staff: z.array(z.object({ id: z.uuid(), name: z.string() })) })), enabled: canAssignOthers });
  const assign = async (assigneeId: string | null) => {
    const run = () => adminRequest(`/admin/v1/support/tickets/${id}/assignee`, staffTicketDetailSchema, { method: "PUT", body: { assigneeId } });
    try {
      await run();
    } catch (err) {
      if (needsKey(err) && (await step.confirm())) await run();
      else throw err;
    }
    void qc.invalidateQueries({ queryKey: ["admin"] });
  };
  const setPriority = async (priority: Priority) => {
    try {
      await adminRequest(`/admin/v1/support/tickets/${id}/priority`, staffTicketDetailSchema, { method: "PUT", body: { priority } });
      toast.success(`Priority set to ${PRIORITY[priority].toLowerCase()}`);
      void qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (err) {
      toast.error("Couldn't change the priority", errText(err));
    }
  };
  const addNote = useMutation({
    mutationFn: () => adminRequest(`/admin/v1/support/tickets/${id}/notes`, staffTicketDetailSchema, { method: "POST", body: { body: text.trim() } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin", "ticket", id] }); toast.success("Internal note added"); },
    onError: (err) => toast.error("Couldn't add the note", errText(err)),
  });
  const [credits, setCredits] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [granting, setGranting] = useState(false);
  const amount = Number(credits);
  const creditOk = Number.isInteger(amount) && amount >= 1 && amount <= 100_000 && creditReason.trim().length >= 12;
  /**
   * Credits for this ticket's customer (owner directive 2026-11-03): a Super Admin's grant is approved in the same click
   * (0071); an Admin's goes to Approvals for a second person. Either way an internal note records it on the ticket.
   */
  const grantCredits = async (workspaceId: string) => {
    const withKey = async <T,>(run: () => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (err) {
        if (needsKey(err) && (await step.confirm())) return run();
        throw err;
      }
    };
    setGranting(true);
    try {
      const reason = creditReason.trim();
      const req = await withKey(() => adminRequest("/admin/v1/approvals", approvalSchema, { method: "POST", body: { action: "credits.grant", payload: { workspaceId, amount, expiresInDays: 90 }, reason } }));
      const done = role === "super_admin" ? await withKey(() => adminRequest(`/admin/v1/approvals/${req.id}/decision`, approvalSchema, { method: "POST", body: { decision: "approve", note: `Support ticket ${id}` } })) : req;
      const added = done.status === "executed";
      await adminRequest(`/admin/v1/support/tickets/${id}/notes`, staffTicketDetailSchema, { method: "POST", body: { body: added ? `Added ${amount} credits (valid 90 days): ${reason}` : `Requested ${amount} credits for approval: ${reason}` } });
      if (added) toast.success(`Added ${amount} credits`, "They are available to the customer now and expire in 90 days.");
      else if (done.status === "failed") toast.error("Couldn't add the credits", typeof done.result?.["error"] === "string" ? done.result["error"] : undefined);
      setCredits("");
      setCreditReason("");
      void qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (err) {
      toast.error("Couldn't add the credits", errText(err));
    } finally {
      setGranting(false);
    }
  };
  if (q.isPending) return <LoadingBlock lines={5} />;
  if (q.isError) return <ErrorState body={q.error instanceof Error ? q.error.message : undefined} onRetry={() => void q.refetch()} />;
  const t = q.data;
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const send = (resolve: boolean) => {
    const body = text.trim();
    if (!body) return;
    if (asNote) {
      addNote.mutate(undefined, { onSuccess: () => setText("") });
      return;
    }
    act(resolve ? "resolved" : "waiting_on_customer", resolve ? "Reply sent and request resolved" : "Reply sent; the customer was notified", body);
  };
  const setStatus = (v: Status) => act(v, v === "resolved" ? "Marked resolved; the customer was told" : v === "closed" ? "Request closed; the customer was told" : `Status set to ${STATUS[v].toLowerCase()}`);
  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm" aria-label={t.subject}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded bg-[#131b2e] px-2.5 py-1 font-mono text-xs font-bold text-white">#{t.id.slice(0, 8)}</span>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${TONE[t.status]}`}>{STATUS[t.status]}</span>
        </div>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">Status
          <select value={t.status} disabled={update.isPending} onChange={(e) => setStatus(e.target.value as Status)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-500">
            {(Object.keys(STATUS) as Status[]).map((k) => <option key={k} value={k}>{STATUS[k]}</option>)}
          </select>
        </label>
      </div>
      <div className="border-b border-slate-200 p-5">
        <h2 className="text-lg font-bold leading-snug tracking-tight text-slate-900">{t.subject}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
          <span>Account: <strong className="font-semibold text-cyan-800">{t.workspaceName}</strong></span><span>•</span><span>{t.category}</span><span>•</span><span>Opened {when(t.createdAt)}</span>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
          <label className="text-[11.5px] font-semibold text-slate-600">Priority <select value={t.priority} onChange={(e) => void setPriority(e.target.value as Priority)} className="ml-1 rounded-md border border-slate-200 px-1.5 py-0.5 text-[11.5px] font-semibold text-slate-900">{Object.entries(PRIORITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <span className="text-[11.5px]">Assigned: {t.assignedStaffName ?? "nobody"}</span>
          {t.assignedStaffId !== me && <button type="button" onClick={() => void assign(me).catch((err: unknown) => toast.error("Could not take the ticket", errText(err)))} className="btn btn-outline btn-sm">Take it</button>}
          {canAssignOthers && staff.data && (
            <label className="text-[11.5px] font-semibold text-slate-600">Assign to <select value={t.assignedStaffId ?? ""} onChange={(e) => void assign(e.target.value || null).catch((err: unknown) => toast.error("Could not assign the ticket", errText(err)))} className="ml-1 rounded-md border border-slate-200 px-1.5 py-0.5 text-[11.5px] font-semibold text-slate-900"><option value="">Nobody</option>{staff.data.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          )}
        </div>
      </div>
      <ol className="max-h-[440px] space-y-4 overflow-y-auto bg-slate-50/40 p-5" aria-live="polite">
        {t.messages.map((m) =>
          m.authorKind === "internal" ? (
            <li key={m.id} className="pl-4 sm:pl-8">
              <div className="rounded-xl border border-amber-200/90 bg-amber-50/90 p-3.5">
                <div className="mb-1 flex items-center justify-between gap-2"><span className="text-xs font-bold uppercase tracking-wide text-amber-900">Team note (only staff see it)</span><span className="text-[10.5px] font-medium text-amber-800">{m.authorName} · {when(m.createdAt)}</span></div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-amber-900">{m.body}</p>
              </div>
            </li>
          ) : (
            <li key={m.id} className="flex items-start gap-3">
              <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${m.authorKind === "staff" ? "bg-[#131b2e] text-cyan-300 ring-2 ring-slate-200" : "bg-[#131b2e] text-white"}`}>{(m.authorName.trim()[0] ?? "?").toUpperCase()}</span>
              <div className={`flex-1 rounded-xl p-4 ${m.authorKind === "staff" ? "bg-[#131b2e] text-white shadow-sm" : "border border-slate-200 bg-white"}`}>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2"><span className={`text-[13px] font-bold ${m.authorKind === "staff" ? "text-white" : "text-slate-900"}`}>{m.authorName}</span>{m.authorKind === "staff" && <span className="rounded bg-cyan-400 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-slate-950">MUSHIN</span>}</span>
                  <span className={`text-[11px] ${m.authorKind === "staff" ? "text-slate-300" : "text-slate-500"}`}>{when(m.createdAt)}</span>
                </div>
                <p className={`whitespace-pre-wrap text-[13px] leading-relaxed ${m.authorKind === "staff" ? "text-slate-100" : "text-slate-800"}`}>{m.body}</p>
              </div>
            </li>
          ),
        )}
        <li ref={end} aria-hidden className="h-px" />
      </ol>
      <div className="border-t border-slate-100 p-3">
        <TicketAttachments base={`/admin/v1/support/tickets/${id}/attachments`} request={adminRequest} canUpload queryKey={["admin", "ticket-attachments", id]} />
      </div>
      {role === "super_admin" && (
        <form className="flex flex-wrap items-center gap-2 border-t border-slate-100 p-3 text-xs" aria-label="Credits for this customer" onSubmit={(e) => { e.preventDefault(); if (creditOk && !granting) void grantCredits(t.workspaceId); }}>
          <span className="font-semibold text-slate-700">Credits</span>
          <input value={credits} onChange={(e) => setCredits(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} inputMode="numeric" aria-label="Credits to add" placeholder="Amount" className="w-24 rounded-md border border-slate-200 px-2 py-1.5" />
          <input value={creditReason} onChange={(e) => setCreditReason(e.target.value)} maxLength={1000} aria-label="Reason for the credits" placeholder="Reason, e.g. refund for a failed search (12+ characters)" className="min-w-[220px] flex-1 rounded-md border border-slate-200 px-2 py-1.5" />
          <button type="submit" disabled={!creditOk || granting} className="btn btn-primary btn-sm">{granting ? "Working…" : "Add credits"}</button>
        </form>
      )}
      <form className="space-y-3 border-t border-slate-200 bg-white p-4 sm:p-5" onSubmit={(e) => { e.preventDefault(); send(false); }}>
        <textarea rows={3} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(false); } }} aria-label={asNote ? "Team note" : "Reply to the customer"} placeholder={asNote ? "Team note for staff (the customer never sees it)…" : `Write a reply to ${t.workspaceName}…`} className={`w-full rounded-xl border px-3.5 py-2.5 text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${asNote ? "border-amber-300 bg-amber-50/50 focus:ring-amber-400" : "border-slate-200 bg-slate-50 focus:bg-white focus:ring-cyan-500"}`} />
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={asNote} onChange={(e) => setAsNote(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />Team note (only staff see it)</label>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            {!asNote && <button type="button" disabled={!text.trim() || update.isPending} onClick={() => send(true)} className="btn btn-success btn-sm">Send and resolve</button>}
            <button type="submit" disabled={!text.trim() || update.isPending || addNote.isPending} className="inline-flex items-center gap-1.5 rounded-xl bg-[#131b2e] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50">{asNote ? "Add note" : update.isPending ? "Sending…" : "Send reply"}</button>
          </div>
        </div>
      </form>
    </section>
  );
}
