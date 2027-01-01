import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Flag, Lock, MessageSquareReply, Star } from "lucide-react";
import { REVIEW_FLAG_REASONS, type OrderReview, type Workroom } from "@mushin/contracts";
import { useToast } from "../../lib/toast";
import { BTN_CYAN, BTN_PRIMARY, BTN_QUIET, Dialog, INPUT, LINK, Note } from "../creator/parts";

/**
 * Two-sided, double-blind reviews on a deal (0165). The server decides what each side may see: the other side's review
 * arrives sealed (only the date it opens) until both sides have reviewed or 14 days have passed.
 */
const MOTION = "transition-[transform,opacity] duration-100 ease-out motion-reduce:transition-none";
const day = (v: string) => new Date(v).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" });

/** "4.9 ★ (12)", or "New" before the first revealed review (never 0.0). */
export function RatingBadge({ average, count, className = "" }: { average: number | null; count: number; className?: string }) {
  if (average === null || count === 0) {
    return <span className={`inline-flex items-center rounded-full bg-[#ECFEFF] px-2 py-0.5 text-[11.5px] font-semibold text-[#0E7490] ${className}`}>New</span>;
  }
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-[#0A0F24] ring-1 ring-[#E2E8F0] ${className}`}
      aria-label={`Rated ${average.toFixed(1)} out of 5 from ${count} review${count === 1 ? "" : "s"}`}>
      {average.toFixed(1)} <Star className="h-3 w-3 fill-[#D97706] text-[#D97706]" aria-hidden /> <span className="text-[#475569]">({count})</span>
    </span>
  );
}

export function StarRow({ value, size = "h-4 w-4" }: { value: number; size?: string }) {
  return (
    <span role="img" aria-label={`${value} out of 5`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={`${size} ${n <= value ? "fill-[#06B6D4] text-[#06B6D4]" : "text-slate-300"}`} aria-hidden />)}
    </span>
  );
}

