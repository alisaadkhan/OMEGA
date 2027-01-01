import { useMemo, useState } from "react";
import { MessageSquare, Search, ShieldCheck } from "lucide-react";
import type { CreatorStudio } from "@mushin/contracts";
import { useCreatorThreads } from "../../api/creator";
import { useDeals } from "../../api/escrow";
import { rupees } from "../orders/deal-copy";
import { RatingBadge } from "../orders/Reviews";
import { Workroom } from "../orders/Workroom";
import { Note, ErrorNote } from "./parts";
import { Thread } from "./PortalInbox";
import { PageHead } from "./Shell";
import { Card, DealPill, Monogram, Pill, ago, isActiveDeal } from "./ui";
import type { CreatorView } from "./views";

/**
 * Deals & Messages (owner's mockup, 30 Dec): brand deals and brand conversations in one list with filters and search.
 * A deal opens as its own page (Open Deal); a conversation opens beside the list on a wide screen, below it on a phone.
 */
type Filter = "all" | "active" | "offers" | "reply";
const FILTERS: [Filter, string][] = [["all", "All"], ["active", "Active deals"], ["offers", "Offers"], ["reply", "Needs reply"]];
type Row = { kind: "deal" | "thread"; id: string; who: string; title: string; at: string; amount: number | null; status?: Parameters<typeof DealPill>[0]["status"]; preview: string; needsReply: boolean; rating?: { average: number | null; count: number } };

