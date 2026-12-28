import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "../../lib/modal-focus";
import { useQuery } from "@tanstack/react-query";
import { meResponseSchema } from "@mushin/contracts";
import { useAddToCampaign, useCampaigns, useCreateCampaign } from "../../api/campaigns";
import { apiRequest } from "../../api/client";
import { Mails, MessageSquare, PenSquare, Plus, Send, Trash2, X } from "lucide-react";
import { useApproaches, useApproachThread, useCheckReplies, useDeleteTemplate, useMessageTemplates, useReplyApproach, useSaveTemplate, useStartApproach } from "../../api/approach";
import { useToast } from "../../lib/toast";
import { nextUntitled, requestReachOut, type ComposeTo } from "../../lib/reach-out";
import { ErrorState, LoadingBlock } from "./states";
import { PlatformIcon } from "./PlatformIcon";
import { AttachmentPicker, MessageFiles, useAttachments } from "./ApproachAttachments";
import { FundedOrderAction } from "./CreatorMarketplace";
import { BrandCustomOffers } from "../orders/CustomOffers";
import { canManageDeals } from "../orders/deal-copy";

const when = (iso: string) => new Date(iso).toLocaleString("en-PK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * Approach (owner, 9 Dec): pressing Approach adds the creator to a campaign (one of yours, or a new "Untitled N") and
 * opens that campaign's Messages with a new email to them, like writing in a mailbox. With no campaign yet, "Untitled 1"
 * is made for you. Nothing is charged here; the email is charged by the creator's size when it is sent.
 */
export function ApproachPicker({ creator, onClose }: { creator: ComposeTo; onClose: () => void }) {
  const toast = useToast();
  const dialog = useRef<HTMLDivElement>(null);
  const campaigns = useCampaigns(creator.id);
  const create = useCreateCampaign();
  const add = useAddToCampaign();
  const [busy, setBusy] = useState(false);
  const list = (campaigns.data?.campaigns ?? []).filter((k) => k.archivedAt === null && k.status !== "archived");
  const fresh = nextUntitled((campaigns.data?.campaigns ?? []).map((k) => k.name));
  const go = async (target: { id: string; has: boolean } | "new") => {
    setBusy(true);
    try {
      const campaignId = target === "new" ? (await create.mutateAsync({ name: fresh })).id : target.id;
      if (target === "new" || !target.has) await add.mutateAsync({ id: campaignId, creatorIds: [creator.id] });
      onClose();
      requestReachOut({ campaignId, creatorId: creator.id, compose: creator });
    } catch (e) {
      toast.error("Couldn't open the conversation", e instanceof Error ? e.message : undefined);
      setBusy(false);
    }
  };
  // No campaign yet: make "Untitled 1" and go straight to writing.
  const auto = campaigns.isSuccess && list.length === 0;
  useEffect(() => {
    if (auto && !busy) void go("new");
  }, [auto]);
  // UX-A11Y-01: Escape closes this dialog (not the profile under it), Tab stays inside, focus returns to Approach.
  useModalFocus(dialog, onClose, { escapeEnabled: !busy });
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4" role="presentation" onClick={busy ? undefined : onClose}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Approach ${creator.name}`} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl bg-white shadow-xl focus:outline-none">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-slate-900">Approach {creator.name}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="px-3 py-3 text-[13px]">
          <p className="px-2 pb-2 text-xs text-slate-600">Which campaign is this for?</p>
          {campaigns.isPending || auto ? <LoadingBlock lines={3} /> : campaigns.isError ? <ErrorState onRetry={() => void campaigns.refetch()} /> : (
            <ul className="max-h-72 space-y-0.5 overflow-y-auto">
              {list.map((k) => (
                <li key={k.id}>
                  <button type="button" disabled={busy} onClick={() => void go({ id: k.id, has: k.containsCreator === true })} className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-slate-50 disabled:opacity-60">
                    <span className="truncate font-medium text-slate-900">{k.name}</span>
                    {k.containsCreator && <span className="shrink-0 text-[11px] text-emerald-700">Already in it</span>}
                  </button>
                </li>
              ))}
              <li>
                <button type="button" disabled={busy} onClick={() => void go("new")} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left font-semibold text-cyan-800 hover:bg-cyan-50 disabled:opacity-60">
                  <Plus className="h-4 w-4" />New campaign ({fresh})
                </button>
              </li>
            </ul>
          )}
        </div>
        <div className="border-t border-slate-100 px-5 py-3">
          <p className="mb-2 text-xs text-slate-600">Or skip the email and pay through MUSHIN escrow: MUSHIN holds the money until you approve the work.</p>
          <FundedOrderAction creatorId={creator.id} creatorName={creator.name} />
        </div>
        <p className="border-t border-slate-100 px-5 py-3 text-[11.5px] text-slate-500">Sending costs {creator.cost} credits, only if the email goes out.</p>
      </div>
    </div>
  );
}

