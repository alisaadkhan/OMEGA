import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Inbox, MailCheck, MailX, Send } from "lucide-react";
import { staffOutreachListSchema, staffOutreachThreadSchema, type StaffOutreachItem } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Badge, Card, DataTable, Drawer, Empty, Kpi, PageHeader, Pills, SearchInput, errText, fmtNum, fmtWhen } from "./kit";

type Source = "all" | "customer" | "staff";
const PAGE = 25;

function ThreadDrawer({ item, onClose, canReadContent }: { item: StaffOutreachItem; onClose: () => void; canReadContent: boolean }) {
  // Staff emails have one message (kept in the audit log); customer conversations load their full thread (audited).
  const thread = useQuery({
    queryKey: ["admin", "outreach", item.id],
    queryFn: () => adminRequest(`/admin/v1/ops/outreach/${item.id}`, staffOutreachThreadSchema),
    enabled: canReadContent && item.source === "customer",
  });
  const creator = `${item.creatorName ?? "Creator"}${item.creatorHandle ? ` (@${item.creatorHandle.replace(/^@/, "")}${item.creatorPlatform ? `, ${item.creatorPlatform}` : ""})` : ""}`;
  return (
    <Drawer eyebrow={item.source === "staff" ? "Staff email" : "Customer outreach"} title={creator} sub={`Started ${fmtWhen(item.createdAt)}`} onClose={onClose}>
      <dl className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
        {[
          ["Sent by", canReadContent ? `${item.senderName ?? "Unknown"}${item.senderEmail ? ` (${item.senderEmail})` : ""}` : "Restricted"],
          ...(item.workspaceName ? [["Account", item.workspaceName]] : []),
          ...(item.campaignName ? [["Campaign", item.campaignName]] : []),
          ["Subject", canReadContent ? item.subject ?? "No subject" : "Restricted to the designated CEO account"],
          ["Status", item.status],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="break-words text-right font-semibold text-slate-900">{v}</dd></div>
        ))}
      </dl>
      {!canReadContent ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Message contents and sender details are available only to the designated CEO account.</p> : item.source === "staff" ? (
        <div className="whitespace-pre-wrap rounded-2xl border border-slate-200 p-4 text-[13px] text-slate-800">{item.firstMessage ?? "The message was not recorded (sent before 8 Dec)."}</div>
      ) : thread.isPending ? <LoadingBlock lines={3} /> : thread.isError ? <p className="text-rose-700">{errText(thread.error)}</p> : (
        <ol className="space-y-3">
          {thread.data.messages.map((m) => (
            <li key={m.id} className={`rounded-2xl border p-4 ${m.direction === "in" ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200 bg-white"}`}>
              <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="font-bold text-slate-700">{m.direction === "in" ? "Creator replied" : `Sent by ${m.senderName ?? "the customer"}`}</span>
                <span>{fmtWhen(m.createdAt)} · {m.status}</span>
              </div>
              <p className="whitespace-pre-wrap text-[13px] text-slate-800">{m.body}</p>
              {m.failureReason && <p className="mt-2 text-xs font-semibold text-rose-700">Not delivered: {m.failureReason}</p>}
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}

/**
 * Outreach (owner, 8 Dec): which creators were approached, by whom, what was sent and whether they replied. Customer
 * conversations and staff emails to creators, newest activity first. Creators' email addresses are never shown.
 */
export function OutreachPage() {
  const q = useQuery({ queryKey: ["admin", "outreach"], queryFn: () => adminRequest("/admin/v1/ops/outreach", staffOutreachListSchema), refetchInterval: 60_000 });
  const [text, setText] = useState("");
  const [source, setSource] = useState<Source>("all");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<StaffOutreachItem | null>(null);
  if (q.isPending) return <LoadingBlock lines={6} />;
  if (q.isError) return <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} />;
  const items = q.data.items;
  const term = text.trim().toLowerCase();
  const shown = items
    .filter((i) => source === "all" || i.source === source)
    .filter((i) => !term || [i.creatorName, i.creatorHandle, i.workspaceName, i.senderName, i.senderEmail, i.subject].some((v) => v?.toLowerCase().includes(term)));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const at = Math.min(page, pages - 1);
  const sent = items.reduce((s, i) => s + i.sent, 0);
  const failed = items.reduce((s, i) => s + i.failed, 0);
  const replied = items.filter((i) => i.replies > 0).length;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Team & Logs" title="Outreach" sub="Creator outreach activity, with message contents available only to the designated CEO account." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Conversations" value={fmtNum(items.length)} icon={<Inbox className="h-4 w-4" />} />
        <Kpi label="Messages sent" value={fmtNum(sent)} icon={<Send className="h-4 w-4" />} tone="cyan" />
        <Kpi label="Replied" value={fmtNum(replied)} icon={<MailCheck className="h-4 w-4" />} tone="emerald" />
        <Kpi label="Not delivered" value={fmtNum(failed)} icon={<MailX className="h-4 w-4" />} tone={failed ? "rose" : "slate"} />
      </div>
      <Card label="Outreach log">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <SearchInput value={text} onChange={(v) => { setText(v); setPage(0); }} placeholder="Creator, account, sender or subject" label="Search outreach" />
          <Pills label="Sent by" value={source} onChange={(v) => { setSource(v); setPage(0); }} options={[{ id: "all", label: "All" }, { id: "customer", label: "Customers" }, { id: "staff", label: "Staff" }]} />
        </div>
        {shown.length === 0 ? <Empty title="No outreach yet" body="Approaches customers send to creators, and emails staff send from Creator Checks, appear here." /> : (
          <DataTable head={["Creator", "Sent by", "Subject", "Messages", "Last activity", "Status"]} minWidth={880}>
            {shown.slice(at * PAGE, at * PAGE + PAGE).map((i) => (
              <tr key={i.id} onClick={() => setOpen(i)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
                <td className="px-4 py-3"><span className="font-semibold text-slate-900">{i.creatorName ?? "Creator"}</span>{i.creatorHandle && <span className="block text-[11px] text-slate-500">@{i.creatorHandle.replace(/^@/, "")}{i.creatorPlatform ? ` · ${i.creatorPlatform}` : ""}</span>}</td>
                <td className="px-4 py-3 text-slate-600">{i.source === "staff" ? <Badge tone="indigo">Staff</Badge> : i.workspaceName}<span className="block text-[11px] text-slate-500">{q.data.canReadContent ? i.senderName ?? i.senderEmail : "Restricted"}</span></td>
                <td className="max-w-[260px] truncate px-4 py-3 text-slate-700">{q.data.canReadContent ? i.subject ?? "No subject" : "Restricted"}</td>
                <td className="px-4 py-3 tabular-nums text-slate-600">{i.sent} sent{i.replies ? `, ${i.replies} repl${i.replies === 1 ? "y" : "ies"}` : ""}{i.failed ? `, ${i.failed} failed` : ""}</td>
                <td className="px-4 py-3 text-slate-500">{fmtWhen(i.lastAt)}</td>
                <td className="px-4 py-3"><Badge tone={i.replies ? "emerald" : i.failed ? "rose" : "slate"} dot>{i.replies ? "Replied" : i.status}</Badge></td>
              </tr>
            ))}
          </DataTable>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 p-4 text-xs text-slate-500">
            <button type="button" disabled={at === 0} onClick={() => setPage(at - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">Previous</button>
            <span>Page {at + 1} of {pages}</span>
            <button type="button" disabled={at >= pages - 1} onClick={() => setPage(at + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">Next</button>
          </div>
        )}
      </Card>
      {open && <ThreadDrawer item={open} canReadContent={q.data.canReadContent} onClose={() => setOpen(null)} />}
    </div>
  );
}
