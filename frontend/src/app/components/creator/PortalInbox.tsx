import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import type { CreatorStudio } from "@mushin/contracts";
import { useCreatorReply, useCreatorThreads, useRequestDeletion, useUpdateCreatorAccount } from "../../api/creator";
import { Toggle } from "../../ui/kit";
import { CreatorOffers } from "../orders/CustomOffers";
import { BTN_PRIMARY, BTN_QUIET, Dialog, INPUT, Note, Section, errorText } from "./parts";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

function Thread({ id, onBack }: { id: string; onBack: () => void }) {
  const threads = useCreatorThreads(true);
  const reply = useCreatorReply(id);
  const [body, setBody] = useState("");
  const t = threads.data?.threads.find((x) => x.id === id);
  if (!t) return null;
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="text-[13px] font-semibold text-[#0E7490] hover:underline">← All messages</button>
      <div>
        <h3 className="text-base font-bold text-slate-900">{t.subject}</h3>
        <p className="text-[12.5px] text-slate-600">{t.brand}</p>
      </div>
      <ol className="space-y-3" aria-label="Messages">
        {t.messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${m.from === "creator" ? "ml-auto bg-[#0A0F24] text-white" : "bg-slate-100 text-slate-900"}`}>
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

/** Brand conversations about the verified creator; replies go through MUSHIN with contact details hidden. */
export function Messages({ enabled }: { enabled: boolean }) {
  const threads = useCreatorThreads(enabled);
  const [open, setOpen] = useState<string | null>(null);
  const closed = !enabled ? "Verify your account to read brand messages." : threads.data?.closedReason ?? null;
  return (
    <Section title="Messages" sub="Brands who contacted you through MUSHIN.">
      {closed ? <Note tone="info">{closed}</Note>
        : threads.isPending ? <p className="text-sm text-slate-500" role="status">Loading messages…</p>
        : threads.error ? <Note tone="error">{errorText(threads.error)}</Note>
        : open ? <Thread id={open} onBack={() => setOpen(null)} />
        : (threads.data?.threads.length ?? 0) === 0 ? <p className="text-sm text-slate-600">No brand has written yet.</p>
        : (
          <ul className="divide-y divide-slate-100">
            {threads.data?.threads.map((t) => {
              const last = t.messages.at(-1);
              return (
                <li key={t.id}>
                  <button type="button" onClick={() => setOpen(t.id)} className="flex w-full items-start justify-between gap-3 px-1 py-3 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900">{t.brand} · {t.subject}</span>
                      {last && <span className="block truncate text-[12.5px] text-slate-600">{last.from === "creator" ? "You: " : ""}{last.body}</span>}
                    </span>
                    <span className="shrink-0 text-[11.5px] text-slate-500 tabular-nums">{when(t.lastMessageAt)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </Section>
  );
}

/** Availability, notices, the Creator Agreement version and the deletion request. Payouts arrive with escrow (Stage 3). */
export function CreatorSettings({ studio }: { studio: CreatorStudio }) {
  const update = useUpdateCreatorAccount();
  const deletion = useRequestDeletion();
  const [confirming, setConfirming] = useState(false);
  const a = studio.account;
  if (!a) return null;
  return (
    <div className="space-y-6">
      <Section title="Availability" sub="Brands see whether you are taking new work.">
        <div role="radiogroup" aria-label="Availability" className="flex flex-wrap gap-2">
          {([["available", "Taking new work"], ["busy", "Busy for now"], ["paused", "Not taking work"]] as const).map(([id, text]) => (
            <button key={id} type="button" role="radio" aria-checked={a.availability === id} disabled={update.isPending} onClick={() => update.mutate({ availability: id })}
              className={a.availability === id ? BTN_PRIMARY : BTN_QUIET}>{text}</button>
          ))}
        </div>
      </Section>
      <Section title="Email notices" sub="Your choice is saved. MUSHIN does not send creator emails yet; these apply once it does.">
        <div className="space-y-3">
          {([["notifyClaimAttempts", "Tell me when someone else tries to claim my accounts", a.notifyClaimAttempts], ["notifyMessages", "Tell me about new brand messages", a.notifyMessages]] as const).map(([key, text, on]) => (
            <div key={key} className="flex items-center justify-between gap-4 text-sm text-slate-800"><span>{text}</span><Toggle checked={on} label={text} disabled={update.isPending} onChange={(v) => update.mutate({ [key]: v })} /></div>
          ))}
        </div>
        {update.error && <div className="mt-3"><Note tone="error">{errorText(update.error)}</Note></div>}
      </Section>
      <Section title="Payouts" sub="Getting paid through MUSHIN comes with protected payments. Nothing to set up yet.">
        <p className="text-sm text-slate-600">MUSHIN does not take or send money for creators today.</p>
      </Section>
      <Section title="Agreement">
        <p className="text-sm text-slate-700">You accepted the Creator Agreement, version <span className="font-mono text-[12.5px]">{a.agreementVersion}</span>, alongside MUSHIN's Terms.</p>
      </Section>
      <Section title="Delete my creator account" sub="Your claims and published profile are removed after MUSHIN reviews the request. Your brand account, if you have one, stays.">
        {a.deletionRequestedAt ? <Note tone="info">Requested on {when(a.deletionRequestedAt)}. MUSHIN reviews it, then removes your creator data.</Note> : (
          <button type="button" onClick={() => setConfirming(true)} className={`${BTN_QUIET} border-rose-200 text-rose-700 hover:bg-rose-50`}><ShieldAlert className="h-4 w-4" aria-hidden />Request deletion</button>
        )}
        {deletion.error && <div className="mt-3"><Note tone="error">{errorText(deletion.error)}</Note></div>}
      </Section>
      {confirming && (
        <Dialog label="Delete your creator account?" onClose={() => setConfirming(false)}>
          <p className="text-sm text-slate-700">MUSHIN removes your claims, rates, audience and past work from brand view. The catalogue entry MUSHIN measured stays unless you also ask for it to be removed from MUSHIN.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirming(false)} className={BTN_QUIET}>Keep my account</button>
            <button type="button" disabled={deletion.isPending} onClick={() => deletion.mutate(undefined, { onSuccess: () => setConfirming(false) })} className={`${BTN_PRIMARY} bg-rose-700 hover:bg-rose-800`}>Request deletion</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
