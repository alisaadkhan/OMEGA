import { Fragment, useState } from "react";
import { Check } from "lucide-react";
import type { CreatorClaim, CreatorStudio } from "@mushin/contracts";
import { PlatformIcon } from "../dashboard/PlatformIcon";
import { AddAccount, Method } from "./ClaimFlow";
import { CLAIM_STATE_COPY, METHOD_COPY, REASON_COPY } from "./copy";
import { PageHead } from "./Shell";
import { Bar, Card, Pill, type PillTone } from "./ui";
import type { CreatorView } from "./views";

/**
 * Confirm your accounts (owner's mockup, 30 Dec): find your profile → prove ownership → review & finish. One account is in
 * focus with its ways to verify (Option A, OR, Option B…, the bio code first when it is open); every account is below.
 */
const DONE = new Set(["verified_anchor", "auto_verified_via_anchor"]);
const CLOSED = new Set(["disputed_claim", "rejected", "suspended"]);
const ORDER = ["tier1_email", "tier3c_bio_code", "tier2_oauth", "tier3a_anchor_link", "tier3b_dm", "tier3d_screenshot"];
const PLATFORM_NAME: Record<CreatorClaim["platform"], string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook" };
const tone = (c: CreatorClaim): PillTone => (DONE.has(c.state) ? "cyan" : CLOSED.has(c.state) ? "rose" : c.state === "pending_review" ? "slate" : "amber");

