import type { ReactNode } from "react";
import type { OrderSummary } from "@mushin/contracts";
import { STATUS_COPY } from "../orders/deal-copy";

/**
 * Building blocks of the creator redesign (owner's mockups, 30 Dec): #F8FAFC canvas, white rounded-2xl cards with a
 * #E2E8F0 border, #0A0F24 headings and buttons, #06B6D4 only for accents and bars, #0E7490 for cyan text on white,
 * #ECFEFF soft tint, #475569 muted text, amber #FFFBEB / #92400E for warnings only. Numbers are tabular.
 */
export function Card({ children, className = "", as: Tag = "section", label, style }: { children: ReactNode; className?: string; as?: "section" | "article" | "div" | "aside"; label?: string; style?: React.CSSProperties }) {
  return <Tag aria-label={label} style={style} className={`rounded-2xl border border-[#E2E8F0] bg-white shadow-sm ${className}`}>{children}</Tag>;
}

export type PillTone = "cyan" | "slate" | "amber" | "dark" | "rose";
const PILL: Record<PillTone, string> = {
  cyan: "bg-[#ECFEFF] text-[#0E7490]",
  slate: "bg-[#F1F5F9] text-[#475569]",
  amber: "bg-[#FFFBEB] text-[#92400E]",
  dark: "bg-[#0A0F24] text-white",
  rose: "bg-rose-50 text-rose-800",
};
export function Pill({ tone = "slate", children, className = "" }: { tone?: PillTone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${PILL[tone]} ${className}`}>{children}</span>;
}

type Status = OrderSummary["status"];
/** The creator's words for a deal's state, as in the mockups ("Paid & held", "In review"); others keep the shared label. */
const CREATOR_DEAL: Partial<Record<Status, [string, PillTone]>> = {
  offer_sent: ["New offer", "cyan"],
  awaiting_deposit: ["Waiting for deposit", "amber"],
  funded: ["Paid & held", "cyan"],
  in_progress: ["Paid & held", "cyan"],
  delivered: ["In review", "slate"],
  revision_requested: ["Changes asked", "amber"],
  clearing: ["Clearing", "slate"],
  payout_queued: ["Payout queued", "cyan"],
  paid: ["Paid out", "cyan"],
  disputed: ["In dispute", "rose"],
};
export const dealPill = (s: Status): [string, PillTone] => CREATOR_DEAL[s] ?? [STATUS_COPY[s].label, "slate"];
export function DealPill({ status }: { status: Status }) {
  const [label, tone] = dealPill(status);
  return <Pill tone={tone}>{label}</Pill>;
}

/** Deals still being worked on: an offer to answer, money held, or work in review. */
const ACTIVE: ReadonlySet<Status> = new Set(["offer_sent", "awaiting_deposit", "funded", "funded_awaiting_claim", "in_progress", "delivered", "revision_requested", "disputed"]);
export const isActiveDeal = (s: Status) => ACTIVE.has(s);

/** "2m ago", "3h ago", "2d ago", "1w ago", then the date. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604_800) return `${Math.floor(s / 86_400)}d ago`;
  if (s < 2_592_000) return `${Math.floor(s / 604_800)}w ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Two letters for a brand monogram ("Khaadi Studio" → "KS"). */
export const monogram = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
export function Monogram({ name, size = 36, dark = false }: { name: string; size?: number; dark?: boolean }) {
  return (
    <span aria-hidden style={{ width: size, height: size, fontSize: Math.max(10, size * 0.33) }}
      className={`inline-flex shrink-0 items-center justify-center rounded-xl font-semibold ${dark ? "bg-[#0A0F24] text-white" : "bg-[#ECFEFF] text-[#0E7490]"}`}>{monogram(name)}</span>
  );
}

/** A thin progress bar: cyan on #E2E8F0, width animated with transform so it stays cheap. */
export function Bar({ value, label, className = "" }: { value: number; label: string; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-[#E2E8F0] ${className}`} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-full origin-left rounded-full bg-[#06B6D4] transition-transform duration-300 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${v / 100})` }} />
    </div>
  );
}

export const CARD_BTN = "press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-[14px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] disabled:opacity-50";
export const BTN_DARK = `${CARD_BTN} bg-[#0A0F24] text-white hover:bg-[#151e42]`;
export const BTN_LIGHT = `${CARD_BTN} border border-[#E2E8F0] bg-white text-[#0A0F24] hover:bg-[#F8FAFC]`;
