import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, Download, Layers, Receipt, Star, TrendingUp } from "lucide-react";
import { staffSubscriptionsSchema, type StaffSubscriptions } from "@mushin/contracts";
import { adminBlobUrl, adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { PricingCard } from "./PricingCard";
import { BankReceipts } from "./BankReceipts";
import { Badge, Drawer, SearchInput, errText, fmtNum, fmtWhen, initials } from "./kit";

const money = (minor: number, currency: string) => `${currency === "PKR" ? "Rs." : currency} ${fmtNum(Math.round(minor / 100))}`;
const PAGE = 10;
type Payment = StaffSubscriptions["payments"][number];
type Kind = "all" | "subscription" | "topup";
type Status = "all" | "paid" | "other";
const isPaid = (p: Payment) => p.status === "completed" || p.status === "paid";

/** The receipt picture a customer sent for a bank transfer (owner, 9 Dec). */
function BankReceiptImage({ id }: { id: string }) {
  const [img, setImg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    adminBlobUrl(`/admin/v1/ops/bank-transfers/${id}/image`).then((u) => { url = u; setImg(u); }, (e: unknown) => setError(errText(e) ?? "Could not load the receipt."));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [id]);
  if (error) return <p className="mt-3 text-xs text-rose-600">{error}</p>;
  return img ? <img src={img} alt="Bank transfer receipt" className="mt-3 w-full rounded-2xl border border-slate-200" /> : <LoadingBlock lines={3} />;
}

function ReceiptDrawer({ p, onClose }: { p: Payment; onClose: () => void }) {
  const net = p.amountMinor - p.refundedMinor;
  return (
    <Drawer eyebrow="Payment" title={p.workspaceName} sub={fmtWhen(p.createdAt)} onClose={onClose}>
      <dl className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
        {[
          ["What", p.kind === "topup" ? "Credit top-up" : "Subscription"],
          ["Amount", money(p.amountMinor, p.currency)],
          ["Refunded", p.refundedMinor ? money(p.refundedMinor, p.currency) : "Nothing"],
          ["Kept after refunds", money(net, p.currency)],
          ["Status", p.status],
          ["Payment id", p.id],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="break-all text-right font-semibold text-slate-900">{v}</dd></div>
        ))}
      </dl>
      {p.receiptId ? (
        <>
          <p className="mt-3 text-xs text-slate-500">Paid by bank transfer. The receipt the customer sent:</p>
          <BankReceiptImage id={p.receiptId} />
        </>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Recorded by the payment provider. Refunds and receipts are handled in the provider's dashboard; nothing here changes a payment.</p>
      )}
    </Drawer>
  );
}

/**
 * Subscriptions (owner design, 25 Nov): revenue at list prices, each plan's accounts and revenue, and the payment ledger.
 * Every figure comes from the accounts and recorded payments: there is no manual invoice entry, because billing records
 * come from the payment provider alone.
 */
const PLAN_TAG = [
  { label: "Entry level", tone: "bg-slate-100 text-slate-700" },
  { label: "Core operational", tone: "bg-cyan-50 text-cyan-800" },
  { label: "Enterprise", tone: "bg-[#131b2e] text-white" },
];

