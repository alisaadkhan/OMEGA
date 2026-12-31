import { Check, Download, ShieldCheck } from "lucide-react";
import type { DealAction, Workroom } from "@mushin/contracts";
import type { Side } from "../../api/escrow";
import { ACTION_COPY, DEAL_STEPS, dealNumber, dealProgress, rupees, STATUS_COPY } from "./deal-copy";
import { printStatement } from "./WorkroomParts";

/** The Open Deal page's progress card and money rail (owner's mockup, 30 Dec), for both the brand and the creator. */
export function DealProgress({ room }: { room: Workroom }) {
  const p = dealProgress(room.order.status);
  if (!p) return null;
  return (
    <section aria-label="Deal progress" className="rise rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6" style={{ ["--i" as string]: 1 }}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="text-[12px] font-semibold text-[#0A0F24]">Payment &amp; delivery progress</span>
        <span className="text-[12px] font-semibold text-[#0E7490] tabular-nums">Step {p.current} of {DEAL_STEPS.length} · {p.pct}%</span>
      </div>
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-[#E2E8F0]" role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Deal progress">
        <div className="h-full origin-left rounded-full bg-[#06B6D4] transition-transform duration-300 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${p.pct / 100})` }} />
      </div>
      <ol className="hidden grid-cols-5 gap-3 sm:grid">
        {DEAL_STEPS.map((s, i) => {
          const done = i < p.done;
          const now = i === p.done;
          return (
            <li key={s} className="flex items-center gap-2" aria-current={now ? "step" : undefined}>
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${done ? "bg-[#06B6D4] text-[#0A0F24]" : now ? "bg-[#0A0F24] text-white" : "bg-[#F1F5F9] text-[#475569]"}`}>{done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}</span>
              <span className={`text-[11px] font-semibold ${done || now ? "text-[#0A0F24]" : "text-[#475569]"}`}>{s}</span>
            </li>
          );
        })}
      </ol>
      <p className="flex items-center justify-between text-[13px] text-[#475569] sm:hidden"><span>{p.current}. {DEAL_STEPS[p.current - 1]}</span><span className="text-[11px] font-semibold">{p.done === DEAL_STEPS.length ? "Done" : "Active"}</span></p>
    </section>
  );
}

const PRIMARY: DealAction[] = ["accept", "approve", "deliver", "submit_deposit", "fund_now", "start"];

export function DealAside({ room, side, buttons, busy, onPress }: { room: Workroom; side: Side; buttons: DealAction[]; busy: boolean; onPress: (a: DealAction) => void }) {
  const o = room.order;
  const held = ["funded", "in_progress", "delivered", "revision_requested", "funded_awaiting_claim"].includes(o.status);
  const fee = o.commissionMinor + o.taxMinor;
  const summary = () => printStatement(`Deal summary ${dealNumber(o.id)}`, [o.title, `${side === "brand" ? "Creator" : "Brand"}: ${side === "brand" ? o.creator.name : o.brand.name}`, `Status: ${STATUS_COPY[o.status].label}`, ...(room.liveMoney ? [] : ["Test mode: no real money has moved."])],
    room.milestones.map((m) => [m.title, rupees(m.amountMinor)]), [side === "brand" ? "Deal total" : "Your payout", rupees(side === "brand" ? o.grossMinor : o.netMinor)]);
  return (
    <aside className="flex flex-col gap-3 lg:sticky lg:top-24">
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {held ? <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFEFF] px-3 py-1 text-[11px] font-semibold text-[#0E7490]"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />Payment protected</span> : <span className="text-[12px] font-semibold text-[#475569]">Money</span>}
          {!room.liveMoney && <span className="rounded-full bg-[#FFFBEB] px-3 py-1 text-[11px] font-semibold text-[#92400E]">Test mode — no real money yet</span>}
        </div>
        <dl className="space-y-3 border-b border-[#E2E8F0] pb-4 text-[14px]">
          <div className="flex items-center justify-between"><dt className="text-[#475569]">Deal total</dt><dd className="font-semibold text-[#0A0F24] tabular-nums">{rupees(o.grossMinor)}</dd></div>
          <div className="flex items-center justify-between"><dt className="text-[#475569]">MUSHIN fee</dt><dd className="text-[13px] text-[#475569] tabular-nums">{room.liveMoney || fee > 0 ? rupees(fee) : "Set before launch"}</dd></div>
        </dl>
        <div className="flex items-center justify-between py-4">
          <span className="text-[16px] font-semibold text-[#0A0F24]">{side === "brand" ? "Creator receives" : "Your payout"}</span>
          <span className="text-[20px] font-semibold text-[#0A0F24] tabular-nums">{rupees(o.netMinor)}</span>
        </div>
        <p className="mb-4 text-[13px] text-[#475569]" aria-live="polite">{o.waitingFor}</p>
        {buttons.length > 0 && (
          <div className="mb-3 flex flex-col gap-2">
            {buttons.map((a) => (
              <button key={a} type="button" disabled={busy} onClick={() => onPress(a)}
                className={`press inline-flex min-h-10 w-full items-center justify-center rounded-xl px-4 text-[14px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] disabled:opacity-50 ${PRIMARY.includes(a) ? "bg-[#0A0F24] text-white hover:bg-[#151e42]" : a === "dispute" || a === "cancel" ? "border border-[#E2E8F0] bg-white text-rose-700 hover:bg-rose-50" : "border border-[#E2E8F0] bg-white text-[#0A0F24] hover:bg-[#F8FAFC]"}`}>{ACTION_COPY[a].label}</button>
            ))}
          </div>
        )}
        <button type="button" onClick={summary} className="press inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 text-[14px] font-semibold text-[#0A0F24] hover:bg-[#F8FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]"><Download className="h-4 w-4" aria-hidden />Download summary</button>
      </div>
      <p className="px-2 text-center text-[13px] text-[#475569]">{side === "creator" ? "The brand pays MUSHIN before you start. MUSHIN pays you after the brand approves your post." : "Your deposit is held by MUSHIN and released to the creator after you approve the post."}</p>
    </aside>
  );
}
