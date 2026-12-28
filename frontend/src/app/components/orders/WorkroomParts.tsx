import { useId, useState, type ReactNode } from "react";
import { EyeOff, Paperclip, ShieldCheck, Star } from "lucide-react";
import type { Workroom } from "@mushin/contracts";
import { BTN_PRIMARY, BTN_QUIET, Dialog, INPUT, LINK, Note } from "../creator/parts";
import { rupees, rupeesToMinor, STATUS_COPY, TONE_CLASS, DISPUTE_REASONS, type OrderStatus } from "./deal-copy";

/** Pieces of the Order Workroom (Stage 3): status chip, milestones, deliveries, timeline, changes, money, forms. */
export const when = (iso: string) => new Date(iso).toLocaleString("en-PK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function StatusChip({ status }: { status: OrderStatus }) {
  const c = STATUS_COPY[status];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 ${TONE_CLASS[c.tone]}`}>{c.label}</span>;
}

/** Shown under every text box the other side reads (2026-12-14 Terms): contact details are removed and logged. */
export function ContactRule() {
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[12px] text-slate-600">
      <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      Keep every conversation and payment on MUSHIN. Phone numbers, emails, WhatsApp or payment links are hidden automatically, and repeated sharing leads to warnings.
    </p>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-semibold text-slate-800">{label}{hint && <span className="ml-1 font-normal text-slate-500">{hint}</span>}</label>
      {children(id)}
    </div>
  );
}

export function Milestones({ room }: { room: Workroom }) {
  const deliveries = (id: string) => room.deliverables.filter((d) => d.milestoneId === id);
  return (
    <ol className="space-y-3">
      {room.milestones.map((m) => (
        <li key={m.id} className="rounded-xl border border-slate-200 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13.5px] font-semibold text-slate-900">{m.position + 1}. {m.title}</span>
            <span className="text-[13px] font-semibold tabular-nums text-slate-800">{rupees(m.amountMinor)}</span>
          </div>
          <p className="mt-0.5 text-[12px] text-slate-600">
            {{ open: "Not delivered yet", delivered: "Delivered, waiting for the brand", approved: "Approved" }[m.status]}
            {m.dueAt && ` · due ${new Date(m.dueAt).toLocaleDateString("en-PK", { day: "numeric", month: "short" })}`}
          </p>
          {deliveries(m.id).map((d) => <Delivery key={d.id} d={d} />)}
        </li>
      ))}
      {room.deliverables.filter((d) => !d.milestoneId).map((d) => <li key={d.id}><Delivery d={d} /></li>)}
    </ol>
  );
}

function Delivery({ d }: { d: Workroom["deliverables"][number] }) {
  return (
    <div className="mt-2.5 rounded-lg bg-slate-50 p-3 text-[13px] text-slate-800">
      <div className="mb-1 text-[11.5px] font-semibold text-slate-500">Delivery{d.revisionRound > 0 ? ` after revision ${d.revisionRound}` : ""} · {when(d.createdAt)}</div>
      <p className="whitespace-pre-wrap">{d.note}</p>
      {d.links.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {d.links.map((l) => <li key={l}><a href={l} target="_blank" rel="noopener noreferrer nofollow" className={`${LINK} inline-flex items-center gap-1 break-all`}><Paperclip className="h-3.5 w-3.5" aria-hidden />{l}</a></li>)}
        </ul>
      )}
    </div>
  );
}

export function Timeline({ room, side, onSend, sending, canSend }: { room: Workroom; side: "brand" | "creator"; onSend: (body: string) => void; sending: boolean; canSend: boolean }) {
  const [draft, setDraft] = useState("");
  return (
    <div>
      <ol className="space-y-2.5" aria-label="Order timeline">
        {room.timeline.map((e) => {
          const mine = e.actor === side;
          if (!e.message) return <li key={e.id} className="text-center text-[12px] text-slate-600"><span className="inline-block max-w-full rounded-2xl bg-slate-100 px-2.5 py-1">{e.text} · {when(e.at)}</span></li>;
          return (
            <li key={e.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13.5px] ${mine ? "bg-[#0A0F24] text-white" : "bg-slate-100 text-slate-900"}`}>
                <p className="whitespace-pre-wrap break-words">{e.text}</p>
                <p className={`mt-1 text-[11px] ${mine ? "text-slate-300" : "text-slate-500"}`}>{mine ? "You" : e.actor === "brand" ? "Brand" : e.actor === "creator" ? "Creator" : "MUSHIN"} · {when(e.at)}{e.masked && " · contact details hidden"}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {canSend && (
        <form className="mt-4" onSubmit={(ev) => { ev.preventDefault(); if (draft.trim()) { onSend(draft.trim()); setDraft(""); } }}>
          <label htmlFor="workroom-message" className="sr-only">Message</label>
          <div className="flex gap-2">
            <textarea id="workroom-message" rows={2} maxLength={4000} value={draft} onChange={(e) => setDraft(e.target.value)} className={`${INPUT} resize-y`} placeholder="Write a message…" />
            <button type="submit" disabled={sending || !draft.trim()} className={`${BTN_PRIMARY} self-end`}>{sending ? "Sending…" : "Send"}</button>
          </div>
          <ContactRule />
        </form>
      )}
    </div>
  );
}

