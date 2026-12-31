import { useState } from "react";
import type { OrderSummary } from "@mushin/contracts";
import { useDeals, type Side } from "../../api/escrow";
import { BTN_CYAN, Note, errorText } from "../creator/parts";
import { useAuth } from "../../auth/AuthContext";
import { canManageDeals, rupees } from "./deal-copy";
import { RatingBadge } from "./Reviews";
import { Workroom } from "./Workroom";
import { StatusChip } from "./WorkroomParts";
import { Checkout } from "./SendOffer";

/** Orders list and workroom (Stage 3), the same page on the brand dashboard and in the creator portal. */
function OrderRow({ o, side, onOpen }: { o: OrderSummary; side: Side; onOpen: () => void }) {
  const who = side === "brand" ? o.creator.name : o.brand.name;
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold text-slate-900">{o.title}</p>
          <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[12.5px] text-slate-600"><span className="truncate">{who}</span><RatingBadge average={o.counterpartRating.average} count={o.counterpartRating.count} className="shrink-0" /><span className="truncate">{o.waitingFor}</span></p>
        </div>
        <span className="text-[13.5px] font-bold tabular-nums text-slate-900">{rupees(side === "brand" ? o.grossMinor : o.netMinor)}</span>
        <StatusChip status={o.status} />
      </button>
    </li>
  );
}

export function Orders({ side, initialId = null }: { side: Side; initialId?: string | null }) {
  const [open, setOpen] = useState<string | null>(initialId);
  const q = useDeals(side);
  if (open) return <Workroom side={side} id={open} onBack={() => setOpen(null)} />;
  const list = q.data?.orders ?? [];
  return (
    <div className="space-y-4">
      {q.data && !q.data.liveMoney && (
        <Note tone="info">Funded orders through MUSHIN escrow are not open yet. MUSHIN opens them once the founder confirms the fees and terms; no money moves until then.</Note>
      )}
      {q.isPending && <p className="text-sm text-slate-500" role="status">Loading orders…</p>}
      {q.error && <Note tone="error">{errorText(q.error)}</Note>}
      {q.data && list.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-[13.5px] text-slate-600">
          {side === "brand" ? "No orders yet. Open a creator's profile and choose “Start a funded order”." : "No orders yet. When a brand sends you a funded offer, it appears here."}
        </p>
      )}
      <ul className="space-y-2.5">{list.map((o) => <OrderRow key={o.id} o={o} side={side} onOpen={() => setOpen(o.id)} />)}</ul>
    </div>
  );
}

/** The button on a creator's profile that opens the checkout. */
export function FundedOrderButton({ creatorId, creatorName, claimed, onCreated }: { creatorId: string; creatorName: string; claimed: boolean; onCreated?: (orderId: string) => void }) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  if (!canManageDeals(user?.role)) return <p className="text-[12.5px] text-slate-600">The workspace owner or an admin can start a funded order with this creator.</p>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={BTN_CYAN}>Start a funded order</button>
      {open && <Checkout creatorId={creatorId} creatorName={creatorName} claimed={claimed} onClose={() => setOpen(false)} onCreated={(id) => { setOpen(false); onCreated?.(id); }} />}
    </>
  );
}
