import { useEffect, useRef, useState } from "react";
import { ArrowRight, Sparkles, X } from "lucide-react";
import { useModalFocus } from "../../lib/modal-focus";

/**
 * Discovery redesign (owner's "Brand Discovery" mockup, 31 Dec). "Find with AI" opens this spotlight: the brief is sent
 * to MUSHIN's existing AI reading of a search, which comes back as editable filters the brand applies itself. Nothing
 * runs or is charged from here; the search starts only when the brand presses "Apply & search".
 */
const QUICK = ["YouTube", "Instagram", "TikTok", "Facebook"];
const IDEAS = ["Skincare Reels in Karachi", "Gaming YouTubers", "Food creators in Lahore"];

export function AiSpotlight({ initial, busy, onClose, onSend }: { initial: string; busy: boolean; onClose: () => void; onSend: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initial);
  useModalFocus(ref, onClose);
  useEffect(() => input.current?.focus(), []);
  const send = (t = text) => { if (t.trim()) onSend(t.trim()); };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-[#0A0F24]/25 px-4 pt-24 backdrop-blur-md" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Find creators with AI" className="pop-in flex w-full max-w-[680px] flex-col gap-4 rounded-2xl border-[1.5px] border-[#06B6D4] bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-1 items-start gap-2.5">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 fill-[#06B6D4] text-[#06B6D4]" aria-hidden />
            <textarea ref={input} rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Describe the creators you want"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder="Describe the creator, city, platform, or budget…" className="w-full resize-none border-0 p-0 text-[15px] text-[#0A0F24] placeholder:text-[#475569] focus:outline-none focus:ring-0" />
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <kbd className="hidden rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-semibold text-[#475569] sm:inline-flex">Esc</kbd>
            <button type="button" onClick={onClose} aria-label="Close AI search" className="press rounded-full p-1.5 text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0A0F24]"><X className="h-5 w-5" aria-hidden /></button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-2">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[#475569]">Quick add:</span>
          {QUICK.map((q) => <button key={q} type="button" onClick={() => { setText(`${text} ${q}`.trim()); input.current?.focus(); }} className="press rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[12px] font-semibold text-[#475569] hover:text-[#0A0F24]">{q}</button>)}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {IDEAS.map((s) => <button key={s} type="button" onClick={() => { setText(s); send(s); }} className="press rounded-full bg-[#ECFEFF] px-3 py-1.5 text-[12px] font-semibold text-[#0E7490] hover:bg-[#cffafe]">{s}</button>)}
          </div>
          <button type="button" disabled={busy || !text.trim()} onClick={() => send()} className="press ml-auto inline-flex items-center gap-1.5 rounded-full bg-[#0A0F24] px-5 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{busy ? "Reading…" : "Send"}<ArrowRight className="h-4 w-4" aria-hidden /></button>
        </div>
        <p className="text-[12px] text-[#475569]">MUSHIN turns your brief into filters you can check and edit. Nothing is searched or charged until you press Apply &amp; search.</p>
      </div>
    </div>
  );
}

/** "/" focuses the search box; Ctrl or ⌘ + K opens Find with AI (not while typing in another field). */
export function useDiscoveryKeys(focusSearch: () => void, openAi: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openAi(); }
      else if (e.key === "/" && !typing) { e.preventDefault(); focusSearch(); }
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [focusSearch, openAi]);
}
