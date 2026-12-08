import type { z } from "zod";
import { staffSessionResponseSchema } from "@mushin/contracts";
import { ApiError, readApiResponse } from "../api/http";

let accessToken: string | null = null;
export const setAdminToken = (t: string | null) => {
  accessToken = t;
};
export const adminToken = () => accessToken;

async function send(path: string, init: { method?: string; body?: unknown }, token: string | null): Promise<Response> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (token) headers["authorization"] = `Bearer ${token}`;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  try {
    return await fetch(`/api${path}`, { method: init.method ?? "GET", headers, credentials: "same-origin", body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  } catch {
    throw new ApiError("NETWORK", "Can't reach the server. Check your connection and try again.", 0, null);
  }
}

/** Uses the refresh cookie (httpOnly) to get a new access token; null when the session has ended. */
export async function refreshAdminSession(): Promise<z.output<typeof staffSessionResponseSchema> | null> {
  const res = await send("/admin/v1/auth/refresh", { method: "POST" }, null);
  if (res.status === 401) return null;
  const session = await readApiResponse(res, staffSessionResponseSchema);
  setAdminToken(session.accessToken);
  return session;
}

/**
 * Asks for the passkey (set by the console's StepUpProvider). Any staff button whose change the server refuses with
 * "hardware_key_required" asks for the key once and is retried, so no button simply fails after the 5-minute
 * confirmation runs out (button sweep, 29 Nov). Calls made at the same moment share one prompt.
 */
let keyHandler: (() => Promise<boolean>) | null = null;
let keyPrompt: Promise<boolean> | null = null;
export const setKeyHandler = (fn: (() => Promise<boolean>) | null) => {
  keyHandler = fn;
};
async function needsKey(res: Response): Promise<boolean> {
  if (res.status !== 403) return false;
  const body = (await res.clone().json().catch(() => null)) as { error?: { details?: { reason?: string } } } | null;
  return body?.error?.details?.reason === "hardware_key_required";
}

/** Staff API call with the access token; a 401 triggers one refresh and one retry, a key refusal one key prompt and one retry. */
export async function adminRequest<S extends z.ZodType>(path: string, schema: S | null, init: { method?: string; body?: unknown } = {}): Promise<z.output<S>> {
  let res = await send(path, init, accessToken);
  if (res.status === 401 && (await refreshAdminSession())) res = await send(path, init, accessToken);
  // Never for the security endpoints themselves (the key prompt uses them).
  if (keyHandler && !path.startsWith("/admin/v1/security") && (await needsKey(res))) {
    keyPrompt ??= keyHandler().finally(() => {
      keyPrompt = null;
    });
    if (await keyPrompt) res = await send(path, init, accessToken);
  }
  return readApiResponse(res, schema);
}

/** A staff-only file (a receipt photo) as an object URL for an <img>; the caller revokes it. */
export async function adminBlobUrl(path: string): Promise<string> {
  let res = await send(path, {}, accessToken);
  if (res.status === 401 && (await refreshAdminSession())) res = await send(path, {}, accessToken);
  if (!res.ok) throw new ApiError("NOT_FOUND", "Could not load the image.", res.status, null);
  return URL.createObjectURL(await res.blob());
}
