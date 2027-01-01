import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../api/http";
import { X } from "lucide-react";
import type { ClaimStateView } from "@mushin/contracts";
import { useModalFocus } from "../../lib/modal-focus";
import { CLAIM_STATE_COPY } from "./copy";

/**
 * Creator portal building blocks (Stage 2 design): Deep Indigo #0A0F24 navigation, #F8FAFC canvas, white cards, cyan
 * #06B6D4 only on dark or as a fill behind dark text, #0E7490 for cyan-coloured text on white (WCAG AA), tabular numbers.
 */
export const LINK = "font-semibold text-[#0E7490] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]";
export const INPUT = "w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0E7490] focus:outline-none focus:ring-2 focus:ring-[#06B6D4]/30";
export const BTN = "press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] disabled:opacity-50";
export const BTN_PRIMARY = `${BTN} bg-[#0A0F24] text-white hover:bg-[#151e42]`;
export const BTN_CYAN = `${BTN} bg-[#06B6D4] text-[#0A0F24] hover:bg-[#22d3ee]`;
export const BTN_QUIET = `${BTN} border border-[#E2E8F0] bg-white text-[#0A0F24] hover:bg-[#F8FAFC]`;

export function Section({ title, sub, children, right }: { title: string; sub?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[18px] font-bold leading-7 text-[#0A0F24]">{title}</h2>
          {sub && <p className="mt-0.5 text-[13px] text-[#475569]">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

const TONE = {
  ok: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  wait: "bg-amber-50 text-amber-900 ring-amber-200",
  bad: "bg-rose-50 text-rose-800 ring-rose-200",
  plain: "bg-slate-100 text-slate-700 ring-slate-200",
} as const;

export function StateChip({ state }: { state: ClaimStateView }) {
  const c = CLAIM_STATE_COPY[state];
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 ${TONE[c.tone]}`}>{c.label}</span>;
}

export function Note({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const cls = { info: "bg-slate-50 text-slate-700", warn: "bg-amber-50 text-amber-900", error: "bg-rose-50 text-rose-800", ok: "bg-emerald-50 text-emerald-800" }[tone];
  return <div role={tone === "error" ? "alert" : "status"} className={`rounded-xl px-3.5 py-3 text-[13px] leading-5 ${cls}`}>{children}</div>;
}

/** Keyboard-accessible dialog: focus stays inside, Escape and the close button close it. */
export function Dialog({ label, onClose, children, wide = false }: { label: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useModalFocus(ref, onClose);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0A0F24]/60 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} className={`pop-in max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 ${wide ? "sm:max-w-[960px]" : "sm:max-w-[520px]"}`}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">{label}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** A short list of words (languages, niches): type and press Enter or comma; each one can be removed. */
export function ChipList({ label, values, onChange, max, placeholder }: { label: string; values: string[]; onChange: (v: string[]) => void; max: number; placeholder: string }) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim().replace(/,$/, "");
    if (v.length >= 2 && values.length < max && !values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v.slice(0, 40)]);
    setDraft("");
  };
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-semibold text-slate-800">{label} <span className="font-normal text-slate-500">(up to {max})</span></label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 focus-within:border-[#0E7490] focus-within:ring-2 focus-within:ring-[#06B6D4]/30">
        {values.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-semibold text-slate-800">
            {v}
            <button type="button" onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${v}`} className="rounded-full text-slate-500 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]"><X className="h-3 w-3" /></button>
          </span>
        ))}
        <input id={id} value={draft} disabled={values.length >= max} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }} onBlur={add} placeholder={values.length >= max ? "" : placeholder}
          className="min-w-[120px] flex-1 bg-transparent px-1 py-1 text-sm focus:outline-none" />
      </div>
    </div>
  );
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : null);

/** Seconds left before a rate-limited action may be tried again (0 when it may, or the error is not a 429). Ticks each second. */
export function useRetryWait(error: unknown): number {
  const at = error instanceof ApiError && error.code === "RATE_LIMITED" ? error.retryAt : null;
  const left = () => (at === null ? 0 : Math.max(0, Math.ceil((at - Date.now()) / 1000)));
  const [secs, setSecs] = useState(left);
  useEffect(() => {
    setSecs(left());
    if (at === null) return;
    const t = window.setInterval(() => { const n = left(); setSecs(n); if (n === 0) window.clearInterval(t); }, 1000);
    return () => window.clearInterval(t);
  }, [at]);
  return secs;
}

/**
 * Any failure on a creator page, in plain words (31 Dec): a 429 as a calm amber box with a live countdown (never an
 * automatic retry), anything else as a red alert with Retry when the caller can retry. What was typed is never cleared.
 */
export function ErrorNote({ error, fallback = "Something went wrong. Please try again.", onRetry }: { error: unknown; fallback?: string; onRetry?: () => void }) {
  const wait = useRetryWait(error);
  if (!error) return null;
  if (error instanceof ApiError && error.code === "RATE_LIMITED") {
    return (
      <div role="alert" data-testid="rate-limit-note" className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3 text-[13px] leading-5 text-[#92400E] transition-opacity duration-100 motion-reduce:transition-none">
        {wait > 0 ? <>Too many tries right now. Please wait <span className="font-semibold tabular-nums">{wait}s</span> and try again.</> : "You can try again now."}
      </div>
    );
  }
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-3 text-[13px] leading-5 text-[#B91C1C]">
      <span>{errorText(error) ?? fallback}</span>
      {onRetry && <button type="button" onClick={onRetry} className="press rounded-lg border border-[#FECACA] bg-white px-3 py-1 text-[12px] font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]">Retry</button>}
    </div>
  );
}
