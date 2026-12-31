import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { inboxDetailSchema, inboxListSchema, type InboxMetadata } from "@mushin/contracts";

type InboxList = z.infer<typeof inboxListSchema>;
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Badge, Card, Empty, PageHeader, Pills, errText, fmtWhen } from "./kit";

type Filter = "unread" | "all";

function MessageCard({ message, canReadContent, canReply, onRead }: { message: InboxMetadata; canReadContent: boolean; canReply: boolean; onRead: (id: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const detail = useQuery({ queryKey: ["admin", "inbox-message", message.id], queryFn: () => adminRequest(`/admin/v1/inbox/${message.id}`, inboxDetailSchema), enabled: expanded && canReadContent });

  async function sendReply(e: React.FormEvent) {
    e.preventDefault();
    const text = reply.trim();
    if (!text) return;
    setSending(true);
    try {
      await adminRequest(`/admin/v1/inbox/${message.id}/reply`, z.object({ sent: z.literal(true) }), { method: "POST", body: { message: text } });
      setReply("");
      toast.success("Reply sent");
      await qc.invalidateQueries({ queryKey: ["admin", "inbox"] });
    } catch (err) {
      toast.error("Couldn't send the reply", errText(err));
    } finally {
      setSending(false);
    }
  }

  const content = detail.data?.message;
  return (
    <Card className={!message.read ? "border-cyan-200 bg-cyan-50/20" : ""}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-sm font-bold text-slate-900">{message.creatorName ?? "Creator message"}</h2>
            {!message.read && <Badge tone="cyan">New</Badge>}
            {message.kind === "rate_reply" && <Badge tone="indigo">Rate reply</Badge>}
            {message.kind === "catalogue_reply" && <Badge tone="indigo">Catalogue reply</Badge>}
          </div>
          <p className="mt-1 text-xs text-slate-500">{message.direction === "in" ? "Incoming" : "Sent reply"} · {message.kind.replace(/_/g, " ")}</p>
        </div>
        <div className="flex items-center gap-2">
          <time className="text-[11px] text-slate-500">{fmtWhen(message.receivedAt)}</time>
          {!message.read && <button type="button" onClick={() => onRead(message.id)} className="btn btn-secondary btn-sm">Mark read</button>}
        </div>
      </div>
      <div className="mt-3">
        {canReadContent ? <button type="button" onClick={() => setExpanded((x) => !x)} className="text-xs font-semibold text-cyan-800 underline">{expanded ? "Close message" : "Open message"}</button> : <p className="text-xs text-slate-500">Message contents are restricted to the designated CEO account.</p>}
      </div>
      {expanded && canReadContent && (detail.isLoading ? <p className="mt-3 text-xs text-slate-500">Loading message…</p> : detail.isError ? <p role="alert" className="mt-3 text-xs text-rose-700">{errText(detail.error)}</p> : content ? <>
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="break-words text-xs font-semibold text-slate-700">{content.subject || "(no subject)"}</p>
          <p className="mt-1 break-all text-xs text-slate-500">{content.fromName ? `${content.fromName} · ` : ""}{content.address}</p>
          {content.creatorName && <p className="mt-1 text-xs text-slate-500">Creator record: {content.creatorName}{content.ratePerVideoPkr != null ? ` · Rs ${content.ratePerVideoPkr.toLocaleString("en-PK")} per video` : ""}</p>}
          <p className="mt-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-800">{content.body || "(empty message)"}</p>
        </div>
      </> : null)}
      {expanded && content?.direction === "in" && canReadContent && canReply && (
        <form className="mt-4 space-y-2" onSubmit={(e) => void sendReply(e)}>
          <label className="block text-xs font-semibold text-slate-700" htmlFor={`reply-${message.id}`}>Reply from MUSHIN</label>
          <textarea id={`reply-${message.id}`} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={5000} rows={3} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none" placeholder="Write a reply…" />
          <div className="flex justify-end"><button type="submit" disabled={sending || !reply.trim()} className="btn btn-primary btn-sm">{sending ? "Sending…" : "Send reply"}</button></div>
        </form>
      )}
    </Card>
  );
}

/** Staff view of mail creators send to MUSHIN. Brand Approach conversations stay private to each brand. */
/** Whether MUSHIN could read the mailbox just now (owner, 31 Dec), so missing mail has a visible reason. */
function MailboxLine({ status }: { status: InboxList["mailbox"] | null }) {
  if (!status) return null;
  const at = status.readAt ? new Date(status.readAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
  if (status.ok) {
    return <p role="status" data-testid="mailbox-status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">Mailbox read at {at}{status.filed ? ` · ${status.filed} new email${status.filed === 1 ? "" : "s"} added` : " · nothing new"}.</p>;
  }
  return <p role="alert" data-testid="mailbox-status" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">{status.problem ?? "The mailbox could not be read."}{at ? ` (tried at ${at})` : ""}</p>;
}

export function StaffInboxPage({ canReply }: { canReply: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("unread");
  const list = useQuery({ queryKey: ["admin", "inbox"], queryFn: () => adminRequest("/admin/v1/inbox", inboxListSchema), refetchInterval: 60_000 });

  async function markRead(id: string) {
    try {
      await adminRequest(`/admin/v1/inbox/${id}/read`, z.object({ ok: z.literal(true) }), { method: "POST" });
      await qc.invalidateQueries({ queryKey: ["admin", "inbox"] });
    } catch (err) {
      toast.error("Couldn't mark the message read", errText(err));
    }
  }

  if (list.isLoading) return <LoadingBlock />;
  if (list.isError) return <ErrorState title="Couldn't load the staff inbox" body={errText(list.error) ?? ""} onRetry={() => void list.refetch()} />;
  const messages = list.data?.messages ?? [];
  const canReadContent = list.data?.canReadContent ?? false;
  const unread = messages.filter((m) => !m.read).length;
  const shown = filter === "unread" ? messages.filter((m) => !m.read) : messages;
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Team & Logs" title="Creator Inbox" sub="Mail sent to MUSHIN’s creator mailbox. Brand campaign conversations remain private in Outreach." />
      <MailboxLine status={list.data?.mailbox ?? null} />
      <Card><Pills<Filter> value={filter} onChange={setFilter} label="Inbox messages" options={[{ id: "unread", label: `Unread (${unread})` }, { id: "all", label: `All (${messages.length})` }]} /></Card>
      {shown.length ? <div className="space-y-3">{shown.map((m) => <MessageCard key={m.id} message={m} canReadContent={canReadContent} canReply={canReply} onRead={(id) => void markRead(id)} />)}</div> : <Empty title={filter === "unread" ? "No unread messages" : "The inbox is empty"} body="New messages are checked when this page opens and once a minute while it is open." />}
    </div>
  );
}
