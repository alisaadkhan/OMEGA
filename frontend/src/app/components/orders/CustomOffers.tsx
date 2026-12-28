import { useState } from "react";
import { FileSignature } from "lucide-react";
import type { CustomOffer } from "@mushin/contracts";
import { useBrandOfferActions, useBrandOffers, useCreatorOfferActions, useCreatorOffers, useDealPolicy } from "../../api/escrow";
import { navigate } from "../../lib/route";
import { creatorPath } from "../creator/views";
import { BTN_PRIMARY, BTN_QUIET, Dialog, INPUT, Note, errorText } from "../creator/parts";
import { breakdown, percent, rupees, rupeesToMinor } from "./deal-copy";

/**
 * Custom offers (scope C.4.7, 0162). The creator proposes terms inside a brand conversation; the brand declines or
 * accepts, and accepting creates an ordinary order the creator then accepts. No money moves until the brand's deposit
 * is verified by MUSHIN staff, and nothing opens while escrow payments are off.
 */
const STATUS: Record<CustomOffer["status"], string> = { sent: "Waiting for the brand", withdrawn: "Withdrawn", declined: "Declined by the brand", accepted: "Accepted: an order was created" };

function OfferCard({ o, children }: { o: CustomOffer; children?: React.ReactNode }) {
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3 text-[13px] text-slate-800">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-slate-900">{o.title}</p>
        <p className="font-bold tabular-nums">{rupees(o.amountMinor)}</p>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-slate-700">{o.brief}</p>
      <p className="mt-1 text-[12px] text-slate-600">Delivery within {o.dueDays} day{o.dueDays === 1 ? "" : "s"} · {o.revisionsAllowed} revision{o.revisionsAllowed === 1 ? "" : "s"} · {STATUS[o.status]}</p>
      {children}
    </li>
  );
}

