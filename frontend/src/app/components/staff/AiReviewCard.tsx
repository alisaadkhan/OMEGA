import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { z } from "zod";
import { adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Card, errText } from "./kit";

/**
 * AI review status (CP-3, spec §20): read-only. The access token is never sent to the browser, only whether one is set.
 * Turning AI review on, the model and the daily limit are deployment settings the CEO changes; this card only shows them.
 */
const statusSchema = z.object({
  mode: z.enum(["disabled", "huggingface"]),
  token: z.enum(["configured", "missing"]),
  model: z.string().nullable(),
  tasks: z.array(z.string()),
  dailyCallCap: z.number(),
  callsToday: z.number(),
  circuit: z.enum(["closed", "open"]),
  lastFailureReason: z.string().nullable(),
  health: z.enum(["off", "configured_not_checked", "last_call_ok", "last_call_failed"]),
});

const HEALTH = {
  off: "Off",
  configured_not_checked: "On, not used yet",
  last_call_ok: "On, last request answered",
  last_call_failed: "On, last request failed (cases stay with people)",
} as const;
const TASK = { creator_checks: "Creator Checks", claim_evidence: "Claim evidence", demographics_evidence: "Audience screenshots", profile_moderation: "Profile edits", moderation: "Reports", case_summary: "Case summaries" } as Record<string, string>;

export function AiReviewCard() {
  const q = useQuery({ queryKey: ["admin", "ai-review-status"], queryFn: () => adminRequest("/admin/v1/ai-review/status", statusSchema) });
  const row = (label: string, value: string) => (
    <div key={label} className="flex items-center justify-between gap-4 py-3"><dt className="text-[13px] font-semibold text-slate-600">{label}</dt><dd className="text-right text-[13.5px] font-bold text-slate-900">{value}</dd></div>
  );
  return (
    <Card label="AI review">
      <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-100 bg-cyan-50 text-cyan-700"><Sparkles className="h-5 w-5" /></div>
        <div><h2 className="text-base font-bold text-slate-900">AI review</h2><p className="mt-0.5 text-xs text-slate-500">A second opinion for reviewers. It never approves, rejects, pays or bans anyone: a person always decides.</p></div>
      </div>
      {q.isPending ? <div className="mt-4"><LoadingBlock lines={3} /></div> : q.isError ? <div className="mt-4"><ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /></div> : (
        <>
          <dl className="mt-2 divide-y divide-slate-100">
            {row("Status", HEALTH[q.data.health])}
            {row("Access token", q.data.token === "configured" ? "Set" : "Not set")}
            {row("Model", q.data.model ?? "Not chosen")}
            {row("Used for", q.data.tasks.length ? q.data.tasks.map((t) => TASK[t] ?? t).join(", ") : "Nothing yet")}
            {row("Daily limit", q.data.dailyCallCap > 0 ? `${q.data.callsToday} of ${q.data.dailyCallCap} requests today` : "0 (no requests allowed)")}
            {q.data.circuit === "open" && row("Paused", "Several requests failed in a row; it tries again in a few minutes")}
          </dl>
          <p className="mt-4 rounded-2xl bg-[#F8FAFC] px-4 py-3 text-xs text-slate-600">Turning AI review on, choosing the model and the daily limit are settings the CEO changes where the app is hosted. Until then every case stays with your team.</p>
        </>
      )}
    </Card>
  );
}

/** The answer of POST /admin/v1/ai-review/creators/:id (spec §20.5): advisory text, or why the case stays manual. */
const runSchema = z.object({
  advisoryOnly: z.literal(true),
  outcome: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("advisory"),
      result: z.object({
        summary: z.string(),
        extracted: z.array(z.object({ field: z.string(), value: z.string() })),
        matched: z.array(z.string()),
        missing: z.array(z.string()),
        contradictions: z.array(z.string()),
        riskIndicators: z.array(z.string()),
        recommendation: z.enum(["no_issue_found", "needs_human_review", "request_more_evidence", "escalate"]),
        confidence: z.number(),
      }),
      meta: z.object({ model: z.string(), revision: z.string().nullable(), reviewedAt: z.string(), version: z.string(), caseVersion: z.string(), inputFields: z.array(z.string()) }),
    }),
    z.object({ kind: z.literal("manual"), reason: z.string() }),
  ]),
});
type AiRun = z.infer<typeof runSchema>;