const INVOICE_TITLE = { deposit_receipt: "Deposit receipt", commission_invoice: "Commission invoice", creator_statement: "Payment statement" } as const;

/**
 * A plain page with one invoice or statement, for the browser's Print or "Save as PDF". Built from text nodes only, so
 * nothing in an order (a title, a reference) is ever read as HTML.
 */
export function printStatement(title: string, meta: string[], rows: [string, string][], total: [string, string] | null): void {
  const w = window.open("", "_blank", "width=760,height=900");
  if (!w) return;
  const d = w.document;
  d.title = `MUSHIN — ${title}`;
  const style = d.createElement("style");
  style.textContent = "body{font:14px/1.5 system-ui,sans-serif;color:#0A0F24;margin:40px}h1{font-size:20px;margin:0 0 6px}p{margin:0;color:#475569}table{width:100%;border-collapse:collapse;margin-top:20px}td{padding:8px 0;border-bottom:1px solid #e2e8f0}td+td{text-align:right;font-variant-numeric:tabular-nums}tr.total td{font-weight:700;border-bottom:0}";
  d.head.append(style);
  const h = d.createElement("h1");
  h.textContent = `MUSHIN — ${title}`;
  d.body.append(h);
  for (const line of meta) {
    const p = d.createElement("p");
    p.textContent = line;
    d.body.append(p);
  }
  const table = d.createElement("table");
  for (const [k, v, total_] of [...rows.map(([a, b]) => [a, b, false] as const), ...(total ? [[total[0], total[1], true] as const] : [])]) {
    const tr = table.insertRow();
    if (total_) tr.className = "total";
    tr.insertCell().textContent = k;
    tr.insertCell().textContent = v;
  }
  d.body.append(table);
  w.focus();
  w.print();
}