/** A keyboard radio group: arrow keys move and choose, Home/End jump; one tab stop. */
export function StarPicker({ value, onChange, labelledBy }: { value: number; onChange: (v: number) => void; labelledBy: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (e: KeyboardEvent, n: number) => {
    const next = e.key === "ArrowRight" || e.key === "ArrowUp" ? Math.min(5, n + 1) : e.key === "ArrowLeft" || e.key === "ArrowDown" ? Math.max(1, n - 1) : e.key === "Home" ? 1 : e.key === "End" ? 5 : null;
    if (next === null) return;
    e.preventDefault();
    onChange(next);
    refs.current[next - 1]?.focus();
  };
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} ref={(el) => { refs.current[n - 1] = el; }} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? "s" : ""}`}
          tabIndex={value === n || (value === 0 && n === 1) ? 0 : -1} onClick={() => onChange(n)} onKeyDown={(e) => move(e, n)}
          className={`rounded-lg p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] ${MOTION} active:scale-95`}>
          <Star className={`h-7 w-7 ${n <= value ? "fill-[#06B6D4] text-[#06B6D4]" : "text-slate-300"}`} aria-hidden />
        </button>
      ))}
    </div>
  );
}

type Submit = (path: string, body: unknown, done: () => void) => void;
const RATING_WORD = ["", "Poor", "Fair", "Good", "Very good", "Excellent"] as const;

/** Leave a review: 1–5 stars, an optional comment, and what double-blind means before sending. */
export function ReviewModal({ other, busy, error, onClose, onSubmit }: { other: string; busy: boolean; error: string | null; onClose: () => void; onSubmit: Submit }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [tried, setTried] = useState(false);
  const toast = useToast();
  const starsLabel = useId();
  const textId = useId();
  const send = () => {
    setTried(true);
    if (rating < 1) return;
    onSubmit("review", { rating, comment: comment.trim() }, () => { toast.success("Review sent", "It opens when the other side reviews too, or after 14 days."); onClose(); });
  };
  return (
    <Dialog label="Leave a review" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0E7490]">Deal completed</p>
          <p className="mt-1 text-[20px] font-semibold leading-7 text-[#0A0F24]">Rate your experience with {other}</p>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between"><p id={starsLabel} className="text-[14px] font-semibold text-[#0A0F24]">Overall rating</p><span className="text-[12px] font-semibold text-[#0E7490] tabular-nums" aria-live="polite">{rating ? `${rating} / 5 — ${RATING_WORD[rating]}` : "Choose a rating"}</span></div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"><StarPicker value={rating} onChange={setRating} labelledBy={starsLabel} /></div>
          {tried && rating < 1 && <p role="alert" className="mt-1 text-[12.5px] text-rose-700">Choose 1 to 5 stars.</p>}
        </div>
        <div>
          <label htmlFor={textId} className="mb-1 flex justify-between text-[13px] font-semibold text-slate-800">
            <span>Comment <span className="font-normal text-slate-500">(optional)</span></span>
            <span className="font-normal tabular-nums text-slate-500" aria-live="polite">{comment.length} / 2000</span>
          </label>
          <textarea id={textId} rows={4} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} className={`${INPUT} resize-y`} placeholder="What went well, and what could be better?" />
        </div>
        <div className="flex gap-2 rounded-xl bg-[#ECFEFF] p-3 text-[12.5px] text-[#0E7490]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>Reviews are double-blind: neither side sees the other's review until both have reviewed, or 14 days pass. You can't edit it after sending. Phone numbers, emails and links are hidden.</p>
        </div>
        {error && <Note tone="error"><span className="flex flex-wrap items-center justify-between gap-2">{error}<button type="button" onClick={send} className={LINK}>Retry</button></span></Note>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={BTN_QUIET}>Cancel</button>
          <button type="button" onClick={send} disabled={busy} className={BTN_PRIMARY}>{busy ? "Submitting…" : "Send review"}</button>
        </div>
      </div>
    </Dialog>
  );
}

const REASON_TEXT: Record<(typeof REVIEW_FLAG_REASONS)[number], string> = {
  contact_details: "It shares contact details", abusive: "It is abusive or hateful", false_or_misleading: "It is false or misleading", off_topic: "It is not about this deal", other: "Something else",
};

/** Reply once in public, or report the review to MUSHIN staff. */
function ReplyOrReport({ mode, busy, error, onClose, onSubmit }: { mode: "reply" | "report"; busy: boolean; error: string | null; onClose: () => void; onSubmit: Submit }) {
  const [text, setText] = useState("");
  const [reason, setReason] = useState<(typeof REVIEW_FLAG_REASONS)[number]>("contact_details");
  const toast = useToast();
  const id = useId();
  const send = () => mode === "reply"
    ? text.trim() && onSubmit("review-reply", { reply: text.trim() }, () => { toast.success("Reply posted"); onClose(); })
    : onSubmit("review-flag", { reason, note: text.trim() }, () => { toast.success("Report sent", "MUSHIN staff will check this review."); onClose(); });
  return (
    <Dialog label={mode === "reply" ? "Reply to this review" : "Report this review"} onClose={onClose}>
      <div className="space-y-3">
        {mode === "reply" ? <p className="text-[12.5px] text-slate-600">Your reply is public and can be posted once. It can't be edited.</p> : (
          <fieldset>
            <legend className="mb-1 text-[13px] font-semibold text-slate-800">Why are you reporting it?</legend>
            {REVIEW_FLAG_REASONS.map((r) => (
              <label key={r} className="flex min-h-9 items-center gap-2 text-[13px] text-slate-800">
                <input type="radio" name={`${id}-reason`} checked={reason === r} onChange={() => setReason(r)} className="accent-[#0E7490]" />{REASON_TEXT[r]}
              </label>
            ))}
          </fieldset>
        )}
        <div>
          <label htmlFor={id} className="mb-1 flex justify-between text-[13px] font-semibold text-slate-800">
            <span>{mode === "reply" ? "Your reply" : "Anything else? (optional)"}</span>
            <span className="font-normal tabular-nums text-slate-500">{text.length} / {mode === "reply" ? 1000 : 500}</span>
          </label>
          <textarea id={id} rows={3} maxLength={mode === "reply" ? 1000 : 500} value={text} onChange={(e) => setText(e.target.value)} className={`${INPUT} resize-y`} />
        </div>
        {error && <Note tone="error"><span className="flex flex-wrap items-center justify-between gap-2">{error}<button type="button" onClick={send} className={LINK}>Retry</button></span></Note>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={BTN_QUIET}>Cancel</button>
          <button type="button" onClick={send} disabled={busy || (mode === "reply" && !text.trim())} className={mode === "reply" ? BTN_CYAN : `${BTN_QUIET} text-rose-700`}>
            {busy ? "Sending…" : mode === "reply" ? "Post reply" : "Send report"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function ReviewCard({ r, side }: { r: OrderReview; side: "brand" | "creator" }) {
  const who = r.mine ? "Your review" : `The ${r.by}'s review`;
  if (r.state === "pending_reveal") {
    return (
      <li className="rounded-xl border border-[#E2E8F0] bg-[#ECFEFF] p-3.5 text-[13px] text-[#0E7490]">
        <p className="flex items-center gap-1.5 font-semibold"><Lock className="h-4 w-4" aria-hidden />New review received</p>
        <p className="mt-0.5">Leave yours to reveal both now, or wait until {day(r.revealAt)}.</p>
      </li>
    );
  }
  if (r.state === "waiting_for_other_side") {
    return (
      <li className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-[13px]">
        <div className="flex items-center justify-between gap-2"><span className="font-semibold text-slate-900">{who}</span><StarRow value={r.rating} /></div>
        {r.comment && <p className="mt-1 whitespace-pre-wrap text-slate-700">{r.comment}</p>}
        <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-slate-600"><Lock className="h-3.5 w-3.5" aria-hidden />
          Sealed. The {side === "brand" ? "creator" : "brand"} sees it when they review too, or on {day(r.revealAt)}.</p>
      </li>
    );
  }
  return (
    <li className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-[13px]">
      <div className="flex items-center justify-between gap-2"><span className="font-semibold text-slate-900">{who}</span><StarRow value={r.rating} /></div>
      {r.comment && <p className="mt-1 whitespace-pre-wrap text-slate-700">{r.comment}</p>}
      <p className="mt-1 text-[11.5px] text-slate-500">{day(r.at)}{r.flagged ? " · Reported, being checked by MUSHIN" : ""}</p>
      {r.reply && <div className="mt-2 rounded-lg bg-slate-50 p-2.5 text-[12.5px] text-slate-700"><p className="font-semibold text-slate-800">{r.mine ? `The ${side === "brand" ? "creator" : "brand"}'s reply` : "Your reply"}</p><p className="whitespace-pre-wrap">{r.reply}</p></div>}
    </li>
  );
}