/** Why a case stayed with people, in plain words (every reason the server can give). */
export const MANUAL_REASON: Record<string, string> = {
  disabled: "AI review is switched off, so this case stays with you.",
  not_configured: "AI review is not set up yet (no model or access token), so this case stays with you.",
  task_disabled: "AI review is not switched on for Creator Checks.",
  input_too_large: "This creator's details are too long to send; review them yourself.",
  budget_exhausted: "Today's AI review limit is used up.",
  circuit_open: "Several AI requests failed in a row; it tries again in a few minutes.",
  timeout: "The AI service did not answer in time.",
  rate_limited: "The AI service asked us to slow down; try again later.",
  unauthorized: "The AI service refused the access token.",
  provider_error: "The AI service had a problem.",
  invalid_output: "The AI answer did not match the required format, so it was thrown away.",
  low_confidence: "The AI was not confident enough to say anything useful.",
  protected_case: "Not sent: a possible minor, a hidden creator or one reserved for an account is never sent to an outside model.",
};
const RECOMMENDATION = { no_issue_found: "No issue found", needs_human_review: "Needs a closer look", request_more_evidence: "Ask for more evidence", escalate: "Escalate" } as const;

/** "Run AI review" on one creator in Creator Checks. The result is advice for the reviewer; it changes nothing. */
export function AiReviewRun({ creatorId }: { creatorId: string }) {
  const [run, setRun] = useState<{ busy: boolean; data: AiRun | null; error: string | null }>({ busy: false, data: null, error: null });
  const start = async () => {
    setRun({ busy: true, data: null, error: null });
    try {
      setRun({ busy: false, data: await adminRequest(`/admin/v1/ai-review/creators/${creatorId}`, runSchema, { method: "POST", body: {} }), error: null });
    } catch (e) {
      setRun({ busy: false, data: null, error: errText(e) });
    }
  };
  const o = run.data?.outcome;
  const list = (title: string, items: string[]) => items.length > 0 && (
    <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{title}</p><ul className="mt-1 list-disc space-y-0.5 pl-4">{items.map((x) => <li key={x}>{x}</li>)}</ul></div>
  );
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-[12.5px] text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800"><Sparkles aria-hidden className="h-3.5 w-3.5 text-cyan-700" />AI review (advice only)</p>
        <button type="button" onClick={() => void start()} disabled={run.busy} className="rounded-lg bg-[#0A0F24] px-3 py-1.5 text-xs font-semibold text-white hover:bg-black disabled:opacity-60">
          {run.busy ? "Reviewing…" : o ? "Run again" : "Run AI review"}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">It reads what you see here and suggests a next step. It never approves, rejects or changes anything: you decide. Each run is in the Activity Log.</p>
      <div role="status" aria-live="polite">
        {run.error && <p className="mt-2 text-xs text-red-700">{run.error}</p>}
        {o?.kind === "manual" && <p className="mt-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs">{MANUAL_REASON[o.reason] ?? "This case stays with you."}</p>}
        {o?.kind === "advisory" && (
          <div className="mt-2 space-y-2.5">
            <p><span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-800 ring-1 ring-amber-200">AI-assisted, not verified</span> <span className="font-semibold">{RECOMMENDATION[o.result.recommendation]}</span></p>
            <p>{o.result.summary}</p>
            {o.result.extracted.length > 0 && (
              <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Read from the evidence</p>
                <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">{o.result.extracted.map((x, i) => <Fragment key={i}><dt className="font-semibold">{x.field}</dt><dd>{x.value}</dd></Fragment>)}</dl></div>
            )}
            {list("Matches", o.result.matched)}
            {list("Missing", o.result.missing)}
            {list("Contradictions", o.result.contradictions)}
            {list("Risk signs", o.result.riskIndicators)}
            <p className="text-[11px] text-slate-500">
              Model score {Math.round(o.result.confidence * 100)} of 100: the model's own number, not a probability or a check of the facts.
              {" "}{o.meta.model}{o.meta.revision ? ` @ ${o.meta.revision}` : ""} · review {o.meta.version} · {new Date(o.meta.reviewedAt).toLocaleString()} · fields sent: {o.meta.inputFields.join(", ") || "none"}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
