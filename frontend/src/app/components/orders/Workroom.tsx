import { useState } from "react";
import { ArrowLeft, Clock, Landmark, ShieldCheck } from "lucide-react";
import { transferReferenceSchema, type DealAction, type Workroom as Room } from "@mushin/contracts";
import { fileToBase64, useDeal, useDealStep, type Side } from "../../api/escrow";
import { BANK_ACCOUNT } from "../dashboard/BankTransfer";
import { BTN_PRIMARY, BTN_QUIET, Dialog, INPUT, Note, Section, errorText } from "../creator/parts";
import { ACTION_COPY, dealNumber, rupees, timeLeft } from "./deal-copy";
import { DealAside, DealProgress } from "./DealSummary";
import { Changes, DisputePanel, Field, Milestones, Money, StatusChip, StepDialog, Timeline, type StepForm } from "./WorkroomParts";
import { DealReviews, RatingBadge, ReviewModal } from "./Reviews";
import { BrandProfile } from "./BrandProfile";

/**
 * The Order Workroom (Stage 3, spec D.3): one page for both sides of an escrow order. The server sends the steps this
 * person may take now (actions); the page only shows them. Money moves only after MUSHIN staff verify a transfer.
 */
const FORMS: Partial<Record<DealAction, StepForm>> = { deliver: "deliver", request_revision: "request_revision", dispute: "dispute", change_request: "change_request", decline: "decline" };
const DIRECT: Partial<Record<DealAction, string>> = { fund_now: "fund-now", cancel: "cancel", request_refund: "refund-request", approve: "approve", accept: "accept", start: "start" };
const TABS = [["work", "Work"], ["messages", "Messages"], ["changes", "Changes"], ["money", "Money"]] as const;
type Tab = (typeof TABS)[number][0];

function Banner({ room, side }: { room: Room; side: Side }) {
  const o = room.order;
  if (!room.liveMoney && ["offer_sent", "awaiting_deposit"].includes(o.status)) {
    return <Note tone="info">Escrow payments are not open yet. MUSHIN opens them once the founder confirms the fees and the escrow terms; until then no deposit can be made and nothing is charged.</Note>;
  }
  const secured = ["funded", "in_progress", "delivered", "revision_requested"].includes(o.status);
  if (secured && side === "creator") return <Note tone="ok"><span className="inline-flex items-center gap-1.5 font-semibold"><ShieldCheck className="h-4 w-4" aria-hidden />Funds secured with MUSHIN — safe to produce.</span></Note>;
  if (o.status === "delivered") {
    const left = timeLeft(o.autoCompleteAt);
    return <Note tone="warn"><span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" aria-hidden />{side === "brand" ? `Approve, ask for a revision or open a dispute${left ? ` within ${left}` : ""}. After that the delivery is approved automatically and the payment released.` : `The brand has ${left ?? "a short time"} to respond; then the payment is released automatically.`}</span></Note>;
  }
  if (o.status === "funded_awaiting_claim") {
    const left = timeLeft(o.claimExpiresAt);
    return <Note tone="warn">{side === "brand" ? `Your deposit is held by MUSHIN while the creator claims their profile${left ? ` (${left} left)` : ""}. If they don't, it is refunded in full.` : `A brand has funded this order. Accept it${left ? ` within ${left}` : ""} or the brand is refunded.`}</Note>;
  }
  if (o.status === "completed_payout_on_hold" && side === "creator") return <Note tone="warn">The payment is yours and waits for you: verify your account and add a payout method in Payouts.</Note>;
  if (o.refundRequestedAt && o.status === "funded") return <Note tone="info">The brand asked for a refund before work started. MUSHIN staff return the full deposit.</Note>;
  return null;
}