/** A new email to a creator, written like in a mailbox (owner, 9 Dec). It becomes the conversation once sent. */
function Compose({ campaignId, to, onSent, onCancel }: { campaignId: string; to: ComposeTo; onSent: (approachId: string) => void; onCancel: () => void }) {
  const toast = useToast();
  const start = useStartApproach();
  const me = useQuery({ queryKey: ["me"], queryFn: () => apiRequest("/v1/me", meResponseSchema) });
  const [message, setMessage] = useState("");
  const att = useAttachments();
  const brand = me.data?.workspace.name ?? "";
  const send = () =>
    start.mutate({ creatorId: to.id, campaignId, message: message.trim(), confirmedCost: to.cost, attachmentIds: att.ids }, {
      onSuccess: (t) => { toast.success(`Sent to ${to.name}`); onSent(t.id); },
      onError: (e) => toast.error("Couldn't send", e instanceof Error ? e.message : undefined),
    });
  return (
    <section aria-label={`New message to ${to.name}`} className="flex max-h-[70vh] flex-col rounded-2xl border border-slate-200 bg-white">
      <div className="space-y-1.5 border-b border-slate-100 px-4 py-3 text-[13px]">
        <div className="flex items-center gap-2"><span className="w-14 text-xs text-slate-500">To</span><span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-900">{to.name}</span></div>
        <div className="flex items-center gap-2"><span className="w-14 text-xs text-slate-500">Subject</span><span className="text-slate-800">{brand || "Your brand"} wants to work with you</span></div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-[12.5px]">
        <TemplateBar message={message} onPick={setMessage} />
        <textarea aria-label="Message" autoFocus value={message} onChange={(e) => setMessage(e.target.value)} rows={9} maxLength={5000} placeholder={`Hi ${to.name}, …`} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[13px] focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-100" />
        <AttachmentPicker att={att} disabled={start.isPending} />
        <p className="text-[11px] text-slate-500">{"{creator_name}"}, {"{brand}"} and {"{campaign}"} are filled in. Email addresses and phone numbers are hidden on both sides.</p>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 p-3">
        <button type="button" onClick={onCancel} className="text-xs text-slate-500 hover:underline">Discard</button>
        <button type="button" onClick={send} disabled={start.isPending || att.busy || message.trim().length < 20} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />{start.isPending ? "Sending…" : `Send · ${to.cost} credits`}</button>
      </div>
    </section>
  );
}

/**
 * A campaign's conversations with creators and their replies (owner, 7 Dec: "every message or email sent will show up in
 * respective campaigns"). campaignId "none" lists older conversations sent before they belonged to a campaign.
 */
