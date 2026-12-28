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
  ) {
    super(message);
    this.name = "ApiError";
  }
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
    throw new ApiError("INTERNAL", `Unexpected server response (${res.status}). Please try again.`, res.status, res.headers.get("x-request-id"));
  }
  // No schema: the caller only needs success (a 204, e.g. "mark as read"); there is nothing to read.
  if (schema === null) return null as z.output<S>;
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError("INTERNAL", "Unexpected response from the server.", res.status, res.headers.get("x-request-id"));
  return parsed.data;
}
