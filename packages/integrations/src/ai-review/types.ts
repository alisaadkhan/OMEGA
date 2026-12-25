import { z } from "zod";
import type { AiReviewTask } from "@mushin/core";

/**
 * Advisory AI review (CP-3, spec §20). A reviewer's second opinion, never a decision: nothing here can approve a claim,
 * verify an account, release money, ban anyone or lift a protected-minor control. Every outcome is either advisory text
 * for a human or a reason the case stays with manual review.
 */
export const AI_REVIEW_VERSION = "air-1";

/** What a reviewer already sees for one case, already reduced to the fields the task needs (see redact.ts). */
export type AiReviewInput = {
  task: AiReviewTask;
  /** The case and the version of its evidence, so a result stays tied to what it read. */
  caseId: string;
  caseVersion: string;
  fields: Record<string, string>;
};

export const aiReviewResultSchema = z
  .object({
    summary: z.string().max(1200),
    /** Text read from the evidence, kept apart from the model's own conclusions. */
    extracted: z.array(z.object({ field: z.string().max(64), value: z.string().max(300) }).strict()).max(30),
    matched: z.array(z.string().max(64)).max(30),
    missing: z.array(z.string().max(64)).max(30),
    contradictions: z.array(z.string().max(300)).max(20),
    riskIndicators: z.array(z.string().max(300)).max(20),
    recommendation: z.enum(["no_issue_found", "needs_human_review", "request_more_evidence", "escalate"]),
    /** The model's own number, not a calibrated probability; below the configured minimum the case stays manual. */
    confidence: z.number().min(0).max(1),
  })
  .strict();
export type AiReviewResult = z.output<typeof aiReviewResultSchema>;

export type ManualReason =
  | "disabled" | "not_configured" | "task_disabled" | "input_too_large" | "budget_exhausted" | "circuit_open"
  | "timeout" | "rate_limited" | "unauthorized" | "provider_error" | "invalid_output" | "low_confidence"
  /** A possible minor, a hidden or another account's reserved creator: never sent to an outside model. */
  | "protected_case";

export type AiReviewMeta = {
  provider: "huggingface";
  model: string;
  revision: string | null;
  reviewedAt: string;
  version: string;
  task: AiReviewTask;
  caseId: string;
  caseVersion: string;
  /** Names of the fields sent (never their values), after redaction dropped any. */
  inputFields: string[];
};

export type AiReviewOutcome =
  | { kind: "advisory"; result: AiReviewResult; meta: AiReviewMeta }
  | { kind: "manual"; reason: ManualReason; meta?: AiReviewMeta };

export type AiReviewStatus = {
  mode: "disabled" | "huggingface";
  /** Whether a token is set. Its value is never part of any answer. */
  token: "configured" | "missing";
  model: string | null;
  revision: string | null;
  tasks: AiReviewTask[];
  dailyCallCap: number;
  callsToday: number;
  circuit: "closed" | "open";
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastFailureReason: ManualReason | null;
  /** A static configuration check, never a claimed connection: the live state is only known after a real call. */
  health: "off" | "configured_not_checked" | "last_call_ok" | "last_call_failed";
};

export interface AiReviewProvider {
  status(): AiReviewStatus;
  /** Never throws for provider trouble: any failure is a `manual` outcome, so the human workflow always continues. */
  review(input: AiReviewInput): Promise<AiReviewOutcome>;
}