export function CampaignMessages({ campaignId, openId = null, embedded = false, roster = [], campaignName = "", composeTo = null }: { campaignId: string; openId?: string | null; embedded?: boolean; roster?: { id: string; name: string; cost?: number | null }[]; campaignName?: string; composeTo?: ComposeTo | null }) {
  const list = useApproaches(campaignId);
  useCheckReplies();
  const [selected, setSelected] = useState<string | null>(openId);
  const [bulkOpen, setBulkOpen] = useState(false);
  // A new email from Approach (owner, 9 Dec); an open conversation with the creator is continued instead.
  const [draft, setDraft] = useState<ComposeTo | null>(composeTo);
  const items = list.data?.approaches ?? [];
  const existing = draft ? items.find((a) => a.creator.id === draft.id && a.status === "open") : undefined;
  const composing = draft !== null && list.isSuccess && !existing;
  const current = existing?.id ?? selected ?? items[0]?.id ?? null;
  return (
    <div className="space-y-4">
      {!embedded && (
        <div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900">Earlier conversations</h2>
          <p className="mt-0.5 text-sm text-slate-600">Sent before conversations belonged to campaigns.</p>
        </div>
      )}
      {embedded && roster.length > 0 && (
        <div className="flex justify-end">
          <button type="button" onClick={() => setBulkOpen(true)} disabled={list.data?.sending === "off"} className="btn btn-primary btn-sm"><Mails className="h-3.5 w-3.5" />Email creators</button>
        </div>
      )}
      {bulkOpen && <BulkApproachDialog campaignId={campaignId} campaignName={campaignName} creators={roster.filter((r) => !items.some((a) => a.creator.id === r.id && a.status === "open"))} onClose={() => setBulkOpen(false)} />}
      {list.data?.sending === "off" && <p role="status" className="rounded-xl bg-amber-50 px-4 py-2.5 text-xs text-amber-900 ring-1 ring-amber-200">Sending emails is not switched on yet, so new messages cannot go out.</p>}
      {list.isPending ? <LoadingBlock lines={5} /> : list.isError ? <ErrorState body={list.error instanceof Error ? list.error.message : undefined} onRetry={() => void list.refetch()} /> : items.length === 0 && !composing ? (
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700"><MessageSquare className="h-6 w-6" /></span>
          <div className="font-semibold text-slate-900">No conversations yet</div>
          <p className="mt-1 max-w-sm text-sm text-slate-600">Open a creator and press Approach, choosing this campaign. Their replies show up here.</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <ul aria-label="Conversations" className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200 bg-white">
            {composing && draft && (
              <li>
                <div aria-current="true" className="flex items-start gap-3 bg-cyan-50/60 p-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-100 text-cyan-800"><PenSquare className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-slate-900">{draft.name}</span>
                    <span className="mt-0.5 block text-xs text-cyan-800">New message</span>
                  </span>
                </div>
              </li>
            )}
            {items.map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => { setDraft(null); setSelected(a.id); }} aria-current={!composing && current === a.id ? "true" : undefined} className={`flex w-full items-start gap-3 p-3.5 text-left transition-colors ${!composing && current === a.id ? "bg-cyan-50/60" : "hover:bg-slate-50"}`}>
                  {a.creator.avatarUrl ? <img src={a.creator.avatarUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{a.creator.name.slice(0, 2).toUpperCase()}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5"><span className="truncate text-[13px] font-semibold text-slate-900">{a.creator.name}</span>{a.creator.platform && (a.creator.platform === "instagram" || a.creator.platform === "tiktok" || a.creator.platform === "youtube") && <PlatformIcon platform={a.creator.platform} className="h-3.5 w-3.5 shrink-0" />}</span>
                    <span className="mt-0.5 block truncate text-xs text-slate-600">{a.lastPreview}</span>
                    <span className="mt-0.5 block text-[10.5px] text-slate-500">{when(a.lastMessageAt)}</span>
                  </span>
                  {a.unreadReplies > 0 && <span className="shrink-0 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{a.unreadReplies}</span>}
                </button>
              </li>
            ))}
          </ul>
          {composing && draft ? <Compose campaignId={campaignId} to={draft} onSent={(id) => { setDraft(null); setSelected(id); }} onCancel={() => setDraft(null)} /> : current ? <Thread id={current} /> : null}
        </div>
      )}
    </div>
  );
}

