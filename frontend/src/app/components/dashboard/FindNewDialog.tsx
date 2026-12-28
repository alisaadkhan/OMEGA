import { useEffect, useRef, useState } from "react";
import { LIVE_BRIEF_MIN_WORDS, validateLiveBrief, type LiveEstimate, type LiveRunSize, type LiveSearch } from "@mushin/contracts";
import { useBillingPlans, useBillingSummary } from "../../api/billing";
import { liveDiscoveryRule } from "../../lib/plans";
import { useCreateLiveEstimate, useStartJob } from "../../api/discovery";
import { livePlatformsText, liveSummary } from "../../api/discovery-mapping";
import { useToast } from "../../lib/toast";

const SIZES: LiveRunSize[] = [5, 10, 15];

/**
 * Live search pays to search the platforms, so a letter or a vague word is not enough (owner, 22 Nov): the customer is
 * asked to explain the campaign first, with what is missing named. The same rule (validateLiveBrief) runs on the server.
 */
export function liveBriefProblem(search: LiveSearch): string | null {
  // The server refuses it too (contracts/discovery.ts): MUSHIN never collects Facebook pages itself.
  if (search.filters.platform === "facebook") return "Find New Creators searches Instagram, TikTok and YouTube. Facebook pages are added by the creator or MUSHIN staff: choose another platform or All Platforms.";
  const v = validateLiveBrief(search);
  if (v.ok) return null;
  const short = v.missingRequirements.includes("too_short");
  const rest = v.missingRequirements.filter((r) => r !== "too_short");
  if (short && rest.length === 0) {
    return `Explain your campaign to the AI in at least ${LIVE_BRIEF_MIN_WORDS} words: what kind of creators you need and where. For example: "food bloggers in Lahore".`;
  }
  const needs = v.missingRequirements.includes("topic") && v.missingRequirements.includes("location_or_language")
    ? "what kind of creators you need and where"
    : v.missingRequirements.includes("topic")
      ? "what kind of creators you need (their topic)"
      : v.missingRequirements.includes("location_or_language")
        ? "where your audience is (a city, a country or a language)"
        : "a little more about the creators you need";
  return `Explain your campaign to the AI first: say ${needs}. For example: "food bloggers in Lahore" or "Urdu tech reviewers in Pakistan".`;
}

