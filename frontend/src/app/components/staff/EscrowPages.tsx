import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  reconciliationSchema, staffDepositListSchema, staffPayoutListSchema, staffRefundQueueSchema, timerReportSchema,
  type StaffDepositList, type StaffPayoutList,
} from "@mushin/contracts";
import { adminBlobUrl, adminRequest } from "../../admin/adminApi";
import { rupees, STATUS_COPY } from "../orders/deal-copy";
import { Badge, Card, CardTitle, DataTable, Drawer, Empty, Kpi, PageHeader, Pills, errText, fmtWhen } from "./kit";

/**
 * /_omega_ Escrow & Deposits and Payouts (Stage 3, spec D.5). Admins read; verifying a deposit, sending a payout or a
 * refund is the CEO's, with two-factor, written to the audit log. Live money is off until the founder confirms the policy:
 * every money button then answers with the reason.
 */
const ok = z.object({}).passthrough();
const btn = "rounded-xl px-3.5 py-2 text-sm font-bold disabled:opacity-40";
const field = "w-full rounded-xl border border-slate-200 p-3 text-sm focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-600/20";

export function ReasonBox({ value, onChange, placeholder, label = "Reason (kept in the audit log)" }: { value: string; onChange: (v: string) => void; placeholder: string; label?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={500} rows={2} placeholder={placeholder} className={field} />
    </label>
  );
}

function ReceiptImage({ path, alt }: { path: string; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    adminBlobUrl(path).then((u) => { url = u; setSrc(u); }, (e: unknown) => setError(errText(e) ?? "Could not load the receipt."));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [path]);
  if (error) return <p className="text-xs font-semibold text-rose-700">{error}</p>;
  return src ? <img src={src} alt={alt} className="max-h-[420px] w-full rounded-xl border border-slate-200 object-contain" /> : <p className="text-xs text-slate-500" role="status">Loading the receipt…</p>;
}

