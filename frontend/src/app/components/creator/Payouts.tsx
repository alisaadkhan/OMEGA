import { useState } from "react";
import { Clock, Lock, ShieldCheck } from "lucide-react";
import { usePayoutMethod, usePayouts } from "../../api/escrow";
import { RAILS, rupees, STATUS_COPY, timeLeft } from "../orders/deal-copy";
import { printStatement, StatusChip, when } from "../orders/WorkroomParts";
import { BTN_PRIMARY, BTN_QUIET, INPUT, Note, Section, errorText, ErrorNote, useRetryWait } from "./parts";

/**
 * /creator/payouts (Stage 3): what MUSHIN holds and owes the creator, where it is paid (masked), the 72-hour security
 * cooldown after any change, and the history. MUSHIN staff send every payout by hand; nothing here moves money.
 */
const RAIL_LABEL = Object.fromEntries(RAILS) as Record<string, string>;

export function Payouts({ onSignInAgain }: { onSignInAgain: () => void }) {
  const q = usePayouts();
  const { add, revoke } = usePayoutMethod();
  const wait = useRetryWait(add.error ?? revoke.error);
  const [editing, setEditing] = useState(false);
  const [rail, setRail] = useState<string>("raast");
  const [identifier, setIdentifier] = useState("");
  const [title, setTitle] = useState("");
  const s = q.data;
  if (q.isPending) return <p className="text-sm text-slate-500" role="status">Loading payouts…</p>;
  if (q.error || !s) return <ErrorNote error={q.error} fallback="Could not load payouts." onRetry={() => void q.refetch()} />;
  const reauth = [add.error, revoke.error].some((e) => e && /sign in again/i.test(errorText(e) ?? ""));
  const m = s.method;
  const cooling = m ? timeLeft(m.cooldownUntil) : null;
  const cleaned = identifier.replace(/[\s-]/g, "").toUpperCase();
  const validId = /^[0-9A-Z]{6,34}$/.test(cleaned);

  return (
    <div className="space-y-6">
      {!s.liveMoney && <Note tone="warn">Test mode — no real money yet. You can set up where you are paid now; no money moves until MUSHIN opens funded orders.</Note>}
      {!s.verifiedCreator && <Note tone="warn">Verify one of your accounts first: MUSHIN only pays the verified owner.</Note>}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {([["Held for active deals", s.balances.heldMinor, false], ["Clearing soon", s.balances.pendingClearanceMinor, false], ["Ready to withdraw", s.balances.availableMinor, true], ["Paid to you", s.balances.paidMinor, false]] as const).map(([k, v, dark], i) => (
          <div key={k} className={`rise rounded-2xl border p-4 shadow-sm sm:p-5 ${dark ? "border-[#0A0F24] bg-[#0A0F24]" : "border-[#E2E8F0] bg-white"}`} style={{ ["--i" as string]: i }}><dt className={`text-[13px] font-medium ${dark ? "text-slate-300" : "text-[#475569]"}`}>{k}</dt><dd className={`mt-1 text-[20px] font-bold tabular-nums sm:text-[24px] ${dark ? "text-white" : "text-[#0A0F24]"}`}>{rupees(v)}</dd></div>
        ))}
      </dl>
      {s.balances.onHoldMinor > 0 && <Note tone="warn">{rupees(s.balances.onHoldMinor)} is waiting for you to finish verification and add a payout method.</Note>}

      <Section title="Where you are paid" sub="Only the last 4 characters are ever shown. Changing it needs a recent sign-in and starts a 72-hour security wait before any payout.">
        {m && !editing ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3.5">
              <Lock className="h-4 w-4 text-slate-500" aria-hidden />
              {/* A 12rem basis: on a phone the status badge wraps below instead of squeezing the account title. */}
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-[13.5px] font-semibold text-slate-900">{RAIL_LABEL[m.rail]} ending <span className="font-mono">••••{m.last4}</span></p>
                <p className="text-[12.5px] text-slate-600">{m.accountTitle}</p>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 ${m.verified ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-900 ring-amber-200"}`}>{m.verified ? "Checked by MUSHIN" : "Waiting for MUSHIN to check"}</span>
            </div>
            {cooling && <p className="flex items-center gap-1.5 text-[13px] text-amber-900"><Clock className="h-4 w-4" aria-hidden />Security wait: payouts to this method start in {cooling} (until {when(m.cooldownUntil)}).</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setEditing(true)} className={BTN_QUIET}>Change payout method</button>
              <button type="button" disabled={revoke.isPending} onClick={() => revoke.mutate()} className={`${BTN_QUIET} text-rose-700`}>Remove</button>
            </div>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (validId && title.trim().length >= 2) add.mutate({ rail, accountIdentifier: cleaned, accountTitle: title.trim() }, { onSuccess: () => { setEditing(false); setIdentifier(""); } }); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="payout-rail" className="mb-1 block text-[13px] font-semibold text-slate-800">Method</label>
                <select id="payout-rail" value={rail} onChange={(e) => setRail(e.target.value)} className={INPUT}>{RAILS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              </div>
              <div>
                <label htmlFor="payout-title" className="mb-1 block text-[13px] font-semibold text-slate-800">Account title (your name on the account)</label>
                <input id="payout-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={INPUT} autoComplete="name" />
              </div>
            </div>
            <div>
              <label htmlFor="payout-id" className="mb-1 block text-[13px] font-semibold text-slate-800">{rail === "raast" ? "IBAN" : rail === "ibft" ? "Account number or IBAN" : "Wallet number"}</label>
              <input id="payout-id" value={identifier} onChange={(e) => setIdentifier(e.target.value)} maxLength={40} className={`${INPUT} font-mono`} autoComplete="off" spellCheck={false} placeholder={rail === "raast" || rail === "ibft" ? "PK36 SCBL 0000 0011 2345 6702" : "0300 1234567"} />
              {identifier && !validId && <p className="mt-1 text-[12px] text-rose-700">Letters and digits only, 6 to 34 characters.</p>}
            </div>
            {m && <Note tone="warn">Your current method is removed and the new one starts a 72-hour security wait. MUSHIN records the change and you will see it below.</Note>}
            {(add.error || revoke.error) && (reauth ? <Note tone="error">{errorText(add.error ?? revoke.error)} <button type="button" onClick={onSignInAgain} className="font-semibold underline">Sign in again</button></Note> : <ErrorNote error={add.error ?? revoke.error} />)}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={add.isPending || wait > 0 || !validId || title.trim().length < 2 || !s.verifiedCreator} className={BTN_PRIMARY}>{add.isPending ? "Saving…" : "Save payout method"}</button>
              {m && <button type="button" onClick={() => { setEditing(false); add.reset(); }} className={BTN_QUIET}>Cancel</button>}
            </div>
            <p className="flex items-start gap-1.5 text-[12px] text-slate-600"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />MUSHIN never asks for bank details by email or message, and never pays to details sent that way. For your safety, changing this needs a sign-in within the last {s.recentSignInMinutes} minutes.</p>
          </form>
        )}
        {s.methodEvents.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-[13px] font-semibold text-slate-800">Security history</summary>
            <ul className="mt-2 space-y-1 text-[12.5px] text-slate-700">{s.methodEvents.map((e, i) => <li key={i}>{{ added: "Payout method added", verified: "Checked by MUSHIN", revoked: "Payout method removed" }[e.kind]} · {when(e.at)}</li>)}</ul>
          </details>
        )}
      </Section>

      <Section title="Payment history" sub="Completed orders and what MUSHIN paid you. Payouts are sent by MUSHIN staff after the clearing period."
        right={s.history.length > 0 ? <button type="button" className={BTN_QUIET} onClick={() => printStatement("Payment statement", [`Printed ${when(new Date().toISOString())}`, "Amounts are what you receive, after MUSHIN commission and any tax withheld."], s.history.map((h) => [`${h.title} · ${STATUS_COPY[h.status].label}${h.paidAt ? ` · paid ${when(h.paidAt)}` : ""}`, rupees(h.amountMinor)]), ["Total of these orders", rupees(s.history.reduce((t, h) => t + h.amountMinor, 0))])}>Print or save as PDF</button> : undefined}>
        {s.history.length === 0 ? <p className="text-[13px] text-slate-600">Nothing yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {s.history.map((h) => (
              <li key={h.orderId} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
                <span className="min-w-0 basis-full truncate font-semibold text-slate-900 sm:flex-1">{h.title}</span>
                <span className="tabular-nums text-slate-800">{rupees(h.amountMinor)}</span>
                <StatusChip status={h.status} />
                {h.paidAt && <span className="text-[12px] text-slate-600">Paid {when(h.paidAt)}{h.referenceLast4 && <> · ref ••{h.referenceLast4}</>}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