function Steps({ step }: { step: 1 | 2 | 3 }) {
  const items = [["Find your profile", "Find profile"], ["Prove ownership", "Prove"], ["Review & finish", "Finish"]] as const;
  return (
    <ol className="flex items-center justify-between gap-2 pt-1 sm:grid sm:grid-cols-3 sm:gap-3">
      {items.map(([long, short], i) => {
        const n = i + 1;
        const done = n < step;
        const now = n === step;
        return (
          <Fragment key={long}>
            {i > 0 && <li aria-hidden className="h-px flex-1 bg-[#E2E8F0] sm:hidden" />}
            <li className="flex items-center gap-1.5 sm:gap-2" aria-current={now ? "step" : undefined}>
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums sm:h-6 sm:w-6 ${done ? "bg-[#ECFEFF] text-[#0E7490]" : now ? "bg-[#0A0F24] text-white" : "bg-[#F1F5F9] text-[#475569]"}`}>{done ? <Check className="h-3.5 w-3.5" aria-hidden /> : n}</span>
              <span className={`truncate text-[11px] font-semibold sm:text-[12px] ${done ? "text-[#0E7490]" : now ? "text-[#0A0F24]" : "text-[#475569]"}`}><span className="sm:hidden">{n}. {short}</span><span className="hidden sm:inline">{n}. {long}</span></span>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function Focus({ claim }: { claim: CreatorClaim }) {
  const usable = claim.options.filter((o) => o.available).sort((a, b) => ORDER.indexOf(a.method) - ORDER.indexOf(b.method));
  const unavailable = claim.options.filter((o) => !o.available && o.note);
  const open = !DONE.has(claim.state) && !CLOSED.has(claim.state) && claim.state !== "pending_review";
  return (
    <Card key={claim.id} className="pop-in p-5 md:p-8" label={`@${claim.handle}`}>
      <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-5 sm:items-center">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] sm:h-12 sm:w-12"><PlatformIcon platform={claim.platform} className="h-6 w-6" /></span>
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-[#0A0F24] sm:text-[20px]">{PLATFORM_NAME[claim.platform]}</h2>
            <p className="truncate text-[13px] text-[#475569] tabular-nums sm:text-[14px]">
              <a href={claim.url} target="_blank" rel="noreferrer noopener" className="hover:underline">@{claim.handle}</a>{claim.followerBand ? ` · ${claim.followerBand} followers` : ""}
            </p>
          </div>
        </div>
        <Pill tone={tone(claim)}>{CLAIM_STATE_COPY[claim.state].label}</Pill>
      </div>
      <p className="mt-5 text-[14px] text-[#475569]">{CLAIM_STATE_COPY[claim.state].help}</p>
      {claim.stateReason && REASON_COPY[claim.stateReason] && <p className="mt-1 text-[13px] text-[#475569]">{REASON_COPY[claim.stateReason]}</p>}
      {open && (usable.length === 0 ? <p className="mt-5 text-[13px] text-[#475569]">No method is open for this account right now. MUSHIN staff will help you.</p> : (
        <ul className="mt-6">
          {usable.map((o, i) => (
            <Fragment key={o.method}>
              {i > 0 && <li aria-hidden className="relative my-7 flex list-none items-center"><span className="flex-grow border-t border-[#E2E8F0]" /><span className="mx-4 text-[11px] font-semibold uppercase tracking-wider text-[#475569]">or</span><span className="flex-grow border-t border-[#E2E8F0]" /></li>}
              <Method claim={claim} method={o.method} note={o.note} option={{ letter: String.fromCharCode(65 + i), recommended: i === 0 && usable.length > 1 }} />
            </Fragment>
          ))}
        </ul>
      ))}
      {open && unavailable.length > 0 && <ul className="mt-6 space-y-1 border-t border-[#E2E8F0] pt-4 text-[12px] text-[#475569]">{unavailable.map((o) => <li key={o.method}>{METHOD_COPY[o.method].title}: {o.note}</li>)}</ul>}
    </Card>
  );
}

export function ConfirmAccounts({ studio, go }: { studio: CreatorStudio; go: (v: CreatorView) => void }) {
  const claims = studio.claims;
  const firstOpen = claims.find((c) => !DONE.has(c.state) && !CLOSED.has(c.state) && c.state !== "pending_review") ?? claims[0];
  const [focusId, setFocusId] = useState<string | null>(null);
  const focus = claims.find((c) => c.id === focusId) ?? firstOpen;
  const done = claims.filter((c) => DONE.has(c.state)).length;
  const step: 1 | 2 | 3 = claims.length === 0 ? 1 : claims.every((c) => DONE.has(c.state) || c.state === "pending_review") ? 3 : 2;
  const canAdd = !studio.protectedMinor && studio.account?.status === "active";
  return (
    <div className="mx-auto max-w-[860px]">
      <PageHead title="Confirm your accounts" back={{ label: "Back to Media Kit", onClick: () => go("profile") }}
        right={<span className="text-[13px] text-[#475569] tabular-nums sm:text-[14px]">Step {step} of 3 · {done} account{done === 1 ? "" : "s"} confirmed</span>} />
      <div className="rise mb-6 space-y-4" style={{ ["--i" as string]: 1 }}>
        <Bar value={(step / 3) * 100} label={`Step ${step} of 3`} />
        <Steps step={step} />
      </div>
      <div className="space-y-6">
        {focus && <Focus claim={focus} />}
        {claims.length > 0 && (
          <section aria-labelledby="all-accounts" className="rise" style={{ ["--i" as string]: 2 }}>
            <div className="mb-3 flex items-center justify-between"><h3 id="all-accounts" className="text-[12px] font-semibold text-[#475569]">All accounts</h3><span className="text-[13px] text-[#475569] tabular-nums">{claims.length} linked</span></div>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {claims.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => setFocusId(c.id)} aria-pressed={focus?.id === c.id}
                    className={`press flex w-full items-center justify-between gap-2 rounded-xl border bg-white p-3.5 text-left shadow-sm hover:border-[#CBD5E1] ${focus?.id === c.id ? "border-[#06B6D4]" : "border-[#E2E8F0]"}`}>
                    <span className="flex min-w-0 items-center gap-2.5"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9]"><PlatformIcon platform={c.platform} /></span>
                      <span className="min-w-0"><span className="block truncate text-[14px] font-semibold text-[#0A0F24]">@{c.handle}</span><Pill tone={tone(c)} className="mt-1">{DONE.has(c.state) ? "Confirmed" : CLAIM_STATE_COPY[c.state].label}</Pill></span></span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {canAdd && <AddAccount verified={studio.verified} />}
      </div>
    </div>
  );
}
