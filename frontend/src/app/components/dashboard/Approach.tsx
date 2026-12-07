import { useState } from "react";
import { useCampaigns } from "../../api/campaigns";
import { MessageSquare, Send, X } from "lucide-react";
import { useApproaches, useApproachThread, useReplyApproach, useStartApproach } from "../../api/approach";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "./states";
import { PlatformIcon } from "./PlatformIcon";

const INTRO = "On MUSHIN, a brand has chosen you to work with them. Read the email below and reply to it only.";
const when = (iso: string) => new Date(iso).toLocaleString("en-PK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * Approach a creator (owner, 6 Dec): the customer writes a message; MUSHIN emails it to the creator from its own address
 * with the subject "<your brand> wants to work with you". Neither side sees the other's email address; email addresses
 * and phone numbers typed into the message are hidden before it is sent.
 */
export function ApproachDialog({ creator, brand, cost, campaignId: fixedCampaign = null, onClose, onSent, onGoToCampaigns }: { creator: { id: string; name: string }; brand: string; cost: number; campaignId?: string | null; onClose: () => void; onSent: (approachId: string) => void; onGoToCampaigns?: () => void }) {
  const toast = useToast();
  const [message, setMessage] = useState("");
  const start = useStartApproach();
  // Owner, 7 Dec: every conversation belongs to a campaign; it shows under that campaign's Messages tab.
  const campaigns = useCampaigns(creator.id, fixedCampaign === null);
  const list = campaigns.data?.campaigns ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const campaignId = fixedCampaign ?? picked ?? list.find((k) => k.containsCreator)?.id ?? list[0]?.id ?? null;
  const send = () => {
    if (!campaignId) return;
    start.mutate({ creatorId: creator.id, campaignId, message: message.trim(), confirmedCost: cost }, {
      onSuccess: (t) => { toast.success(`Sent to ${creator.name}`, `Their reply will appear in ${t.campaign?.name ?? "the campaign"}, under Messages.`); onSent(t.id); },
      onError: (e) => toast.error("Couldn't send", e instanceof Error ? e.message : undefined),
    });
  };
  const noCampaign = fixedCampaign === null && campaigns.isSuccess && list.length === 0;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/40 p-4" role="presentation" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Approach ${creator.name}`} onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-slate-900">Approach {creator.name}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3 px-5 py-4 text-[12.5px]">
          <div className="rounded-xl bg-slate-50 p-3 text-slate-600 ring-1 ring-slate-200">
            <div><span className="font-semibold text-slate-800">Subject:</span> {brand || "Your brand"} wants to work with you</div>
            <div className="mt-1 italic">{INTRO}</div>
          </div>
          {fixedCampaign === null && (noCampaign ? (
            <p role="status" className="rounded-xl bg-amber-50 px-3 py-2.5 text-amber-900 ring-1 ring-amber-200">
              Conversations live in campaigns. Make a campaign first{onGoToCampaigns ? <>: <button type="button" onClick={onGoToCampaigns} className="font-semibold underline">go to Campaigns</button></> : "."}
            </p>
          ) : (
            <label className="block space-y-1.5">
              <span className="font-semibold text-slate-800">Campaign</span>
              <select value={campaignId ?? ""} onChange={(e) => setPicked(e.target.value)} aria-label="Campaign" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] focus:border-cyan-300 focus:outline-none focus:ring-2 focus:ring-cyan-100">
                {list.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </label>
          ))}
          <label className="block space-y-1.5">
            <span className="font-semibold text-slate-800">Your message</span>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={7} maxLength={5000} placeholder="Introduce your brand, the campaign and what you would like from them." className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[13px] focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-100" />
          </label>
          <p className="text-[11.5px] text-slate-500">MUSHIN sends it from its own address. The creator never sees your email and you never see theirs; email addresses and phone numbers in messages are hidden. Their replies appear in Messages.</p>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
          <span className="text-xs text-slate-600">{cost} credits, only if the email goes out. Replies are free.</span>
          <button type="button" onClick={send} disabled={start.isPending || message.trim().length < 20 || !campaignId} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />{start.isPending ? "Sending…" : `Send for ${cost} credits`}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * A campaign's conversations with creators and their replies (owner, 7 Dec: "every message or email sent will show up in
 * respective campaigns"). campaignId "none" lists older conversations sent before they belonged to a campaign.
 */
export function CampaignMessages({ campaignId, openId = null, embedded = false }: { campaignId: string; openId?: string | null; embedded?: boolean }) {
  const list = useApproaches(campaignId);
  const [selected, setSelected] = useState<string | null>(openId);
  const items = list.data?.approaches ?? [];
  const current = selected ?? items[0]?.id ?? null;
  return (
    <div className="space-y-4">
      {!embedded && (
        <div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900">Earlier conversations</h2>
          <p className="mt-0.5 text-sm text-slate-600">Sent before conversations belonged to campaigns.</p>
        </div>
      )}
      {list.data?.sending === "off" && <p role="status" className="rounded-xl bg-amber-50 px-4 py-2.5 text-xs text-amber-900 ring-1 ring-amber-200">Sending emails is not switched on yet, so new messages cannot go out.</p>}
      {list.isPending ? <LoadingBlock lines={5} /> : list.isError ? <ErrorState body={list.error instanceof Error ? list.error.message : undefined} onRetry={() => void list.refetch()} /> : items.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700"><MessageSquare className="h-6 w-6" /></span>
          <div className="font-semibold text-slate-900">No conversations yet</div>
          <p className="mt-1 max-w-sm text-sm text-slate-600">Open a creator and press Approach, choosing this campaign. Their replies show up here.</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <ul aria-label="Conversations" className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200 bg-white">
            {items.map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => setSelected(a.id)} aria-current={current === a.id ? "true" : undefined} className={`flex w-full items-start gap-3 p-3.5 text-left transition-colors ${current === a.id ? "bg-cyan-50/60" : "hover:bg-slate-50"}`}>
                  {a.creator.avatarUrl ? <img src={a.creator.avatarUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{a.creator.name.slice(0, 2).toUpperCase()}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5"><span className="truncate text-[13px] font-semibold text-slate-900">{a.creator.name}</span>{a.creator.platform && (a.creator.platform === "instagram" || a.creator.platform === "tiktok" || a.creator.platform === "youtube") && <PlatformIcon platform={a.creator.platform} className="h-3.5 w-3.5 shrink-0" />}</span>
                    <span className="mt-0.5 block truncate text-xs text-slate-600">{a.lastPreview}</span>
                    <span className="mt-0.5 block text-[10.5px] text-slate-400">{when(a.lastMessageAt)}</span>
                  </span>
                  {a.unreadReplies > 0 && <span className="shrink-0 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{a.unreadReplies}</span>}
                </button>
              </li>
            ))}
          </ul>
          {current ? <Thread id={current} /> : null}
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
            <p className={`mt-1 text-[10.5px] ${m.direction === "out" ? "text-slate-300" : "text-slate-500"}`}>{m.direction === "out" ? `${m.sentBy ?? "You"} · ` : `${th.creator.name} · `}{when(m.createdAt)}{m.status === "failed" ? " · not sent" : ""}</p>
          </li>
        ))}
      </ol>
      {th.status === "open" ? (
        <form className="flex items-end gap-2 border-t border-slate-100 p-3" onSubmit={(e) => { e.preventDefault(); reply.mutate(text.trim(), { onSuccess: () => setText(""), onError: (err) => toast.error("Couldn't send", err instanceof Error ? err.message : undefined) }); }}>
          <textarea aria-label="Reply" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={5000} placeholder={`Reply to ${th.creator.name}…`} className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-[13px] focus:border-cyan-400 focus:outline-none" />
          <button type="submit" disabled={reply.isPending || !text.trim()} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />Send</button>
        </form>
      ) : <p className="border-t border-slate-100 p-3 text-xs text-slate-500">This conversation is closed.</p>}
    </section>
  );
}