export function SubscriptionsPage({ canEditPricing }: { canEditPricing: boolean }) {
  const q = useQuery({ queryKey: ["admin", "subscriptions"], queryFn: () => adminRequest("/admin/v1/ops/subscriptions", staffSubscriptionsSchema), refetchInterval: 60_000 });
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [status, setStatus] = useState<Status>("all");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Payment | null>(null);
  const [pricing, setPricing] = useState(false);
  if (q.isPending) return <LoadingBlock lines={6} />;
  if (q.isError) return <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const paying = d.plans.reduce((s, p) => s + p.paying, 0);
  const comp = d.plans.reduce((s, p) => s + p.complimentary, 0);
  const trials = d.plans.reduce((s, p) => s + p.trialing, 0);
  const currency = d.plans[0]?.displayCurrency ?? "PKR";
  const mrr = d.plans.reduce((s, p) => s + p.paying * p.displayMonthlyMinor, 0);
  const since = Date.now() - 30 * 86_400_000;
  const paid30 = d.payments.filter(isPaid).filter((p) => Date.parse(p.createdAt) >= since);
  const received = paid30.filter((p) => p.currency === currency).reduce((s, p) => s + p.amountMinor - p.refundedMinor, 0);
  // The plan with the most accounts; the middle plan until anyone has one (owner design, 29 Nov).
  const popular = d.plans.reduce<string | null>((best, p) => (p.accounts > 0 && (!best || p.accounts > (d.plans.find((x) => x.id === best)?.accounts ?? 0)) ? p.id : best), null) ?? d.plans[Math.floor(d.plans.length / 2)]?.id ?? null;
  const planned = Math.max(1, d.plans.reduce((s, p) => s + p.accounts, 0));

  const term = text.trim().toLowerCase();
  const shown = d.payments
    .filter((p) => !term || p.workspaceName.toLowerCase().includes(term))
    .filter((p) => kind === "all" || (kind === "topup" ? p.kind === "topup" : p.kind !== "topup"))
    .filter((p) => status === "all" || (status === "paid" ? isPaid(p) : !isPaid(p)));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const at = Math.min(page, pages - 1);
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0); };
  const exportCsv = () => {
    const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [["Account", "What", "Amount", "Refunded", "Currency", "Status", "When", "Payment id"], ...shown.map((p) => [p.workspaceName, p.kind === "topup" ? "Credit top-up" : "Subscription", String(p.amountMinor / 100), String(p.refundedMinor / 100), p.currency, p.status, p.createdAt, p.id])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "mushin-payments.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const active = paying + trials + comp;
  return (
    // Owner design (29 Nov) for this page is set in Geist, unlike the rest of the console.
    <div className="space-y-7 font-sans">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#00687a]"><span className="h-1.5 w-1.5 rounded-full bg-[#06B6D4]" />Revenue engine // Billing</p>
          <h1 className="mt-1 text-[34px] font-semibold leading-tight tracking-tight text-slate-900">Subscriptions</h1>
          <p className="mt-1 text-[14px] text-slate-600">Active revenue tiers, plan distribution and billing records. Read {fmtWhen(d.at)}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] font-semibold uppercase tracking-wide text-slate-700 shadow-sm"><Receipt className="h-4 w-4" />Received, 30 days: {money(received, currency)}</span>
          {canEditPricing && <button type="button" onClick={() => setPricing((v) => !v)} aria-expanded={pricing} className="inline-flex items-center gap-2 rounded-xl bg-[#0A0F24] px-4 py-2.5 text-[13.5px] font-semibold text-white hover:bg-black">Edit plans &amp; credit costs</button>}
        </div>
      </div>
      {canEditPricing && pricing && <PricingCard canEdit />}
      {/* Bank transfer receipts to review (owner, 8 Dec); only the CEO approves or rejects. */}
      <BankReceipts canDecide={canEditPricing} />

      <div className="grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm md:grid-cols-3 md:divide-x md:divide-slate-200/80">
        {[
          { label: "Monthly recurring revenue", value: money(mrr, currency), note: "Paying accounts × their plan's list price", foot: `${fmtNum(paying)} paying account${paying === 1 ? "" : "s"}`, icon: <TrendingUp className="h-3.5 w-3.5" />, chip: "List prices" },
          { label: "Active subscriptions", value: `${fmtNum(active)} account${active === 1 ? "" : "s"}`, note: `${fmtNum(paying)} paying · ${fmtNum(trials)} on trial · ${fmtNum(comp)} given by MUSHIN`, foot: `${fmtNum(d.withoutPlan)} without a plan`, icon: <CreditCard className="h-3.5 w-3.5" />, chip: `${fmtNum(d.accounts)} accounts in all` },
          { label: "Average revenue per paying account", value: paying ? money(Math.round(mrr / paying), currency) : "—", note: "Monthly, at list prices", foot: `${paid30.length} payment${paid30.length === 1 ? "" : "s"} in the last 30 days`, icon: <Layers className="h-3.5 w-3.5" />, chip: "Per month" },
        ].map((k) => (
          <div key={k.label} className="flex flex-col justify-between gap-5 p-6">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-600">{k.label}</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2 py-0.5 text-[10.5px] font-semibold text-cyan-800">{k.icon}{k.chip}</span>
            </div>
            <div>
              <div className="text-[34px] font-semibold leading-none tracking-tight text-slate-900">{k.value}</div>
              <p className="mt-2 text-[13px] text-slate-600">{k.note}</p>
            </div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{k.foot}</p>
          </div>
        ))}
      </div>

      <section aria-label="Plan distribution" className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-slate-900"><Layers className="h-4 w-4 text-[#00687a]" />Plan distribution matrix</h2>
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-600">All plans billed monthly · {currency}</span>
        </div>
        <div className="grid grid-cols-1 overflow-visible rounded-2xl border border-slate-200/80 bg-white shadow-sm lg:grid-cols-3">
          {d.plans.map((p, i) => {
            const top = p.id === popular;
            const tag = PLAN_TAG[Math.min(i, PLAN_TAG.length - 1)] ?? PLAN_TAG[0];
            const share = Math.round((p.accounts / planned) * 100);
            return (
              <div key={p.id} className={`relative flex flex-col justify-between gap-5 p-6 ${top ? "z-10 -my-px rounded-2xl border-2 border-cyan-400 bg-white shadow-lg shadow-cyan-100" : i > 0 ? "lg:border-l lg:border-slate-200/80" : ""}`}>
                {top && <span className="absolute -top-3 right-6 inline-flex items-center gap-1 rounded-full bg-cyan-800 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white"><Star className="h-3 w-3 fill-white" />Most popular</span>}
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider"><span className={`rounded-md px-2 py-0.5 ${tag?.tone}`}>{tag?.label}</span><span className={top ? "text-cyan-700" : "text-slate-600"}>{share}% share</span></div>
                  <div className="mt-3 flex items-baseline justify-between gap-2">
                    <h3 className="text-[20px] font-semibold text-slate-900">{p.name} tier</h3>
                    <div className="text-[16px] font-semibold text-slate-900">{money(p.displayMonthlyMinor, p.displayCurrency)}<span className="text-[12px] font-normal text-slate-500">/mo</span></div>
                  </div>
                  <p className="mt-1 text-[13px] text-slate-600">{fmtNum(p.monthlyCredits)} credits every month for search, Find new creators and contacts.</p>
                  <dl className={`mt-4 space-y-2.5 rounded-xl p-4 text-[13px] ${top ? "bg-cyan-50/60" : "bg-slate-50"}`}>
                    <div className="flex justify-between"><dt className="text-slate-600">Active subscriptions</dt><dd className={`font-semibold ${top ? "text-cyan-800" : "text-slate-900"}`}>{fmtNum(p.paying)}{p.trialing + p.complimentary > 0 ? ` (+${fmtNum(p.trialing + p.complimentary)} trial/given)` : ""}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-600">Monthly revenue</dt><dd className="font-semibold text-slate-900">{money(p.paying * p.displayMonthlyMinor, p.displayCurrency)}/mo</dd></div>
                    <div className="flex items-center justify-between"><dt className="text-slate-600">Quota entitlement</dt><dd className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11.5px] font-semibold text-slate-800">{fmtNum(p.monthlyCredits)} credits</dd></div>
                  </dl>
                </div>
                <div>
                  <div className="mb-1.5 flex justify-between font-mono text-[10.5px] uppercase tracking-wider"><span className={top ? "text-cyan-800" : "text-slate-600"}>Base penetration</span><span className="font-semibold text-slate-900">{fmtNum(p.accounts)} / {fmtNum(d.accounts)}</span></div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${top ? "bg-[#00687a]" : i === 2 ? "bg-[#0A0F24]" : "bg-slate-500"}`} style={{ width: `${share}%` }} /></div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section aria-label="Payments" className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 p-6 lg:flex-row lg:items-start">
          <div>
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-slate-900"><Receipt className="h-4 w-4" />Recent billing &amp; top-up ledger</h2>
            <p className="mt-1 text-[13px] text-slate-600">Recorded by the payment provider, newest first (the last 100). Open one for its receipt.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-52"><SearchInput value={text} onChange={reset(setText)} placeholder="Filter by account…" label="Filter payments by account" /></div>
            <select value={kind} onChange={(e) => reset(setKind)(e.target.value as Kind)} aria-label="Payment kind" className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-800">
              <option value="all">All kinds</option><option value="subscription">Subscriptions</option><option value="topup">Credit top-ups</option>
            </select>
            <select value={status} onChange={(e) => reset(setStatus)(e.target.value as Status)} aria-label="Payment status" className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-800">
              <option value="all">Any status</option><option value="paid">Paid</option><option value="other">Pending or failed</option>
            </select>
            <button type="button" onClick={exportCsv} disabled={shown.length === 0} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-[13px] font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"><Download className="h-4 w-4" />Export CSV</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-[13.5px]">
            <thead><tr className="border-y border-slate-200/80 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600"><th className="px-6 py-3">Customer / brand</th><th className="px-4 py-3">Action / plan</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Refunded</th><th className="px-4 py-3">Timestamp</th><th className="px-6 py-3 text-right">Status &amp; receipt</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-10 text-center text-[13px] text-slate-600">{d.payments.length === 0 ? "No payments recorded yet. They appear here once the payment provider is live and a customer pays." : "No payment matches the filters."}</td></tr>
              ) : shown.slice(at * PAGE, at * PAGE + PAGE).map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/80">
                  <td className="px-6 py-3.5"><span className="flex items-center gap-3"><span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#131b2e] text-[12px] font-bold text-white">{initials(p.workspaceName)}</span><span className="font-semibold text-slate-900">{p.workspaceName}</span></span></td>
                  <td className="px-4 py-3.5"><span className="flex items-center gap-2"><span className={`h-1.5 w-1.5 rounded-full ${p.kind === "topup" ? "bg-cyan-500" : "bg-[#0A0F24]"}`} />{p.kind === "topup" ? "Credit top-up" : "Subscription payment"}</span></td>
                  <td className="px-4 py-3.5 font-semibold text-slate-900">{money(p.amountMinor, p.currency)}</td>
                  <td className="px-4 py-3.5 text-slate-600">{p.refundedMinor ? money(p.refundedMinor, p.currency) : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11.5px] text-slate-600">{fmtWhen(p.createdAt)}</td>
                  <td className="px-6 py-3.5 text-right"><span className="inline-flex items-center gap-2"><Badge tone={isPaid(p) ? "emerald" : "amber"}>{isPaid(p) ? "Paid" : p.status}</Badge><button type="button" onClick={() => setOpen(p)} className="text-[12px] font-semibold text-[#00687a] hover:underline">Receipt</button></span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-6 py-3.5 text-[11.5px] font-semibold uppercase tracking-wider text-slate-600">
          <span>Showing {fmtNum(Math.min(shown.length, PAGE, Math.max(0, shown.length - at * PAGE)))} of {fmtNum(shown.length)} payment records</span>
          <div className="flex items-center gap-2 normal-case tracking-normal">
            <button type="button" disabled={at === 0} onClick={() => setPage(at - 1)} className="rounded-lg px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40">Previous</button>
            <span className="tabular-nums">{at + 1} of {pages}</span>
            <button type="button" disabled={at >= pages - 1} onClick={() => setPage(at + 1)} className="rounded-lg px-3 py-1.5 font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-40">Next</button>
          </div>
        </div>
      </section>
      {open && <ReceiptDrawer p={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
