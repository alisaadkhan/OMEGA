import { useState } from "react";
import { Landmark, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useCreatorMarketplace } from "../../api/creator";
import { useCreateOffer, useDealPolicy } from "../../api/escrow";
import { BTN_PRIMARY, BTN_QUIET, Dialog, INPUT, Note, errorText } from "../creator/parts";
import { breakdown, percent, rupees, rupeesToMinor } from "./deal-copy";
import { ContactRule, Field } from "./WorkroomParts";

/**
 * Send Offer (owner's "Send Offer & Pay Deposit" mockup, 30 Dec; spec D.3): pick one of the creator's own packages or
 * build milestones, add the brief, read the full breakdown, accept the terms, send. The deposit itself is paid after the
 * creator accepts, by bank transfer with a receipt, from the deal page; this form never asks for money or bank details.
 */
type Draft = { title: string; amount: string; dueDate: string };
const blank = (): Draft => ({ title: "", amount: "", dueDate: "" });
const CARD = "rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm";

export function Checkout({ creatorId, creatorName, claimed, onClose, onCreated }: { creatorId: string; creatorName: string; claimed: boolean; onClose: () => void; onCreated: (orderId: string) => void }) {
  const policy = useDealPolicy();
  const create = useCreateOffer();
  const packages = useCreatorMarketplace(creatorId).data?.rateCard ?? [];
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [usage, setUsage] = useState("");
  const [revisions, setRevisions] = useState(1);
  const [parts, setParts] = useState<Draft[]>([blank()]);
  const [picked, setPicked] = useState<number | null>(null);
  const [terms, setTerms] = useState(false);
  const p = policy.data;
  const amounts = parts.map((x) => rupeesToMinor(x.amount));
  const gross = amounts.reduce<number>((s, a) => s + (a ?? 0), 0);
  const split = p && p.commissionBps !== null ? breakdown(gross, p.commissionBps, p.taxBps) : null;
  const valid = title.trim().length >= 3 && brief.trim().length >= 10 && parts.every((x, i) => x.title.trim().length >= 2 && (amounts[i] ?? 0) >= 100) && terms;
  const set = (i: number, k: keyof Draft, v: string) => { setPicked(null); setParts(parts.map((x, j) => (j === i ? { ...x, [k]: v } : x))); };
  const pick = (i: number) => {
    const t = packages[i];
    if (!t) return;
    setPicked(i);
    setParts([{ title: t.service, amount: String(t.amount), dueDate: "" }]);
    if (t.revisions !== null) setRevisions(Math.min(3, t.revisions));
    if (!usage && t.usageRights) setUsage(t.usageRights);
  };
  const submit = () => create.mutate({
    creatorId, title: title.trim(), brief: brief.trim(), usageRights: usage.trim(), revisionsAllowed: revisions, acceptTerms: true,
    milestones: parts.map((x, i) => ({ title: x.title.trim(), amountMinor: amounts[i] ?? 0, dueDate: x.dueDate || null })),
  }, { onSuccess: (room) => onCreated(room.order.id) });

  return (
    <Dialog label={`Funded order with ${creatorName}`} onClose={onClose} wide>
      {!p ? <p className="text-sm text-slate-500" role="status">Loading the terms…</p> : !p.liveMoney || p.commissionBps === null ? (
        <Note tone="info">Funded orders open once MUSHIN's founder confirms the commission and the escrow terms. Nothing can be paid yet.</Note>
      ) : (
        <form className="grid gap-5 lg:grid-cols-12" onSubmit={(e) => { e.preventDefault(); if (valid) submit(); }}>
          <div className="space-y-5 lg:col-span-8">
            {!claimed && <Note tone="warn">{creatorName} has not claimed their MUSHIN profile yet. You can fund the order now: MUSHIN holds the deposit for {p.unclaimedExpiryDays} days for them to claim it, and refunds it in full if they don't.</Note>}
            <section className={`${CARD} space-y-3`} aria-labelledby="so-1">
              <h3 id="so-1" className="text-[18px] font-semibold text-[#0A0F24]">1. Choose a package or build milestones</h3>
              {packages.length > 0 && (
                <fieldset className="space-y-2">
                  <legend className="mb-1 text-[13px] font-semibold text-slate-800">{creatorName}'s packages</legend>
                  {packages.map((t, i) => (
                    <label key={i} className={`press flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3.5 ${picked === i ? "border-[#0A0F24] bg-[#F8FAFC]" : "border-[#E2E8F0] hover:border-[#CBD5E1]"}`}>
                      <span className="flex items-center gap-3"><input type="radio" name="package" checked={picked === i} onChange={() => pick(i)} className="h-4 w-4 accent-[#0A0F24]" />
                        <span><span className="block text-[14px] font-semibold text-[#0A0F24]">{t.service}</span>{t.turnaroundDays && <span className="text-[12px] text-[#475569]">Delivery in {t.turnaroundDays} days</span>}</span></span>
                      <span className="text-[15px] font-semibold text-[#0A0F24] tabular-nums">{t.amountLabel ?? rupees(t.amount * 100)}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              <fieldset className="space-y-2.5">
                <legend className="mb-1 text-[13px] font-semibold text-slate-800">Milestones</legend>
                {parts.map((x, i) => (
                  <div key={i} className="grid gap-2 rounded-xl border border-[#E2E8F0] p-3 sm:grid-cols-[1fr_8rem_9rem_auto]">
                    <input aria-label={`Milestone ${i + 1} title`} value={x.title} onChange={(e) => set(i, "title", e.target.value)} className={INPUT} placeholder="1 reel + 3 stories" maxLength={160} />
                    <input aria-label={`Milestone ${i + 1} amount in rupees`} inputMode="decimal" value={x.amount} onChange={(e) => set(i, "amount", e.target.value)} className={`${INPUT} tabular-nums`} placeholder="Rs 25,000" />
                    <input aria-label={`Milestone ${i + 1} due date`} type="date" value={x.dueDate} onChange={(e) => set(i, "dueDate", e.target.value)} className={INPUT} />
                    <button type="button" aria-label={`Remove milestone ${i + 1}`} disabled={parts.length === 1} onClick={() => setParts(parts.filter((_, j) => j !== i))} className={BTN_QUIET}><Trash2 className="h-4 w-4" aria-hidden /></button>
                  </div>
                ))}
                {parts.length < 20 && <button type="button" onClick={() => { setPicked(null); setParts([...parts, blank()]); }} className={BTN_QUIET}><Plus className="h-4 w-4" aria-hidden />Add a milestone</button>}
              </fieldset>
            </section>
            <section className={`${CARD} space-y-3.5`} aria-labelledby="so-2">
              <h3 id="so-2" className="text-[18px] font-semibold text-[#0A0F24]">2. Brief &amp; terms</h3>
              <Field label="Order title">{(id) => <input id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} className={INPUT} placeholder="Ramadan launch reel" />}</Field>
              <Field label="Brief" hint="what to make, where it is posted">{(id) => <textarea id={id} rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={4000} className={`${INPUT} resize-y`} />}</Field>
              <ContactRule />
              <div className="grid gap-3.5 sm:grid-cols-2">
                <Field label="Usage rights" hint="optional">{(id) => <input id={id} value={usage} onChange={(e) => setUsage(e.target.value)} maxLength={500} className={INPUT} placeholder="Organic use on our pages for 6 months" />}</Field>
                <Field label="Revisions included">{(id) => <select id={id} value={revisions} onChange={(e) => setRevisions(Number(e.target.value))} className={INPUT}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</select>}</Field>
              </div>
            </section>
            <label className="flex cursor-pointer items-start gap-2 px-1 text-[13px] text-slate-800">
              <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0A0F24]" />
              <span>I pay the full total to MUSHIN, who hold it until I approve the work (approved automatically {p.autoReleaseHours} hours after delivery unless I ask for a revision or open a dispute). A full refund is possible before work starts. I agree to MUSHIN's <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-[#0E7490] underline">Terms</a>.</span>
            </label>
          </div>
          <aside className="lg:col-span-4">
            <div className={`${CARD} space-y-4 lg:sticky lg:top-0`}>
              <div className="flex items-center justify-between"><h3 className="text-[18px] font-semibold text-[#0A0F24]">Summary</h3><ShieldCheck className="h-5 w-5 text-[#0E7490]" aria-hidden /></div>
              <dl className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0] text-[13px]">
                {split ? ([["You pay", split.grossMinor], [`MUSHIN commission (${percent(p.commissionBps ?? 0)}, included)`, split.commissionMinor], ...(split.taxMinor ? [[`Tax withheld (${percent(p.taxBps)})`, split.taxMinor]] : []), [`${creatorName} receives`, split.netMinor]] as [string, number][]).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 py-2.5"><dt className="text-[#475569]">{k}</dt><dd className="font-semibold tabular-nums text-[#0A0F24]">{rupees(v)}</dd></div>
                )) : <div className="py-2.5 text-[#475569]">Add an amount to see the breakdown.</div>}
              </dl>
              <div className="flex items-baseline justify-between"><span className="text-[15px] font-semibold text-[#0A0F24]">Total deposit</span><span className="text-[22px] font-bold tabular-nums text-[#0A0F24]">{rupees(gross)}</span></div>
              <p className="flex items-start gap-2 rounded-xl bg-[#F8FAFC] p-3 text-[12px] text-[#475569]"><Landmark className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />After {creatorName} accepts, you pay the deposit by bank transfer to MUSHIN and send the receipt from the deal page. MUSHIN never asks for payment by email or message.</p>
              {create.error && <Note tone="error">{errorText(create.error)}</Note>}
              <button type="submit" disabled={!valid || create.isPending} className={`${BTN_PRIMARY} w-full`}>{create.isPending ? "Sending…" : "Send funded offer"}</button>
              <button type="button" onClick={onClose} className={`${BTN_QUIET} w-full`}>Cancel</button>
            </div>
          </aside>
        </form>
      )}
    </Dialog>
  );
}