function DepositPanel({ room, onSent, busy, error, onSubmit }: { room: Room; onSent: () => void; busy: boolean; error: string | null; onSubmit: (body: unknown, done: () => void) => void }) {
  const [ref, setRef] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const send = async () => {
    if (!file) return;
    // The server checks the same rule; saying it here saves a round trip with a 2.5 MB photo.
    const checked = transferReferenceSchema.safeParse(ref);
    if (!checked.success) return setFileError(checked.error.issues[0]?.message ?? "Check the transfer reference.");
    try {
      onSubmit({ transferReference: ref.trim(), imageBase64: await fileToBase64(file) }, onSent);
    } catch (e) {
      setFileError(errorText(e));
    }
  };
  return (
    <Section title="Send the deposit" sub="Transfer the full order total to MUSHIN's account, then send a photo of the receipt. MUSHIN staff match it on the statement before the creator starts.">
      <div className="grid gap-4 sm:grid-cols-2">
        <dl className="space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-[13px]">
          <div className="mb-1 flex items-center gap-1.5 font-bold text-slate-900"><Landmark className="h-4 w-4" aria-hidden />{BANK_ACCOUNT.bank}</div>
          {[["Account title", BANK_ACCOUNT.title], ["IBAN", BANK_ACCOUNT.iban], ["Account number", BANK_ACCOUNT.account], ["Amount", rupees(room.order.grossMinor)], ["Reference to write", room.depositReference ?? ""]].map(([k, v]) => (
            <div key={k} className="flex flex-wrap justify-between gap-2"><dt className="text-slate-600">{k}</dt><dd className="font-mono font-semibold text-slate-900">{v}</dd></div>
          ))}
        </dl>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <Field label="Transfer reference" hint="as printed on your bank or wallet receipt">{(id) => <input id={id} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={200} className={INPUT} required minLength={3} />}</Field>
          <Field label="Receipt photo" hint="JPG, PNG or WebP, up to 2.5 MB">{(id) => <input id={id} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setFileError(null); }} className="block w-full text-[13px] text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-[13px] file:font-semibold" />}</Field>
          {(fileError || error) && <Note tone="error">{fileError ?? error}</Note>}
          <button type="submit" disabled={busy || ref.trim().length < 3 || !file} className={BTN_PRIMARY}>{busy ? "Sending…" : "Send receipt"}</button>
          <p className="text-[12px] text-slate-600">Never pay a creator directly, and never pay to bank details sent by email or message: MUSHIN only pays from this account.</p>
        </form>
      </div>
    </Section>
  );
}

