import type { AiReviewConfig } from "@mushin/core";
import { HuggingFaceAiReviewProvider } from "./huggingface";
import type { AiReviewProvider, AiReviewStatus } from "./types";

export * from "./types";
export { redactForInference } from "./redact";
export { HuggingFaceAiReviewProvider } from "./huggingface";

/** The default: every case stays with manual review, and the status says why. */
export class DisabledAiReviewProvider implements AiReviewProvider {
  constructor(private readonly c: Pick<AiReviewConfig, "token" | "model" | "revision" | "tasks" | "dailyCallCap"> | null = null) {}

  status(): AiReviewStatus {
    return {
      mode: "disabled", token: this.c?.token ? "configured" : "missing", model: this.c?.model ?? null, revision: this.c?.revision ?? null,
      tasks: [], dailyCallCap: this.c?.dailyCallCap ?? 0, callsToday: 0, circuit: "closed",
      lastSuccessAt: null, lastFailureAt: null, lastFailureReason: null, health: "off",
    };
  }

  async review() {
    return { kind: "manual" as const, reason: (this.c?.token && this.c.model ? "disabled" : "not_configured") as "disabled" | "not_configured" };
  }
}

export function createAiReviewProvider(c: AiReviewConfig, o: { fetch?: typeof fetch } = {}): AiReviewProvider {
  if (!c.enabled || !c.token || !c.model) return new DisabledAiReviewProvider(c);
  return new HuggingFaceAiReviewProvider({
    token: c.token, model: c.model, revision: c.revision, tasks: c.tasks, dailyCallCap: c.dailyCallCap, minConfidence: c.minConfidence,
    ...(o.fetch ? { fetch: o.fetch } : {}),
  });
}