type Deposit = StaffDepositList["deposits"][number];
function DepositDrawer({ d, onClose }: { d: Deposit; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const decide = useMutation({
    mutationFn: (decision: "verify" | "reject") => adminRequest(`/admin/v1/escrow/deposits/${d.id}/decision`, ok, { method: "POST", body: { decision, reason: reason.trim() } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin", "escrow"] }); onClose(); },
  });
  const can = reason.trim().length >= 3 && !decide.isPending && d.status === "submitted";
  return (
    <Drawer eyebrow="Escrow deposit" title={d.order.title} sub={`${d.order.brand} → ${d.order.creator} · sent ${fmtWhen(d.createdAt)}`} onClose={onClose}>
      <dl className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
        {[["Amount expected", rupees(d.order.grossMinor)], ["Amount on the receipt form", rupees(d.amountMinor)], ["Transfer reference", d.transferReference], ["Reference the brand should quote", `MUSHIN-${d.order.id.replace(/-/g, "").slice(0, 10).toUpperCase()}`]].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="break-all text-right font-mono font-semibold text-slate-900">{v}</dd></div>
        ))}
      </dl>
      <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">Verify only when this exact amount and reference are on MUSHIN's bank statement. A photo alone is not proof.</p>
      <section><h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Receipt</h3><ReceiptImage path={`/admin/v1/escrow/deposits/${d.id}/receipt`} alt={`Receipt for ${d.order.title}`} /></section>
      {d.status === "submitted" && (
        <section className="space-y-3">
          <ReasonBox value={reason} onChange={setReason} placeholder="e.g. Matched on the HBL statement of 26 Dec, line 14" />
          {decide.error && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(decide.error)}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={!can} onClick={() => decide.mutate("reject")} className={`${btn} border border-rose-200 text-rose-700 hover:bg-rose-50`}>Not on the statement</button>
            <button type="button" disabled={!can} onClick={() => decide.mutate("verify")} className={`${btn} bg-[#0E7490] text-white hover:bg-[#155e75]`}>Verified on the statement</button>
          </div>
        </section>
      )}
    </Drawer>
  );
}

function RefundQueue() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "escrow", "refunds"], queryFn: () => adminRequest("/admin/v1/escrow/refunds", staffRefundQueueSchema), refetchInterval: 60_000 });
  const [open, setOpen] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const [reason, setReason] = useState("");
  const send = useMutation({
    mutationFn: (id: string) => adminRequest(`/admin/v1/escrow/refunds/${id}/confirm`, ok, { method: "POST", body: { transferReference: ref.trim(), reason: reason.trim() } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin", "escrow"] }); setOpen(null); setRef(""); setReason(""); },
  });
  const orders = q.data?.orders ?? [];
  return (
    <Card className="mt-6" label="Refunds due">
      <CardTitle title="Refunds due" sub="Unclaimed orders past their hold, and funded orders the brand asked to refund before work started. Send the money back to the brand's account first, then record it." />
      {orders.length === 0 ? <Empty title="No refunds due" /> : (
        <ul className="divide-y divide-slate-100">
          {orders.map((o) => (
            <li key={o.id} className="space-y-2 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{o.title} <span className="font-normal text-slate-500">· {o.brand}</span></span>
                <span className="font-semibold tabular-nums">{rupees(o.refundMinor)}</span>
                <Badge tone={o.status === "expired_unclaimed" ? "rose" : "amber"}>{o.status === "expired_unclaimed" ? "Creator never claimed" : "Brand asked"}</Badge>
                <button type="button" onClick={() => setOpen(open === o.id ? null : o.id)} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>Record refund</button>
              </div>
              {open === o.id && (
                <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                  <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={200} placeholder="Refund transfer reference" aria-label="Refund transfer reference" className={field} />
                  <ReasonBox value={reason} onChange={setReason} placeholder="e.g. Refunded to the account the deposit came from" />
                  {send.error && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(send.error)}</p>}
                  <button type="button" disabled={ref.trim().length < 3 || reason.trim().length < 3 || send.isPending} onClick={() => send.mutate(o.id)} className={`${btn} bg-[#0E7490] text-white`}>Refund sent</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Ledger() {
  const q = useQuery({ queryKey: ["admin", "escrow", "reconcile"], queryFn: () => adminRequest("/admin/v1/escrow/ledger/reconcile", reconciliationSchema), refetchInterval: 60_000 });
  const qc = useQueryClient();
  const [report, setReport] = useState<z.output<typeof timerReportSchema> | null>(null);
  const timers = useMutation({
    mutationFn: (dryRun: boolean) => adminRequest("/admin/v1/escrow/timers/run", timerReportSchema, { method: "POST", body: { dryRun } }),
    onSuccess: (r) => { setReport(r); if (!r.dryRun) void qc.invalidateQueries({ queryKey: ["admin", "escrow"] }); },
  });
  const r = q.data;
  const healthy = r && r.unbalanced.length === 0 && r.negativeHolds.length === 0;
  return (
    <Card className="mt-6" label="Ledger check">
      <CardTitle title="Ledger check" sub="Every order's postings must add up to exactly zero and no held balance may go below zero."
        right={<div className="flex gap-2"><button type="button" disabled={timers.isPending} onClick={() => timers.mutate(true)} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>Preview timers</button><button type="button" disabled={timers.isPending} onClick={() => timers.mutate(false)} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>Run timers</button></div>} />
      <div className="space-y-3 px-4 pb-4 text-sm">
        {r && <p className={`font-semibold ${healthy ? "text-emerald-700" : "text-rose-700"}`} role="status">{healthy ? `Balanced: ${r.orders} orders, ${r.postings} postings, all zero-sum.` : `Not balanced: ${r.unbalanced.length} orders off zero, ${r.negativeHolds.length} negative holds. Stop paying out and investigate.`}</p>}
        {r && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(r.totals).map(([k, v]) => <div key={k} className="rounded-xl bg-slate-50 p-2.5"><dt className="text-[11px] text-slate-500">{k.replace(/_/g, " ")}</dt><dd className="font-semibold tabular-nums">{rupees(Math.abs(v))}{v < 0 ? " out" : ""}</dd></div>)}</dl>}
        {timers.error && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(timers.error)}</p>}
        {report && (
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700" role="status">
            {report.dryRun ? "Preview (nothing changed): " : "Ran: "}{report.autoReleased.length} auto-released, {report.releaseWarnings.length} 24-hour warnings, {report.toPayoutQueue.length} to the payout queue, {report.holdsReleased.length} holds released, {report.claimReminders.length} claim reminders (logged only, no email), {report.expiredUnclaimed.length} expired unclaimed{report.skipped.length ? `, ${report.skipped.length} skipped (${report.skipped[0]?.reason})` : ""}.
          </p>
        )}
      </div>
    </Card>
  );
}

/** Escrow & Deposits: receipts to match on the statement, refunds due, and the live zero-sum check. */
export function EscrowDepositsPage() {
  const [status, setStatus] = useState<"submitted" | "verified" | "rejected">("submitted");
  const [open, setOpen] = useState<Deposit | null>(null);
  const q = useQuery({ queryKey: ["admin", "escrow", "deposits", status], queryFn: () => adminRequest(`/admin/v1/escrow/deposits?status=${status}`, staffDepositListSchema), refetchInterval: 60_000 });
  const list = q.data?.deposits ?? [];
  return (
    <div>
      <PageHeader eyebrow="Marketplace" title="Escrow & Deposits" sub="Brands pay the full order total into MUSHIN's account before work starts. Verify each transfer against the bank statement." />
      <Card label="Deposits">
        <CardTitle title="Deposit receipts" right={<Pills<"submitted" | "verified" | "rejected"> label="Deposit status" value={status} onChange={setStatus} options={[{ id: "submitted", label: "To check" }, { id: "verified", label: "Verified" }, { id: "rejected", label: "Not matched" }]} />} />
        {q.isError ? <p className="p-4 text-sm text-rose-700">{errText(q.error)}</p> : list.length === 0 ? <Empty title="Nothing here" body="Receipts brands send appear here." /> : (
          <DataTable head={["Order", "Brand → creator", "Amount", "Reference", "Sent"]} minWidth={760}>
            {list.map((d) => (
              <tr key={d.id} onClick={() => setOpen(d)} onKeyDown={(e) => e.key === "Enter" && setOpen(d)} tabIndex={0} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 focus:bg-cyan-50 focus:outline-none">
                <td className="px-4 py-3 font-semibold text-slate-900">{d.order.title}</td>
                <td className="px-4 py-3 text-slate-600">{d.order.brand} → {d.order.creator}</td>
                <td className="px-4 py-3 tabular-nums">{rupees(d.amountMinor)}</td>
                <td className="px-4 py-3 font-mono text-xs">{d.transferReference}</td>
                <td className="px-4 py-3 text-slate-500 tabular-nums">{fmtWhen(d.createdAt)}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      <RefundQueue />
      <Ledger />
      {open && <DepositDrawer d={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

type Payout = StaffPayoutList["payouts"][number];
type PayoutFilter = "ready" | "awaiting_claim" | "cooldown" | "paid";
function PayoutRow({ p, filter }: { p: Payout; filter: PayoutFilter }) {
  const qc = useQueryClient();
  const [ref, setRef] = useState("");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const done = () => { void qc.invalidateQueries({ queryKey: ["admin", "escrow"] }); setOpen(false); };
  const pay = useMutation({ mutationFn: () => adminRequest(`/admin/v1/escrow/payouts/${p.order.id}/confirm`, ok, { method: "POST", body: { transferReference: ref.trim(), reason: reason.trim() } }), onSuccess: done });
  const verify = useMutation({ mutationFn: () => adminRequest(`/admin/v1/escrow/payout-methods/${p.method?.id}/verify`, ok, { method: "POST", body: { reason: reason.trim() } }), onSuccess: done });
  const m = p.method;
  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 font-semibold text-slate-900">{p.order.title}<span className="block text-[11.5px] font-normal text-slate-500">{p.order.creator} · {STATUS_COPY[p.order.status].label}</span></span>
        <span className="font-semibold tabular-nums">{rupees(p.amountMinor)}</span>
        <span className="text-xs text-slate-600">{m ? `${m.rail} ••••${m.last4} · ${m.accountTitle}` : "No payout method yet"}</span>
        {m && <Badge tone={m.verified ? "emerald" : "amber"}>{m.verified ? "Method checked" : "Method not checked"}</Badge>}
        {filter === "paid" ? <span className="text-xs text-slate-500">Paid {fmtWhen(p.paidAt)} · ref {p.transferReference}</span>
          : filter !== "awaiting_claim" && <button type="button" onClick={() => setOpen(!open)} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>{m && !m.verified ? "Check method" : "Record payout"}</button>}
      </div>
      {p.ownerAmbiguous && <p className="text-xs text-amber-800">This creator has more than one verified owner account. Settle it in Creator Claims first: no payout can be sent until one owner remains.</p>}
      {filter === "cooldown" && m && <p className="text-xs text-amber-800">Security wait until {fmtWhen(m.cooldownUntil)}: the database refuses any payout to this method before then.</p>}
      {open && (
        <div className="space-y-2 rounded-xl bg-slate-50 p-3">
          {m && !m.verified ? (
            <>
              <p className="text-xs text-slate-700">Check the account title belongs to the verified creator (call the number on their verified profile, or a bank letter). Never accept details sent by email.</p>
              <ReasonBox value={reason} onChange={setReason} placeholder="How you checked it" />
              {verify.error && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(verify.error)}</p>}
              <button type="button" disabled={reason.trim().length < 3 || verify.isPending} onClick={() => verify.mutate()} className={`${btn} bg-[#0E7490] text-white`}>Method checked</button>
            </>
          ) : (
            <>
              <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={200} placeholder="Payout transfer reference" aria-label="Payout transfer reference" className={field} />
              <ReasonBox value={reason} onChange={setReason} placeholder="e.g. Sent by Raast from the MUSHIN account" />
              {pay.error && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(pay.error)}</p>}
              <button type="button" disabled={ref.trim().length < 3 || reason.trim().length < 3 || pay.isPending} onClick={() => pay.mutate()} className={`${btn} bg-[#0E7490] text-white`}>Payout sent</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** Payouts / Holds: Ready to pay, Awaiting creator claim, On security cooldown, Paid. */
export function EscrowPayoutsPage() {
  const [filter, setFilter] = useState<PayoutFilter>("ready");
  const q = useQuery({ queryKey: ["admin", "escrow", "payouts", filter], queryFn: () => adminRequest(`/admin/v1/escrow/payouts?filter=${filter}`, staffPayoutListSchema), refetchInterval: 60_000 });
  const c = q.data?.counts;
  return (
    <div>
      <PageHeader eyebrow="Marketplace" title="Payouts & Holds" sub="Creators are paid by hand from MUSHIN's account, only to a checked method past its 72-hour security wait." />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Ready to pay" value={c?.ready ?? "—"} tone="cyan" />
        <Kpi label="Awaiting creator claim" value={c?.awaiting_claim ?? "—"} tone="amber" />
        <Kpi label="On security cooldown" value={c?.cooldown ?? "—"} tone="amber" />
        <Kpi label="Paid" value={c?.paid ?? "—"} tone="emerald" />
      </div>
      <Card label="Payouts">
        <CardTitle title="Payouts" right={<Pills<PayoutFilter> label="Payout queue" value={filter} onChange={setFilter} options={[{ id: "ready", label: "Ready to pay" }, { id: "awaiting_claim", label: "Awaiting claim" }, { id: "cooldown", label: "Cooldown / not checked" }, { id: "paid", label: "Paid" }]} />} />
        {q.isError ? <p className="p-4 text-sm text-rose-700">{errText(q.error)}</p> : (q.data?.payouts.length ?? 0) === 0 ? <Empty title="Nothing here" /> : (
          <ul className="divide-y divide-slate-100">{q.data?.payouts.map((p) => <PayoutRow key={p.order.id} p={p} filter={filter} />)}</ul>
        )}
      </Card>
    </div>
  );
}