/** The reviews block on a deal, with the reply and report actions the server allows. */
export function DealReviews({ room, side, busy, error, onSubmit }: { room: Workroom; side: "brand" | "creator"; busy: boolean; error: string | null; onSubmit: Submit }) {
  const [open, setOpen] = useState<"reply" | "report" | null>(null);
  if (room.reviews.length === 0) return null;
  return (
    <div>
      <h3 className="mb-1.5 text-[13px] font-bold text-slate-900">Reviews</h3>
      <ul className="space-y-2">{room.reviews.map((r) => <ReviewCard key={r.id} r={r} side={side} />)}</ul>
      {(room.actions.includes("reply_review") || room.actions.includes("flag_review")) && (
        <div className="mt-2 flex flex-wrap gap-3 text-[12.5px]">
          {room.actions.includes("reply_review") && <button type="button" onClick={() => setOpen("reply")} className={`${LINK} inline-flex items-center gap-1`}><MessageSquareReply className="h-3.5 w-3.5" aria-hidden />Reply once</button>}
          {room.actions.includes("flag_review") && <button type="button" onClick={() => setOpen("report")} className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]"><Flag className="h-3.5 w-3.5" aria-hidden />Report</button>}
        </div>
      )}
      {open && <ReplyOrReport mode={open} busy={busy} error={error} onClose={() => setOpen(null)} onSubmit={onSubmit} />}
    </div>
  );
}
