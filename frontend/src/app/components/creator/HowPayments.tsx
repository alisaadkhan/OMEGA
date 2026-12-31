import { useState } from "react";
import { BadgeCheck, ChevronDown, Info, Lock, Wallet } from "lucide-react";
import { useDealPolicy } from "../../api/escrow";
import { RAILS } from "../orders/deal-copy";
import { PageHead } from "./Shell";
import { BTN_DARK, Card, Pill } from "./ui";
import type { CreatorView } from "./views";

/**
 * How payments work (owner's mockup, 30 Dec): three steps and a few questions, in plain words. Every number comes from
 * MUSHIN's escrow policy (/v1/deals/policy), so the page never promises a window the server does not keep.
 */
const hours = (h: number) => (h % 24 === 0 && h >= 48 ? `${h / 24} days` : `${h} hours`);

function Faq({ q, children, open, onToggle, id }: { q: string; children: React.ReactNode; open: boolean; onToggle: () => void; id: string }) {
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="flex w-full items-center justify-between gap-4 p-4 text-left transition-colors hover:bg-[#F8FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#06B6D4] sm:p-6">
        <span className="text-[14px] font-semibold text-[#0A0F24] sm:text-[16px]">{q}</span>
        <ChevronDown className={`h-5 w-5 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180 text-[#0E7490]" : "text-[#475569]"}`} aria-hidden />
      </button>
      {open && <div id={id} className="pop-in px-4 pb-4 text-[14px] text-[#475569] sm:px-6 sm:pb-6">{children}</div>}
    </div>
  );
}

export function HowPayments({ go }: { go: (v: CreatorView) => void }) {
  const p = useDealPolicy().data;
  const [open, setOpen] = useState(0);
  const approve = p ? hours(p.autoReleaseHours) : "a few days";
  const clear = p ? hours(p.clearanceWindowHours) : "a short clearing period";
  const steps = [
    { icon: Lock, title: "Brand pays deposit", text: "Before you start, the brand transfers the full deal amount to MUSHIN and sends the receipt. MUSHIN staff match it on the bank statement, then the deal shows as paid and held.", foot: <Pill tone="cyan">Held safely</Pill> },
    { icon: BadgeCheck, title: "You post & the brand approves", text: `You publish the agreed posts on your confirmed account and send the links. The brand has ${approve} to approve or ask for a change; after that, it is approved automatically.`, foot: <Pill tone="amber">{approve} to review</Pill> },
    { icon: Wallet, title: "Payout after a safety hold", text: `Once approved, the payment clears for ${clear}, then MUSHIN pays you in rupees to the account you added in Payouts.`, foot: <Pill tone="cyan">Direct PKR payout</Pill> },
  ];
  const faqs: [string, React.ReactNode][] = [
    ["Is real money moving right now?", p?.liveMoney ? "Yes. Deposits and payouts are live and checked by MUSHIN staff." : "No. MUSHIN payments are in test mode until the founder confirms the fees and terms. Balances and deals show the flow, but no real money moves."],
    [`Why is there a ${clear} safety hold?`, "It gives the brand time to check the post stays live, and protects both sides if something was wrong. Then the money is yours."],
    ["What if the brand never responds?", `If the brand does not approve, ask for a change or open a dispute within ${approve} of your delivery, the work is approved automatically and the payment moves to clearing.`],
    ["Which payout methods can I use?", <>MUSHIN pays to {RAILS.map(([, l]) => l).join(", ")}. You add it in Payouts; only its last 4 characters are ever shown, and a change starts a {p ? hours(p.payoutCooldownHours) : "short"} security wait.</>],
    ["Does MUSHIN take a fee?", p && p.commissionBps !== null ? `Yes: ${p.commissionBps / 100}% of the deal, included in the brand's total. Every deal shows what you receive before you accept.` : "The fee is set before payments go live. Every deal shows what you receive before you accept it."],
  ];
  return (
    <div>
      {p && !p.liveMoney && <div role="status" className="rise mb-8 flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#FFFBEB] px-4 py-3 text-[14px] font-semibold text-[#92400E]"><Info className="h-4 w-4 shrink-0" aria-hidden />Draft preview — test mode, no real money yet.</div>}
      <div className="mb-10 max-w-3xl">
        <Pill tone="cyan" className="mb-4"><span className="h-1.5 w-1.5 rounded-full bg-[#06B6D4]" />Protected payments</Pill>
        <PageHead title="How payments work" sub="Every brand deal is protected from start to finish. The brand pays MUSHIN before you start, and you are paid in PKR after the work is approved." />
      </div>
      <section className="mb-12 grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6" aria-label="Payment steps">
        {steps.map((s, i) => (
          <Card key={s.title} as="article" className="rise lift flex flex-col justify-between gap-4 p-5 sm:p-6" style={{ ["--i" as string]: i + 1 }}>
            <div>
              <div className="mb-5 flex items-center justify-between"><Pill tone="cyan"><span className="tabular-nums">Step 0{i + 1}</span></Pill><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ECFEFF] text-[#0E7490]"><s.icon className="h-5 w-5" aria-hidden /></span></div>
              <h2 className="mb-2 text-[20px] font-semibold text-[#0A0F24]">{s.title}</h2>
              <p className="text-[14px] text-[#475569]">{s.text}</p>
            </div>
            <div className="border-t border-[#E2E8F0] pt-4">{s.foot}</div>
          </Card>
        ))}
      </section>
      <section className="mb-12 max-w-4xl" aria-labelledby="faq-h">
        <h2 id="faq-h" className="mb-2 text-[24px] font-semibold text-[#0A0F24]">Common questions</h2>
        <p className="mb-6 text-[14px] text-[#475569]">Plain answers on deposits, holds and payouts.</p>
        <Card className="divide-y divide-[#E2E8F0] overflow-hidden" as="div">
          {faqs.map(([q, a], i) => <Faq key={q} id={`faq-${i}`} q={q} open={open === i} onToggle={() => setOpen(open === i ? -1 : i)}>{a}</Faq>)}
        </Card>
      </section>
      <Card className="flex flex-col items-start justify-between gap-6 p-6 md:flex-row md:items-center md:p-8">
        <div><h2 className="mb-1 text-[20px] font-semibold text-[#0A0F24]">Ready to get paid?</h2><p className="text-[14px] text-[#475569]">Add where MUSHIN pays you, then confirm your accounts to receive brand offers.</p></div>
        <button type="button" onClick={() => go("payouts")} className={BTN_DARK}>Set up payouts →</button>
      </Card>
    </div>
  );
}
