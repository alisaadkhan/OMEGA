import { errorEnvelopeSchema, type ErrorCode } from "@mushin/contracts";
import type { z } from "zod";

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | "NETWORK",
    message: string,
    readonly status: number,
    readonly requestId: string | null,
    /** The server's error.details.reason, when it gave one (e.g. "do_not_re_add"). */
    readonly reason: string | null = null,
    /** Rate limited (429): when trying again is allowed (epoch ms), from Retry-After; null otherwise. */
    readonly retryAt: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Plain words for a wait: "45 seconds", "1 minute", "a few minutes". */
export function waitWords(seconds: number): string {
  if (seconds <= 1) return "a moment";
  if (seconds < 60) return `${seconds} seconds`;
  if (seconds < 120) return "1 minute";
  return seconds <= 600 ? `${Math.ceil(seconds / 60)} minutes` : "a few minutes";
}

/** A 429 said in plain English, never "Too Many Requests" or an error code (31 Dec). */
export const rateLimitMessage = (seconds: number) => `Too many tries right now. Please wait ${waitWords(seconds)} and try again.`;

function retryAfterSeconds(res: Response, details: Record<string, unknown> | undefined): number {
  const header = Number(res.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) return Math.ceil(header);
  const fromBody = Number(details?.["retryAfterSeconds"]);
  return Number.isFinite(fromBody) && fromBody > 0 ? Math.ceil(fromBody) : 60;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function readApiResponse<S extends z.ZodType>(res: Response, schema: S | null): Promise<z.output<S>> {
  const text = await res.text();
  const body = text ? parseJson(text) : null;
  if (!res.ok) {
    if (res.status === 429) {
      const env = errorEnvelopeSchema.safeParse(body);
      const wait = retryAfterSeconds(res, env.success ? env.data.error.details : undefined);
      throw new ApiError("RATE_LIMITED", rateLimitMessage(wait), 429, env.success ? env.data.error.requestId : res.headers.get("x-request-id"), null, Date.now() + wait * 1000);
    }
    const envelope = errorEnvelopeSchema.safeParse(body);
    if (envelope.success) {
      const e = envelope.data.error;
      // "Request validation failed" tells people nothing: show the first field's own message instead.
      const issues = e.details?.["issues"];
      const first = Array.isArray(issues) ? (issues[0] as { message?: unknown } | undefined)?.message : undefined;
      const message = e.code === "VALIDATION_FAILED" && typeof first === "string" && first ? first : e.message;
      const reason = e.details?.["reason"];
      throw new ApiError(e.code, message, res.status, e.requestId, typeof reason === "string" ? reason : null);
    }
    // Never a raw status code or server text: a plain sentence for each kind of failure.
    const plain = res.status === 403 ? "You don't have access to this." : res.status === 404 ? "This isn't available any more." : res.status === 409 ? "This changed in the meantime. Reload the page and try again." : "Something went wrong on our side. Please try again in a moment.";
    throw new ApiError("INTERNAL", plain, res.status, res.headers.get("x-request-id"));
  }
  // No schema: the caller only needs success (a 204, e.g. "mark as read"); there is nothing to read.
  if (schema === null) return null as z.output<S>;
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server.", res.status, res.headers.get("x-request-id"));
  return parsed.data;
}