export function Workroom({ side, id, onBack }: { side: Side; id: string; onBack: () => void }) {
  const q = useDeal(side, id);
  const step = useDealStep(side, id);
  const [tab, setTab] = useState<Tab>("work");
  const [form, setForm] = useState<StepForm | null>(null);
  const [confirm, setConfirm] = useState<DealAction | null>(null);
  const [showDeposit, setShowDeposit] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [brandOpen, setBrandOpen] = useState(false);
  const room = q.data;
  if (q.isPending) return <p className="text-sm text-slate-500" role="status">Loading the order…</p>;
  if (q.error || !room) return <Note tone="error">{errorText(q.error) ?? "Could not load this order."}</Note>;
  const o = room.order;
  const run = (path: string, body?: unknown, done?: () => void) => step.mutate({ path, body }, { onSuccess: () => { setForm(null); setConfirm(null); done?.(); } });
  const press = (a: DealAction) => {
    if (a === "submit_deposit") return setShowDeposit(true);
    if (a === "review") return setReviewing(true);
    if (FORMS[a]) return setForm(FORMS[a] as StepForm);
    if (ACTION_COPY[a].confirm) return setConfirm(a);
    const path = DIRECT[a];
    if (path) run(path);
  };
  const buttons = room.actions.filter((a) => a !== "message" && a !== "answer_change" && a !== "reply_review" && a !== "flag_review" && a !== "dispute");
  const other = side === "brand" ? o.creator.name : o.brand.name;
  if (brandOpen) return <BrandProfile workspaceId={o.brand.id} onBack={() => setBrandOpen(false)} />;

  const due = o.dueAt ? new Date(o.dueAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
  const panel = "rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6";

  return (
    <div className="space-y-6">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 rounded text-[14px] font-semibold text-[#0E7490] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]"><ArrowLeft className="h-4 w-4" aria-hidden />Back to deals</button>
      <header className="rise flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[#475569]">{other}</p>
          <h2 className="text-[20px] font-bold leading-7 tracking-tight text-[#0A0F24] md:text-[32px] md:leading-10">{o.title}</h2>
          <p className="mt-1 text-[13px] text-[#475569] tabular-nums md:text-[14px]">Deal <span className="font-mono">{dealNumber(o.id)}</span>{due && <> · Due {due}</>}{o.parentOrderId && " · change order"}</p>
          <p className="mt-1 text-[13px] text-[#475569]">{side === "brand" ? "Creator" : "Brand"}: {side === "creator" ? <button type="button" onClick={() => setBrandOpen(true)} className="font-semibold text-[#0E7490] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]">{other}</button> : <span className="font-semibold text-[#0A0F24]">{other}</span>} <RatingBadge average={room.counterpartRating.average} count={room.counterpartRating.count} className="ml-1 align-middle" /></p>
        </div>
        <StatusChip status={o.status} />
      </header>
      <DealProgress room={room} />
      {step.error && !form && !confirm && !showDeposit && <Note tone="error">{errorText(step.error)}</Note>}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="order-first lg:order-none lg:col-span-4 lg:col-start-9 lg:row-start-1"><DealAside room={room} side={side} buttons={buttons} busy={step.isPending} onPress={press} /></div>
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-8 lg:col-start-1 lg:row-start-1">
          <Banner room={room} side={side} />
          {room.dispute && <DisputePanel d={room.dispute} />}
          {showDeposit && room.actions.includes("submit_deposit") && <DepositPanel room={room} busy={step.isPending} error={errorText(step.error)} onSent={() => setShowDeposit(false)} onSubmit={(body, done) => run("deposit", body, done)} />}
          <div role="tablist" aria-label="Order sections" className="no-scrollbar flex gap-6 overflow-x-auto border-b border-[#E2E8F0]">
            {TABS.map(([k, label]) => (
              <button key={k} id={`tab-${k}`} role="tab" type="button" aria-selected={tab === k} aria-controls={`panel-${k}`} onClick={() => setTab(k)}
                className={`-mb-px shrink-0 border-b-2 pb-3 text-[14px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] ${tab === k ? "border-[#06B6D4] text-[#0A0F24]" : "border-transparent text-[#475569] hover:text-[#0A0F24]"}`}>
                {label}{k === "changes" && room.changeRequests.some((c) => c.status === "pending") ? " •" : ""}
              </button>
            ))}
          </div>
          <section key={tab} id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className={`rise ${panel}`}>
            {tab === "work" && (
              <div className="space-y-5">
                <div>
                  <h3 className="mb-1 text-[20px] font-semibold text-[#0A0F24]">Brief</h3>
                  <p className="whitespace-pre-wrap text-[14px] text-[#0A0F24]">{o.brief}</p>
                  {o.usageRights && <p className="mt-1.5 text-[13px] text-[#475569]"><span className="font-semibold text-[#0A0F24]">Usage rights:</span> {o.usageRights}</p>}
                  <p className="mt-1.5 text-[13px] text-[#475569] tabular-nums">Revisions: {o.revisionsUsed} of {o.revisionsAllowed} used</p>
                </div>
                <Milestones room={room} />
                <DealReviews room={room} side={side} busy={step.isPending} error={errorText(step.error)} onSubmit={(path, body, done) => run(path, body, done)} />
              </div>
            )}
            {tab === "messages" && <Timeline room={room} side={side} canSend={room.actions.includes("message")} sending={step.isPending} onSend={(body) => run("messages", { body })} />}
            {tab === "changes" && <Changes room={room} busy={step.isPending} onAnswer={(cid, answer) => run(`changes/${cid}/answer`, { answer })} />}
            {tab === "money" && <Money room={room} side={side} />}
          </section>
          {tab === "messages" && <p className="flex items-start gap-2.5 rounded-xl bg-[#ECFEFF] p-3 text-[13px] text-[#0E7490]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Keep all files and messages inside MUSHIN so your payment stays protected.</p>}
          {room.actions.includes("dispute") && <button type="button" onClick={() => press("dispute")} className="self-start text-[12px] font-semibold text-[#475569] hover:text-rose-700 hover:underline">Report a problem with this deal</button>}
        </div>
      </div>

      {reviewing && <ReviewModal other={other} busy={step.isPending} error={errorText(step.error)} onClose={() => { setReviewing(false); step.reset(); }} onSubmit={(path, body, done) => run(path, body, done)} />}
      {form && <StepDialog form={form} room={room} busy={step.isPending} error={errorText(step.error)} onClose={() => { setForm(null); step.reset(); }} onSubmit={(path, body) => run(path, body)} />}
      {confirm && (
        <Dialog label={ACTION_COPY[confirm].label} onClose={() => { setConfirm(null); step.reset(); }}>
          <p className="text-[13.5px] text-slate-700">{ACTION_COPY[confirm].confirm}</p>
          {step.error && <div className="mt-3"><Note tone="error">{errorText(step.error)}</Note></div>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} className={BTN_QUIET}>Go back</button>
            <button type="button" disabled={step.isPending} onClick={() => { const p = DIRECT[confirm]; if (p) run(p); }} className={BTN_PRIMARY}>{step.isPending ? "Working…" : ACTION_COPY[confirm].label}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
