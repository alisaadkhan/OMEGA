import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { OrderSummary } from "@mushin/contracts";
import { useCreateOffer, useDealPolicy, useDeals, type Side } from "../../api/escrow";
import { BTN_CYAN, BTN_PRIMARY, BTN_QUIET, Dialog, INPUT, Note, errorText } from "../creator/parts";
import { useAuth } from "../../auth/AuthContext";
import { breakdown, canManageDeals, percent, rupees, rupeesToMinor } from "./deal-copy";
import { RatingBadge } from "./Reviews";
import { Workroom } from "./Workroom";
import { ContactRule, Field, StatusChip } from "./WorkroomParts";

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

type Draft = { title: string; amount: string; dueDate: string };

/** Brand checkout (spec D.3): milestones, the full breakdown, the escrow terms, then the offer is sent. */
export function Checkout({ creatorId, creatorName, claimed, onClose, onCreated }: { creatorId: string; creatorName: string; claimed: boolean; onClose: () => void; onCreated: (orderId: string) => void }) {
  const policy = useDealPolicy();
  const create = useCreateOffer();
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [usage, setUsage] = useState("");
  const [revisions, setRevisions] = useState(1);
  const [parts, setParts] = useState<Draft[]>([{ title: "", amount: "", dueDate: "" }]);
  const [terms, setTerms] = useState(false);
  const p = policy.data;
  const amounts = parts.map((x) => rupeesToMinor(x.amount));
  const gross = amounts.reduce<number>((s, a) => s + (a ?? 0), 0);
  const split = p && p.commissionBps !== null ? breakdown(gross, p.commissionBps, p.taxBps) : null;
  const valid = title.trim().length >= 3 && brief.trim().length >= 10 && parts.every((x, i) => x.title.trim().length >= 2 && (amounts[i] ?? 0) >= 100) && terms;
  const set = (i: number, k: keyof Draft, v: string) => setParts(parts.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const submit = () => create.mutate({
    creatorId, title: title.trim(), brief: brief.trim(), usageRights: usage.trim(), revisionsAllowed: revisions, acceptTerms: true,
    milestones: parts.map((x, i) => ({ title: x.title.trim(), amountMinor: amounts[i] ?? 0, dueDate: x.dueDate || null })),
  }, { onSuccess: (room) => onCreated(room.order.id) });
  return (
    <Dialog label={`Funded order with ${creatorName}`} onClose={onClose}>
      {!p ? <p className="text-sm text-slate-500" role="status">Loading the terms…</p> : !p.liveMoney || p.commissionBps === null ? (
        <Note tone="info">Funded orders open once MUSHIN's founder confirms the commission and the escrow terms. Nothing can be paid yet.</Note>
      ) : (
        <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); if (valid) submit(); }}>
          {!claimed && <Note tone="warn">{creatorName} has not claimed their MUSHIN profile yet. You can fund the order now: MUSHIN holds the deposit for {p.unclaimedExpiryDays} days for them to claim it, and refunds it in full if they don't.</Note>}
          <Field label="Order title">{(id) => <input id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} className={INPUT} placeholder="Ramadan launch reel" />}</Field>
          <Field label="Brief" hint="what to make, where it is posted">{(id) => <textarea id={id} rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={4000} className={`${INPUT} resize-y`} />}</Field>
          <ContactRule />
          <Field label="Usage rights" hint="optional">{(id) => <input id={id} value={usage} onChange={(e) => setUsage(e.target.value)} maxLength={500} className={INPUT} placeholder="Organic use on our pages for 6 months" />}</Field>
          <Field label="Revisions included">{(id) => <select id={id} value={revisions} onChange={(e) => setRevisions(Number(e.target.value))} className={INPUT}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</select>}</Field>
          <fieldset className="space-y-2.5">
            <legend className="mb-1 text-[13px] font-semibold text-slate-800">Milestones</legend>
            {parts.map((x, i) => (
              <div key={i} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_8rem_9rem_auto]">
                <input aria-label={`Milestone ${i + 1} title`} value={x.title} onChange={(e) => set(i, "title", e.target.value)} className={INPUT} placeholder="1 reel + 3 stories" maxLength={160} />
                <input aria-label={`Milestone ${i + 1} amount in rupees`} inputMode="decimal" value={x.amount} onChange={(e) => set(i, "amount", e.target.value)} className={INPUT} placeholder="Rs 25,000" />
                <input aria-label={`Milestone ${i + 1} due date`} type="date" value={x.dueDate} onChange={(e) => set(i, "dueDate", e.target.value)} className={INPUT} />
                <button type="button" aria-label={`Remove milestone ${i + 1}`} disabled={parts.length === 1} onClick={() => setParts(parts.filter((_, j) => j !== i))} className={BTN_QUIET}><Trash2 className="h-4 w-4" aria-hidden /></button>
              </div>
            ))}
            {parts.length < 20 && <button type="button" onClick={() => setParts([...parts, { title: "", amount: "", dueDate: "" }])} className={BTN_QUIET}><Plus className="h-4 w-4" aria-hidden />Add a milestone</button>}
          </fieldset>
          {split && gross > 0 && (
            <dl className="divide-y divide-slate-100 rounded-xl bg-slate-50 text-[13px]">
              {([["You pay", split.grossMinor], [`MUSHIN commission (${percent(p.commissionBps ?? 0)}, included)`, split.commissionMinor], ...(split.taxMinor ? [[`Tax withheld (${percent(p.taxBps)})`, split.taxMinor]] : []), [`${creatorName} receives`, split.netMinor]] as [string, number][]).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 px-3.5 py-2"><dt className="text-slate-600">{k}</dt><dd className="font-semibold tabular-nums text-slate-900">{rupees(v)}</dd></div>
              ))}
            </dl>
          )}
          <label className="flex cursor-pointer items-start gap-2 text-[13px] text-slate-800">
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0E7490]" />
            <span>I pay the full total to MUSHIN, who hold it until I approve the work (approved automatically {p.autoReleaseHours} hours after delivery unless I ask for a revision or open a dispute). A full refund is possible before work starts. I agree to MUSHIN's <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-[#0E7490] underline">Terms</a>.</span>
          </label>
          {create.error && <Note tone="error">{errorText(create.error)}</Note>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={BTN_QUIET}>Cancel</button>
            <button type="submit" disabled={!valid || create.isPending} className={BTN_PRIMARY}>{create.isPending ? "Sending…" : "Send funded offer"}</button>
          </div>
        </form>
      )}
    </Dialog>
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