export function Money({ room, side }: { room: Workroom; side: "brand" | "creator" }) {
  const o = room.order;
  const rows: [string, number][] = side === "brand"
    ? [["Order total", o.grossMinor], ["MUSHIN commission (included)", o.commissionMinor], ...(o.taxMinor ? [["Tax withheld (included)", o.taxMinor] as [string, number]] : []), ["The creator receives", o.netMinor]]
    : [["Order total (paid by the brand)", o.grossMinor], ["MUSHIN commission", -o.commissionMinor], ...(o.taxMinor ? [["Tax withheld", -o.taxMinor] as [string, number]] : []), ["You receive", o.netMinor]];
  return (
    <div className="space-y-4">
      <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 px-3.5 py-2.5 text-[13px]"><dt className="text-slate-600">{k}</dt><dd className="font-semibold tabular-nums text-slate-900">{v < 0 ? `− ${rupees(-v)}` : rupees(v)}</dd></div>)}
      </dl>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[["Held by MUSHIN", room.money.heldMinor], ["Released", room.money.releasedMinor], ["Paid to creator", room.money.paidMinor], ["Refunded", room.money.refundedMinor]].map(([k, v]) => (
          <div key={k as string} className="rounded-xl bg-slate-50 p-3"><dt className="text-[11.5px] text-slate-600">{k}</dt><dd className="mt-0.5 text-[15px] font-bold tabular-nums text-slate-900">{rupees(v as number)}</dd></div>
        ))}
      </dl>
      {room.deposits.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-[13px] font-bold text-slate-900">Deposit receipts</h3>
          <ul className="space-y-1.5">{room.deposits.map((d) => (
            <li key={d.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[12.5px]">
              <span className="font-mono text-slate-800">{d.transferReference}</span>
              <span className="tabular-nums text-slate-700">{rupees(d.amountMinor)}</span>
              <span className={d.status === "rejected" ? "font-semibold text-rose-700" : d.status === "verified" ? "font-semibold text-emerald-700" : "font-semibold text-amber-800"}>
                {{ submitted: "Being checked by MUSHIN", verified: "Verified", rejected: `Not matched${d.reviewNote ? `: ${d.reviewNote}` : ""}` }[d.status]}
              </span>
            </li>
          ))}</ul>
        </div>
      )}
      {room.invoices.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-[13px] font-bold text-slate-900">Invoices and statements</h3>
          {room.invoices.map((inv) => (
            <details key={inv.id} className="mb-2 rounded-xl border border-slate-200 p-3">
              <summary className="cursor-pointer text-[13px] font-semibold text-slate-900">{INVOICE_TITLE[inv.kind]} <span className="font-mono text-slate-600">{inv.number}</span></summary>
              <dl className="mt-2 space-y-1 text-[12.5px]">
                {inv.lines.map((l) => <div key={l.label} className="flex justify-between gap-3"><dt className="text-slate-600">{l.label}</dt><dd className="tabular-nums text-slate-900">{rupees(l.amountMinor)}</dd></div>)}
                <div className="flex justify-between gap-3 border-t border-slate-100 pt-1 font-semibold"><dt>Total</dt><dd className="tabular-nums">{rupees(inv.totalMinor)}</dd></div>
              </dl>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11.5px] text-slate-600">Issued {when(inv.issuedAt)}</p>
                <button type="button" onClick={() => printStatement(INVOICE_TITLE[inv.kind], [o.title, `${inv.number} · issued ${when(inv.issuedAt)}`, side === "brand" ? `Creator: ${o.creator.name}` : `Brand: ${o.brand.name}`], inv.lines.map((l) => [l.label, rupees(l.amountMinor)]), ["Total", rupees(inv.totalMinor)])} className="text-[12px] font-semibold text-[#0E7490] underline">Print or save as PDF</button>
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

export function Changes({ room, onAnswer, busy }: { room: Workroom; onAnswer: (id: string, answer: "accept" | "decline" | "withdraw") => void; busy: boolean }) {
  if (room.changeRequests.length === 0) return <p className="text-[13px] text-slate-600">No changes proposed. Either side can propose a change to the scope, the deadline or the price; the other side accepts or declines it.</p>;
  return (
    <ul className="space-y-2.5">
      {room.changeRequests.map((c) => (
        <li key={c.id} className="rounded-xl border border-slate-200 p-3.5 text-[13px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">{{ scope: "Scope change", deadline: "New deadline", price: "Price change" }[c.kind]} · proposed by {c.mine ? "you" : c.requestedBy}</span>
            <span className="text-[12px] font-semibold text-slate-600">{{ pending: "Waiting for an answer", accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn" }[c.status]}</span>
          </div>
          <p className="mt-1 whitespace-pre-wrap text-slate-800">{c.description}</p>
          {c.kind === "price" && <p className="mt-1 text-slate-700">Extra: <span className="font-semibold tabular-nums">{rupees(c.extraAmountMinor)}</span>. The extra work starts once its own deposit is verified (a linked order).</p>}
          {c.newDueAt && <p className="mt-1 text-slate-700">New deadline: {new Date(c.newDueAt).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" })}</p>}
          {c.status === "pending" && room.actions.includes("answer_change") && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {c.mine
                ? <button type="button" disabled={busy} onClick={() => onAnswer(c.id, "withdraw")} className={BTN_QUIET}>Withdraw</button>
                : <><button type="button" disabled={busy} onClick={() => onAnswer(c.id, "accept")} className={BTN_PRIMARY}>Accept change</button><button type="button" disabled={busy} onClick={() => onAnswer(c.id, "decline")} className={BTN_QUIET}>Decline</button></>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function DisputePanel({ d }: { d: NonNullable<Workroom["dispute"]> }) {
  const reason = DISPUTE_REASONS.find(([k]) => k === d.reason)?.[1] ?? d.reason;
  return (
    <Note tone={d.status === "open" ? "warn" : "info"}>
      <p className="font-semibold">{d.status === "open" ? "In dispute: MUSHIN staff are reviewing the order, the deliveries and the messages." : "Dispute resolved"}</p>
      <p className="mt-1">Opened by the {d.openedBy}: {reason}. {d.details}</p>
      {d.status === "resolved" && <p className="mt-1">{{ full_release: "The creator was paid in full.", full_refund: "The brand was refunded in full.", split: `Split: the creator receives their share (${rupees(d.creatorShareMinor ?? 0)} before commission) and the rest is refunded.` }[d.resolution ?? "full_release"]} {d.resolutionNote}</p>}
    </Note>
  );
}

export function Stars({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  return (
    <div role={onChange ? "radiogroup" : "img"} aria-label={onChange ? "Rating" : `${value} out of 5`} className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => onChange
        ? <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => onChange(n)} className="rounded p-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]"><Star className={`h-6 w-6 ${n <= value ? "fill-amber-400 text-amber-500" : "text-slate-300"}`} aria-hidden /></button>
        : <Star key={n} className={`h-4 w-4 ${n <= value ? "fill-amber-400 text-amber-500" : "text-slate-300"}`} aria-hidden />)}
    </div>
  );
}

/** One form dialog for every step that needs words (deliver, revision, dispute, change, review, decline). */
export type StepForm = "deliver" | "request_revision" | "dispute" | "change_request" | "review" | "decline" | "reply_review";
export function StepDialog({ form, room, busy, error, onClose, onSubmit }: { form: StepForm; room: Workroom; busy: boolean; error: string | null; onClose: () => void; onSubmit: (path: string, body: unknown) => void }) {
  const [text, setText] = useState("");
  const [links, setLinks] = useState("");
  const [milestoneId, setMilestoneId] = useState(room.milestones.find((m) => m.status === "open")?.id ?? "");
  const [reason, setReason] = useState<string>("not_as_agreed");
  const [kind, setKind] = useState<"scope" | "deadline" | "price">("scope");
  const [due, setDue] = useState("");
  const [extra, setExtra] = useState("");
  const [rating, setRating] = useState(5);
  const linkList = links.split(/\s+/).map((l) => l.trim()).filter(Boolean);
  const badLinks = linkList.filter((l) => !/^https:\/\/\S+$/.test(l));
  const extraMinor = rupeesToMinor(extra);
  const title = { deliver: "Deliver work", request_revision: "Ask for a revision", dispute: "Open a dispute", change_request: "Propose a change", review: "Leave a review", decline: "Decline the offer", reply_review: "Reply to the review" }[form];
  const submit = () => {
    if (form === "deliver") return onSubmit("deliver", { milestoneId: milestoneId || null, note: text, links: linkList });
    if (form === "request_revision") return onSubmit("revision", { note: text });
    if (form === "dispute") return onSubmit("dispute", { reason, details: text });
    if (form === "change_request") return onSubmit("changes", { kind, description: text, newDueDate: kind === "deadline" ? due || null : null, extraAmountMinor: kind === "price" ? extraMinor ?? 0 : 0 });
    if (form === "review") return onSubmit("review", { rating, comment: text });
    if (form === "reply_review") return onSubmit("review-reply", { reply: text });
    return onSubmit("decline", { reason: text });
  };
  const min = form === "dispute" ? 10 : form === "review" ? 0 : form === "deliver" || form === "reply_review" ? 1 : 3;
  const invalid = text.trim().length < min || badLinks.length > 0 || (form === "change_request" && ((kind === "price" && (!extraMinor || extraMinor < 100)) || (kind === "deadline" && !due)));
  return (
    <Dialog label={title} onClose={onClose}>
      <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); if (!invalid) submit(); }}>
        {form === "dispute" && <Note tone="warn">Funds stay held while MUSHIN staff review the order. Staff may release the payment, refund the brand, or split it. Timers stop until then.</Note>}
        {form === "deliver" && room.milestones.length > 1 && (
          <Field label="Milestone">{(id) => (
            <select id={id} value={milestoneId} onChange={(e) => setMilestoneId(e.target.value)} className={INPUT}>
              {room.milestones.filter((m) => m.status === "open").map((m) => <option key={m.id} value={m.id}>{m.position + 1}. {m.title}</option>)}
            </select>
          )}</Field>
        )}
        {form === "dispute" && (
          <Field label="What went wrong">{(id) => <select id={id} value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT}>{DISPUTE_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</Field>
        )}
        {form === "change_request" && (
          <Field label="What to change">{(id) => (
            <select id={id} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={INPUT}>
              <option value="scope">The scope (what is delivered)</option><option value="deadline">The deadline</option><option value="price">The price (extra work)</option>
            </select>
          )}</Field>
        )}
        {form === "change_request" && kind === "deadline" && <Field label="New deadline">{(id) => <input id={id} type="date" value={due} onChange={(e) => setDue(e.target.value)} className={INPUT} />}</Field>}
        {form === "change_request" && kind === "price" && (
          <Field label="Extra amount (Rs)" hint="paid as its own deposit before the extra work starts">{(id) => <input id={id} inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} className={INPUT} placeholder="40,000" />}</Field>
        )}
        {form === "review" && <Field label="Rating">{() => <Stars value={rating} onChange={setRating} />}</Field>}
        <Field label={{ deliver: "What you delivered", request_revision: "What should change", dispute: "Details", change_request: "Describe the change", review: "Your review (optional)", decline: "Why you are declining", reply_review: "Your public reply (once; it cannot be edited)" }[form]}>{(id) => (
          <textarea id={id} rows={4} maxLength={form === "reply_review" ? 1000 : 4000} value={text} onChange={(e) => setText(e.target.value)} className={`${INPUT} resize-y`} />
        )}</Field>
        {form === "deliver" && (
          <Field label="Links" hint="optional, https:// only, one per line">{(id) => <textarea id={id} rows={2} value={links} onChange={(e) => setLinks(e.target.value)} className={`${INPUT} resize-y font-mono text-[12.5px]`} placeholder="https://drive.google.com/…" />}</Field>
        )}
        {badLinks.length > 0 && <Note tone="error">Use https:// links only: {badLinks.join(", ")}</Note>}
        <ContactRule />
        {form === "review" && <p className="flex items-center gap-1.5 text-[12px] text-slate-600"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />Reviews are only possible after a completed MUSHIN order and cannot be edited later.</p>}
        {error && <Note tone="error">{error}</Note>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={BTN_QUIET}>Cancel</button>
          <button type="submit" disabled={busy || invalid} className={BTN_PRIMARY}>{busy ? "Saving…" : title}</button>
        </div>
      </form>
    </Dialog>
  );
}