export function DealsInbox({ studio, view, id, go }: { studio: CreatorStudio; view: "orders" | "messages"; id: string | null; go: (v: CreatorView, id?: string) => void }) {
  const messagesOpen = studio.verified && !studio.protectedMinor;
  const deals = useDeals("creator");
  const threads = useCreatorThreads(messagesOpen);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const rows = useMemo<Row[]>(() => [
    ...(deals.data?.orders ?? []).map((o) => ({ kind: "deal" as const, id: o.id, who: o.brand.name, title: o.title, at: o.updatedAt, amount: o.netMinor, status: o.status, preview: o.waitingFor, needsReply: false, rating: { average: o.counterpartRating.average ?? null, count: o.counterpartRating.count } })),
    ...(threads.data?.threads ?? []).map((t) => {
      const last = t.messages.at(-1);
      return { kind: "thread" as const, id: t.id, who: t.brand, title: t.subject, at: t.lastMessageAt, amount: null, preview: last ? `${last.from === "creator" ? "You: " : ""}${last.body}` : "", needsReply: last?.from === "brand" };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at)), [deals.data, threads.data]);

  if (view === "orders" && id) return <><h1 className="sr-only">Deal</h1><Workroom side="creator" id={id} onBack={() => go("orders")} /></>;

  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => (filter === "all" || (filter === "active" ? r.kind === "deal" && r.status && isActiveDeal(r.status) : filter === "offers" ? r.status === "offer_sent" : r.needsReply))
    && (!q || `${r.who} ${r.title}`.toLowerCase().includes(q)));
  const liveMoney = deals.data?.liveMoney;
  const thread = view === "messages" && id ? id : null;
  const loading = deals.isPending || (messagesOpen && threads.isPending);
  const error = deals.error ?? threads.error;

  return (
    <div>
      <PageHead title="Deals & Messages" sub={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFEFF] px-3 py-1 text-[11px] font-semibold text-[#0E7490]"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />Payment protection{liveMoney === false ? " · Test mode" : " active"}</span>} />
      <div className="rise mb-6 flex flex-col justify-between gap-3 md:flex-row md:items-center" style={{ ["--i" as string]: 1 }}>
        <div role="group" aria-label="Show" className="no-scrollbar flex items-center gap-2 overflow-x-auto py-0.5">
          {FILTERS.map(([f, label]) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={`press shrink-0 rounded-full px-4 py-2 text-[12px] font-semibold ${filter === f ? "bg-[#0A0F24] text-white" : "border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0A0F24]"}`}>{label}</button>
          ))}
        </div>
        <label className="relative w-full md:w-72">
          <span className="sr-only">Search brand or deal</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569]" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search brand or deal…" className="w-full rounded-xl border border-[#E2E8F0] bg-white py-2 pl-10 pr-4 text-[14px] text-[#0A0F24] placeholder:text-[#475569] focus:border-[#0E7490] focus:outline-none focus:ring-2 focus:ring-[#06B6D4]/30" />
        </label>
      </div>
      {!messagesOpen && <div className="mb-4"><Note tone="info">{studio.protectedMinor ? "Messages stay closed until MUSHIN staff review this account." : "Confirm one of your accounts to read brand messages."}</Note></div>}
      {threads.data?.closedReason && <div className="mb-4"><Note tone="info">{threads.data.closedReason}</Note></div>}
      <Card className="grid min-h-[520px] grid-cols-1 overflow-hidden lg:grid-cols-12" label="Conversations">
        <div className={`flex flex-col border-b border-[#E2E8F0] lg:col-span-4 lg:border-b-0 lg:border-r ${thread ? "hidden lg:flex" : ""}`}>
          <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
            <span className="text-[12px] font-semibold text-[#475569] tabular-nums">Conversations ({shown.length})</span>
            {studio.unreadMessages > 0 && <span className="text-[11px] font-semibold text-[#0E7490] tabular-nums">{studio.unreadMessages} unread</span>}
          </div>
          {loading ? <div className="space-y-3 p-5" role="status" aria-label="Loading">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-16 rounded-xl" />)}</div>
            : error ? <div className="p-5"><ErrorNote error={error} onRetry={() => { void deals.refetch(); if (messagesOpen) void threads.refetch(); }} /></div>
            : shown.length === 0 ? <p className="p-6 text-center text-[13px] text-[#475569]">{rows.length === 0 ? "No deals or messages yet. When a brand sends you an offer or a message, it shows here." : "Nothing matches."}</p>
            : (
              <ul className="flex-1 divide-y divide-[#E2E8F0] overflow-y-auto">
                {shown.map((r, i) => {
                  const selected = r.kind === "thread" && r.id === thread;
                  return (
                    <li key={`${r.kind}-${r.id}`} className="rise" style={{ ["--i" as string]: Math.min(i, 8) }}>
                      <button type="button" onClick={() => go(r.kind === "deal" ? "orders" : "messages", r.id)} aria-current={selected ? "true" : undefined}
                        className={`flex w-full items-start gap-3 border-l-4 px-5 py-4 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#06B6D4] ${selected ? "border-[#06B6D4] bg-[#F1F5F9]" : "border-transparent hover:bg-[#F8FAFC]"}`}>
                        <Monogram name={r.who} size={40} dark={r.needsReply} />
                        <span className="min-w-0 flex-1">
                          <span className="mb-1 flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-1.5"><span className="truncate text-[15px] font-semibold text-[#0A0F24]">{r.who}</span>{r.rating && <RatingBadge average={r.rating.average} count={r.rating.count} className="shrink-0 text-[10px]" />}</span><span className={`shrink-0 text-[12px] tabular-nums ${r.needsReply ? "font-semibold text-[#0E7490]" : "text-[#475569]"}`}>{ago(r.at)}</span></span>
                          <span className="mb-1.5 flex items-center justify-between gap-2">
                            {r.status ? <DealPill status={r.status} /> : <Pill><MessageSquare className="h-3 w-3" aria-hidden />Message</Pill>}
                            {r.amount !== null && <span className="text-[12px] font-semibold text-[#0A0F24] tabular-nums">{rupees(r.amount)}</span>}
                          </span>
                          <span className="block truncate text-[13px] font-semibold text-[#0A0F24]">{r.title}</span>
                          {r.preview && <span className={`block truncate text-[13px] ${r.needsReply ? "font-medium text-[#0A0F24]" : "text-[#475569]"}`}>{r.preview}</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
        </div>
        <div className={`min-w-0 bg-[#F8FAFC]/50 lg:col-span-8 ${thread ? "" : "hidden lg:block"}`}>
          {thread ? <div key={thread} className="rise p-5 sm:p-6"><Thread id={thread} onBack={() => go("messages")} /></div> : (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 p-8 text-center">
              <MessageSquare className="h-7 w-7 text-[#475569]" aria-hidden />
              <p className="text-[15px] font-semibold text-[#0A0F24]">Choose a deal or a conversation</p>
              <p className="max-w-sm text-[13px] text-[#475569]">Deals open on their own page. Messages open here. Keep every file and message inside MUSHIN so your payment stays protected.</p>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