/** Creator side, inside one conversation: the offers sent here and a form to send a new one. */
export function CreatorOffers({ approachId }: { approachId: string }) {
  const list = useCreatorOffers();
  const act = useCreatorOfferActions();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: "", brief: "", price: "", days: "7", revisions: "1" });
  const mine = (list.data?.offers ?? []).filter((o) => o.approachId === approachId);
  const hasOpen = mine.some((o) => o.status === "sent");
  const amountMinor = rupeesToMinor(f.price);
  const days = Number(f.days);
  const revisions = Number(f.revisions);
  const invalid = f.title.trim().length < 3 || f.brief.trim().length < 10 || !amountMinor || amountMinor < 100 || !(days >= 1 && days <= 365) || !(revisions >= 0 && revisions <= 10);
  if (list.isPending) return null;
  return (
    <div className="space-y-2">
      {mine.length > 0 && <ul className="space-y-2" aria-label="Your custom offers">{mine.map((o) => (
        <OfferCard key={o.id} o={o}>
          {o.status === "sent" && <button type="button" disabled={act.withdraw.isPending} onClick={() => act.withdraw.mutate(o.id)} className={`${BTN_QUIET} mt-2`}>Withdraw</button>}
          {o.status === "accepted" && <button type="button" onClick={() => navigate(creatorPath("orders"))} className={`${BTN_QUIET} mt-2`}>Open the order</button>}
        </OfferCard>
      ))}</ul>}
      {list.data?.liveMoney === false ? <Note tone="info">Custom offers open with escrow payments, once MUSHIN confirms the fees and terms.</Note>
        : !hasOpen && <button type="button" onClick={() => setOpen(true)} className={BTN_QUIET}><FileSignature className="h-4 w-4" aria-hidden />Send a custom offer</button>}
      {act.withdraw.error && <Note tone="error">{errorText(act.withdraw.error)}</Note>}
      {open && (
        <Dialog label="Send a custom offer" onClose={() => setOpen(false)}>
          <form className="space-y-3" onSubmit={(e) => {
            e.preventDefault();
            if (invalid || !amountMinor) return;
            act.send.mutate({ approachId, title: f.title.trim(), brief: f.brief.trim(), amountMinor, dueDays: days, revisionsAllowed: revisions }, { onSuccess: () => setOpen(false) });
          }}>
            <label className="block text-[13px] font-semibold text-slate-800">Title<input value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} className={`${INPUT} mt-1`} placeholder="Two reels for your launch" /></label>
            <label className="block text-[13px] font-semibold text-slate-800">What you will deliver<textarea value={f.brief} rows={4} maxLength={4000} onChange={(e) => setF({ ...f, brief: e.target.value })} className={`${INPUT} mt-1 resize-y`} /></label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block text-[13px] font-semibold text-slate-800">Price (Rs)<input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className={`${INPUT} mt-1 tabular-nums`} placeholder="50,000" /></label>
              <label className="block text-[13px] font-semibold text-slate-800">Days<input inputMode="numeric" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} className={`${INPUT} mt-1 tabular-nums`} /></label>
              <label className="block text-[13px] font-semibold text-slate-800">Revisions<input inputMode="numeric" value={f.revisions} onChange={(e) => setF({ ...f, revisions: e.target.value })} className={`${INPUT} mt-1 tabular-nums`} /></label>
            </div>
            <p className="text-[12px] text-slate-600">The brand sees this offer in the conversation. If they accept, MUSHIN creates an order with these terms and you accept it as usual; you are paid through escrow after the work is approved. Contact details are hidden.</p>
            {act.send.error && <Note tone="error">{errorText(act.send.error)}</Note>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className={BTN_QUIET}>Cancel</button>
              <button type="submit" disabled={invalid || act.send.isPending} className={BTN_PRIMARY}>{act.send.isPending ? "Sending…" : "Send offer"}</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

/** Brand side, inside one Approach conversation: the creator's offers, with Decline and Accept. */
export function BrandCustomOffers({ approachId, canManage }: { approachId: string; canManage: boolean }) {
  const list = useBrandOffers(approachId);
  const policy = useDealPolicy().data;
  const act = useBrandOfferActions(approachId);
  const [confirm, setConfirm] = useState<CustomOffer | null>(null);
  const [ticked, setTicked] = useState(false);
  const offers = list.data?.offers ?? [];
  if (offers.length === 0) return null;
  const split = confirm && policy?.commissionBps !== null && policy ? breakdown(confirm.amountMinor, policy.commissionBps ?? 0, policy.taxBps) : null;
  return (
    <section aria-label="Custom offers from the creator" className="space-y-2">
      <h3 className="text-[13px] font-bold text-slate-900">Custom offers from the creator</h3>
      <ul className="space-y-2">{offers.map((o) => (
        <OfferCard key={o.id} o={o}>
          {o.status === "sent" && canManage && list.data?.liveMoney && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => { setConfirm(o); setTicked(false); }} className={BTN_PRIMARY}>Accept and create order</button>
              <button type="button" disabled={act.decline.isPending} onClick={() => act.decline.mutate(o.id)} className={BTN_QUIET}>Decline</button>
            </div>
          )}
          {o.status === "sent" && !canManage && <p className="mt-2 text-[12px] text-slate-600">The workspace owner or an admin can accept or decline it.</p>}
          {o.status === "accepted" && <button type="button" onClick={() => navigate("dashboard/orders")} className={`${BTN_QUIET} mt-2`}>Open the order</button>}
        </OfferCard>
      ))}</ul>
      {act.decline.error && <Note tone="error">{errorText(act.decline.error)}</Note>}
      {confirm && (
        <Dialog label="Accept the custom offer" onClose={() => setConfirm(null)}>
          <div className="space-y-3 text-[13px] text-slate-800">
            <p>An order is created with exactly these terms and sent to the creator to accept. You then send your deposit; MUSHIN holds it until you approve the work.</p>
            {split && policy && (
              <dl className="grid grid-cols-2 gap-1 rounded-xl bg-slate-50 p-3 tabular-nums">
                <dt>You pay</dt><dd className="text-right font-semibold">{rupees(split.grossMinor)}</dd>
                <dt>MUSHIN commission ({percent(policy.commissionBps ?? 0)}, from the creator's side)</dt><dd className="text-right">{rupees(split.commissionMinor)}</dd>
                <dt>Tax withheld ({percent(policy.taxBps)})</dt><dd className="text-right">{rupees(split.taxMinor)}</dd>
                <dt>The creator receives</dt><dd className="text-right font-semibold">{rupees(split.netMinor)}</dd>
              </dl>
            )}
            <label className="flex items-start gap-2"><input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5" />I read the breakdown and the escrow terms.</label>
            {act.accept.error && <Note tone="error">{errorText(act.accept.error)}</Note>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirm(null)} className={BTN_QUIET}>Cancel</button>
              <button type="button" disabled={!ticked || act.accept.isPending} onClick={() => act.accept.mutate(confirm.id, { onSuccess: () => setConfirm(null) })} className={BTN_PRIMARY}>
                {act.accept.isPending ? "Creating…" : "Accept and create order"}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
