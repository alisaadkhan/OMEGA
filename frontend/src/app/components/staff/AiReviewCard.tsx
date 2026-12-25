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