/** On the Campaigns page: conversations from before 7 Dec that have no campaign; shown only when there are some. */
export function EarlierConversations() {
  const list = useApproaches("none");
  if (!list.data?.approaches.length) return null;
  return <div className="mt-8"><CampaignMessages campaignId="none" /></div>;
}

function Thread({ id }: { id: string }) {
  const toast = useToast();
  const t = useApproachThread(id);
  const reply = useReplyApproach(id);
  const [text, setText] = useState("");
  const att = useAttachments();
  const me = useQuery({ queryKey: ["me"], queryFn: () => apiRequest("/v1/me", meResponseSchema) });
  const role = me.data?.workspace.role;
  if (t.isPending) return <LoadingBlock lines={6} />;
  if (t.isError) return <ErrorState body={t.error instanceof Error ? t.error.message : undefined} onRetry={() => void t.refetch()} />;
  const th = t.data;
  return (
    <section aria-label={`Conversation with ${th.creator.name}`} className="flex max-h-[70vh] flex-col rounded-2xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-3">
        <div className="text-[14px] font-semibold text-slate-900">{th.creator.name}</div>
        <div className="text-xs text-slate-500">{th.subject}</div>
      </div>
      <ol className="flex-1 space-y-3 overflow-y-auto p-4">
        {th.messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] ${m.direction === "out" ? "ml-auto bg-[#0A0F24] text-white" : "bg-slate-100 text-slate-900"}`}>
            <p className="whitespace-pre-wrap break-words">{m.body}</p>
            <MessageFiles files={m.attachments} dark={m.direction === "out"} />
            <p className={`mt-1 text-[10.5px] ${m.direction === "out" ? "text-slate-300" : "text-slate-500"}`}>{m.direction === "out" ? `${m.sentBy ?? "You"} · ` : `${th.creator.name} · `}{when(m.createdAt)}{m.status === "failed" ? " · not sent" : ""}</p>
          </li>
        ))}
      </ol>
      <div className="border-t border-slate-100 px-4 py-3 empty:hidden"><BrandCustomOffers approachId={id} canManage={canManageDeals(role)} /></div>
      {th.status === "open" ? (
        <form className="space-y-2 border-t border-slate-100 p-3" onSubmit={(e) => { e.preventDefault(); reply.mutate({ message: text.trim(), attachmentIds: att.ids }, { onSuccess: () => { setText(""); att.reset(); }, onError: (err) => toast.error("Couldn't send", err instanceof Error ? err.message : undefined) }); }}>
          <div className="flex items-end gap-2">
            <textarea aria-label="Reply" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={5000} placeholder={`Reply to ${th.creator.name}…`} className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-[13px] focus:border-cyan-400 focus:outline-none" />
            <button type="submit" disabled={reply.isPending || att.busy || !text.trim()} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />Send</button>
          </div>
          <AttachmentPicker att={att} disabled={reply.isPending} />
        </form>
      ) : <p className="border-t border-slate-100 p-3 text-xs text-slate-500">This conversation is closed.</p>}
    </section>
  );
}

/**
 * Saved messages (owner, 7 Dec: outreach templates). Picking one fills the message; the current message can be saved
 * as a new template, or replace the picked one.
 */
function TemplateBar({ message, onPick }: { message: string; onPick: (body: string) => void }) {
  const toast = useToast();
  const list = useMessageTemplates();
  const save = useSaveTemplate();
  const remove = useDeleteTemplate();
  const [picked, setPicked] = useState("");
  const [naming, setNaming] = useState<string | null>(null);
  const items = list.data?.templates ?? [];
  const current = items.find((t) => t.id === picked) ?? null;
  const ready = message.trim().length >= 20;
  const fail = (e: unknown) => toast.error("Couldn't save the template", e instanceof Error ? e.message : undefined);
  const small = "rounded-lg px-2 py-1 text-[11.5px] font-semibold text-cyan-800 hover:bg-cyan-50 disabled:text-slate-400 disabled:hover:bg-transparent";
  return (
    <div className="space-y-1.5">
      <span className="font-semibold text-slate-800">Template</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label="Template" value={picked} onChange={(e) => { setPicked(e.target.value); const t = items.find((x) => x.id === e.target.value); if (t) onPick(t.body); }} className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] focus:border-cyan-300 focus:outline-none focus:ring-2 focus:ring-cyan-100">
          <option value="">{items.length ? "Start from a template…" : "No templates yet"}</option>
          {items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        {current && (
          <>
            <button type="button" disabled={!ready || save.isPending} className={small} onClick={() => save.mutate({ id: current.id, name: current.name, body: message.trim() }, { onSuccess: () => toast.success("Template updated", current.name), onError: fail })}>Update</button>
            <button type="button" aria-label={`Delete template ${current.name}`} disabled={remove.isPending} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700" onClick={() => remove.mutate(current.id, { onSuccess: () => { setPicked(""); toast.success("Template deleted"); }, onError: fail })}><Trash2 className="h-3.5 w-3.5" /></button>
          </>
        )}
        {naming === null && <button type="button" disabled={!ready} className={small} onClick={() => setNaming("")}>Save as new</button>}
      </div>
      {naming !== null && (
        <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); save.mutate({ name: naming.trim(), body: message.trim() }, { onSuccess: (t) => { setPicked(t.id); setNaming(null); toast.success("Template saved", t.name); }, onError: fail }); }}>
          <input autoFocus aria-label="Template name" value={naming} onChange={(e) => setNaming(e.target.value)} maxLength={80} placeholder="Template name, e.g. Eid intro" className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-[13px] focus:border-cyan-400 focus:outline-none" />
          <button type="submit" disabled={!naming.trim() || save.isPending} className="btn btn-primary btn-sm">Save</button>
          <button type="button" onClick={() => setNaming(null)} className={small}>Cancel</button>
        </form>
      )}
    </div>
  );
}

type BulkResult = "sent" | "skipped" | string;

/**
 * Email several creators in a campaign at once (owner, 7 Dec: "outreach complete"). One message, with
 * {creator_name}, {brand} and {campaign} filled in for each creator; each email is its own conversation and charge.
 * Sent one after another, so a failure stops nothing but that creator; the hourly limit stops the rest.
 */
function BulkApproachDialog({ campaignId, campaignName, creators, onClose }: { campaignId: string; campaignName: string; creators: { id: string; name: string; cost?: number | null }[]; onClose: () => void }) {
  const toast = useToast();
  const start = useStartApproach();
  const me = useQuery({ queryKey: ["me"], queryFn: () => apiRequest("/v1/me", meResponseSchema) });
  const [message, setMessage] = useState("");
  const att = useAttachments();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(creators.map((c) => c.id)));
  const [results, setResults] = useState<Record<string, BulkResult>>({});
  const [running, setRunning] = useState(false);
  const picked = creators.filter((c) => chosen.has(c.id));
  // Each creator's price by size (owner, 9 Dec: 100 to 750 credits), from the campaign's roster.
  const total = picked.reduce((n, c) => n + (c.cost ?? 0), 0);
  const cost = picked.every((c) => typeof c.cost === "number") ? total : null;
  const brand = me.data?.workspace.name ?? "";
  const done = Object.keys(results).length;
  const sentCount = Object.values(results).filter((r) => r === "sent").length;
  const toggle = (id: string) => setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = async () => {
    if (cost === null) return;
    setRunning(true);
    setResults({});
    let stopped = false;
    let sent = 0;
    for (const c of picked) {
      if (stopped) { setResults((r) => ({ ...r, [c.id]: "skipped" })); continue; }
      try {
        await start.mutateAsync({ creatorId: c.id, campaignId, message: message.trim(), confirmedCost: c.cost ?? 0, attachmentIds: att.ids });
        sent += 1;
        setResults((r) => ({ ...r, [c.id]: "sent" }));
      } catch (e) {
        const code = (e as { code?: string }).code;
        // Out of credits, the hourly limit or a changed price: the rest would fail the same way.
        if (code === "RATE_LIMITED" || code === "INSUFFICIENT_CREDITS" || code === "ENTITLEMENT_REQUIRED" || (code === "CONFLICT" && /cost/i.test(e instanceof Error ? e.message : ""))) stopped = true;
        setResults((r) => ({ ...r, [c.id]: e instanceof Error ? e.message : "Not sent" }));
      }
    }
    setRunning(false);
    if (sent > 0) toast.success("Emails sent", `${sent} of ${picked.length} went out. Replies appear under Messages.`);
    else toast.error("No emails went out", "See the reason next to each creator.");
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4" role="presentation" onClick={running ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-label="Email creators" onClick={(e) => e.stopPropagation()} className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-slate-900">Email creators in {campaignName || "this campaign"}</h2>
          <button type="button" onClick={onClose} disabled={running} aria-label="Close" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="grid flex-1 gap-4 overflow-y-auto px-5 py-4 text-[12.5px] md:grid-cols-[220px_1fr]">
          <fieldset className="space-y-1">
            <legend className="mb-1.5 font-semibold text-slate-800">Creators ({picked.length} of {creators.length})</legend>
            {creators.length === 0 ? <p className="text-slate-500">Everyone in this campaign already has a conversation open.</p> : creators.map((c) => (
              <label key={c.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-slate-50">
                <input type="checkbox" checked={chosen.has(c.id)} onChange={() => toggle(c.id)} disabled={running} />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                {results[c.id] && <span className={`shrink-0 text-[10.5px] font-semibold ${results[c.id] === "sent" ? "text-emerald-700" : results[c.id] === "skipped" ? "text-slate-400" : "text-rose-700"}`} title={results[c.id]}>{results[c.id] === "sent" ? "Sent" : results[c.id] === "skipped" ? "Not tried" : "Not sent"}</span>}
              </label>
            ))}
          </fieldset>
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 p-3 text-slate-600 ring-1 ring-slate-200"><span className="font-semibold text-slate-800">Subject:</span> {brand || "Your brand"} wants to work with you</div>
            <TemplateBar message={message} onPick={setMessage} />
            <label className="block space-y-1.5">
              <span className="font-semibold text-slate-800">Your message</span>
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={8} maxLength={5000} disabled={running} placeholder="Hi {creator_name}, this is {brand}. We'd love you for {campaign}…" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[13px] focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-100" />
            </label>
            <AttachmentPicker att={att} disabled={running} />
            <p className="text-[11.5px] text-slate-500">{"{creator_name}"}, {"{brand}"} and {"{campaign}"} are filled in for each creator. Each creator gets their own email and conversation; neither side sees the other's address, and contact details in messages are hidden.</p>
            {failedReasons(results).length > 0 && <ul className="space-y-1 rounded-xl bg-rose-50 p-3 text-[11.5px] text-rose-900 ring-1 ring-rose-200">{failedReasons(results).map(([id, why]) => <li key={id}><span className="font-semibold">{creators.find((c) => c.id === id)?.name}:</span> {why}</li>)}</ul>}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
          <span className="text-xs text-slate-600">{running ? `Sending ${done + 1} of ${picked.length}…` : done > 0 ? `${sentCount} sent` : cost === null ? "Loading the price…" : "Each creator is priced by size, only for emails that go out. Replies are free."}</span>
          <button type="button" onClick={() => void run()} disabled={running || att.busy || cost === null || picked.length === 0 || message.trim().length < 20} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />{running ? "Sending…" : cost === null ? "Send" : `Send to ${picked.length} for up to ${cost} credits`}</button>
        </div>
      </div>
    </div>
  );
}

const failedReasons = (r: Record<string, BulkResult>) => Object.entries(r).filter(([, v]) => v !== "sent" && v !== "skipped");
