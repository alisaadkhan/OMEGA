import { useState } from "react";
import { useCreatorReply, useCreatorThreads } from "../../api/creator";
import { CreatorOffers } from "../orders/CustomOffers";
import { BTN_PRIMARY, INPUT, Note, errorText } from "./parts";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export function Thread({ id, onBack }: { id: string; onBack: () => void }) {
  const threads = useCreatorThreads(true);
  const reply = useCreatorReply(id);
  const [body, setBody] = useState("");
  const t = threads.data?.threads.find((x) => x.id === id);
  if (!t) return null;
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="text-[13px] font-semibold text-[#0E7490] hover:underline lg:hidden">← All messages</button>
      <div className="flex items-center gap-3 border-b border-[#E2E8F0] pb-4">
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0A0F24] text-[14px] font-semibold text-white">{t.brand.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}</span>
        <div className="min-w-0">
          <h3 className="truncate text-[20px] font-semibold text-[#0A0F24]">{t.brand}</h3>
          <p className="truncate text-[13px] text-[#475569]">{t.subject}</p>
        </div>
      </div>
      <ol className="space-y-3" aria-label="Messages">
        {t.messages.map((m) => (
          <li key={m.id} className={`rise max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-sm ${m.from === "creator" ? "ml-auto rounded-tr-sm bg-[#0A0F24] text-white" : "rounded-tl-sm border border-[#E2E8F0] bg-white text-[#0A0F24]"}`}>
            <p className="whitespace-pre-wrap break-words">{m.body}</p>
            <p className={`mt-1 text-[11px] ${m.from === "creator" ? "text-slate-300" : "text-slate-500"}`}>{m.from === "creator" ? "You" : t.brand} · {when(m.at)}{m.masked ? " · contact details hidden" : ""}</p>
          </li>
        ))}
      </ol>
      <CreatorOffers approachId={id} />
      <form onSubmit={(e) => { e.preventDefault(); if (body.trim()) reply.mutate(body.trim(), { onSuccess: () => setBody("") }); }} className="space-y-2">
        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-slate-800">Reply</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={5000} className={INPUT} placeholder="Write your reply" />
        </label>
        <p className="text-[12px] text-slate-600">Phone numbers, emails and payment links are hidden before the brand reads your reply. Repeated sharing can lead to a warning.</p>
        {reply.error && <Note tone="error">{errorText(reply.error)}</Note>}
        <button type="submit" disabled={reply.isPending || !body.trim()} className={BTN_PRIMARY}>{reply.isPending ? "Sending…" : "Send reply"}</button>
      </form>
    </div>
  );
}