/** SRS §4.2.2, REQ-02.06: Find New Creators shows its maximum cost and starts only on confirmation. */
export function FindNewDialog({ open, onOpenChange, search, onStarted }: { open: boolean; onOpenChange: (o: boolean) => void; search: LiveSearch; onStarted: (jobId: string) => void }) {
  const [size, setSize] = useState<LiveRunSize>(10);
  const billing = useBillingSummary();
  const pricing = useBillingPlans();
  const estimate = useCreateLiveEstimate();
  const start = useStartJob();
  const toast = useToast();
  const quoteKey = `${JSON.stringify(search)}:${size}`;
  const quoteRequest = useRef(0);
  const [quote, setQuote] = useState<{ key: string; value: LiveEstimate } | null>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const [quotePending, setQuotePending] = useState(false);
  const briefProblem = liveBriefProblem(search);
  useEffect(() => {
    if (!open || briefProblem) {
      quoteRequest.current += 1;
      setQuote(null);
      setQuoteError(null);
      setQuotePending(false);
      return;
    }

    const requestId = ++quoteRequest.current;
    setQuote(null);
    setQuoteError(null);
    setQuotePending(true);
    void estimate.mutateAsync({ search, maxNew: size }).then(
      (value) => {
        if (quoteRequest.current === requestId) setQuote({ key: quoteKey, value });
      },
      (error: unknown) => {
        if (quoteRequest.current === requestId) setQuoteError(error);
      },
    ).finally(() => {
      if (quoteRequest.current === requestId) setQuotePending(false);
    });

    return () => {
      if (quoteRequest.current === requestId) quoteRequest.current += 1;
    };
    // The serialized brief keeps this request stable while the parent re-renders.
  }, [open, quoteKey]);
  const currentQuote = quote?.key === quoteKey ? quote.value : null;
  const max = currentQuote?.maxCredits ?? null;
  const available = billing.data?.balance.available ?? 0;

  if (!open) return null;

  function confirm() {
    if (!currentQuote) return;
    start.mutate(
      { kind: "live", estimateId: currentQuote.estimateId },
      {
        onSuccess: (r) => {
          if (r.status === "started") onStarted(r.job.id);
          toast.info("Finding new creators…", "Results appear here as they are found. Follow progress from the Jobs button.");
          onOpenChange(false);
        },
        onError: (err) => toast.error("Couldn't start Find New Creators", err instanceof Error ? err.message : undefined),
      },
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 px-4" onClick={() => onOpenChange(false)}>
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="text-slate-900" style={{ fontSize: 15, fontWeight: 600 }}>Find new creators</div>
        <p className="mt-1 text-xs text-slate-500">MUSHIN searches Google for “{liveSummary(search)}”, fetches the profiles it doesn’t know yet and assesses them. Creators MUSHIN already knows carry no per-creator charge.</p>
        {/* The platforms set the price (TikTok's is higher): show them so a widened scope can't go unnoticed. */}
        <div className="mt-3 flex justify-between rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-700">
          <span>Platforms searched</span>
          <span style={{ fontWeight: 600 }}>{livePlatformsText(search)}</span>
        </div>
        <div className="mt-4 text-xs text-slate-700" style={{ fontWeight: 600 }}>How many new creators?</div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {SIZES.map((s) => (
            <button key={s} onClick={() => setSize(s)} className={`rounded-md border px-3 py-2 text-xs ${size === s ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`} style={{ fontWeight: 600 }}>
              Up to {s}
            </button>
          ))}
        </div>
        <div className="mt-4 space-y-1 rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-600">
          <div className="flex justify-between"><span>Creators MUSHIN already knows</span><span>no per-creator charge</span></div>
          <div className="flex justify-between border-t border-slate-200 pt-1 text-slate-900" style={{ fontWeight: 600 }}><span>Server quote · up to {size} new creators</span><span>{briefProblem ? "—" : max !== null ? `${max} credits` : quoteError ? "Not available" : "Preparing…"}</span></div>
          {currentQuote && <p className="pt-1 text-[11px] text-slate-500">Quote expires {new Date(currentQuote.expiresAt).toLocaleTimeString()}.</p>}
          <p className="pt-1 text-[11px] text-slate-500" data-testid="live-charging-rule">{pricing.data ? liveDiscoveryRule(pricing.data) : "The final charge is settled when the run finishes, never above this quote; unused credits come back."} Unused credits come back when the run finishes.</p>
          {currentQuote?.minimumCredits !== undefined && <p className="pt-1 text-[11px] text-slate-500">With TikTok included, a search that finds creators costs at least {currentQuote.minimumCredits} credits.</p>}
        </div>
        {briefProblem && <p role="alert" className="mt-2 text-xs text-red-600">{briefProblem}</p>}
        {!briefProblem && quoteError !== null && <p className="mt-2 text-xs text-red-600">{quoteError instanceof Error ? quoteError.message : "Add a specific creator topic and a city, country or language to continue."}</p>}
        {max !== null && available < max && <p className="mt-2 text-xs text-red-600">You have {available} credits. Choose a smaller number or top up.</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => onOpenChange(false)} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50" style={{ fontWeight: 500 }}>Cancel</button>
          <button onClick={confirm} disabled={briefProblem !== null || max === null || quotePending || available < (max ?? 0) || start.isPending} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs text-white hover:bg-slate-800 disabled:opacity-50" style={{ fontWeight: 500 }}>
            {briefProblem ? "Explain your campaign first" : start.isPending ? "Starting…" : quotePending ? "Preparing quote…" : `Confirm · at most ${max ?? "—"} credits`}
          </button>
        </div>
      </div>
    </div>
  );
}
