import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { AppError } from "@mushin/core";

/**
 * What a verified customer token says. There is deliberately no "email verified" field: Supabase puts that in
 * user-editable user_metadata (audit SEC-03); checks that need it ask the Auth server (auth-admin.ts).
 */
export type CustomerIdentity = {
  userId: string;
  email: string;
  fullName: string | null;
  /** "aal2" once this session passed two-step sign-in. Signed by the Auth server (the `aal` claim), not user-editable. */
  aal?: "aal1" | "aal2";
  /** When this session signed in (seconds): the earliest `amr` timestamp, which a token refresh keeps; else `iat`. */
  signedInAt?: number;
  /**
   * "creator" when the person signed up as a creator (user_metadata.intended_role, owner 31 Dec). User-editable, so it is
   * only ever used to WITHHOLD something (the automatic brand workspace), never to grant a role or access.
   */
  intendedRole?: "creator";
};
export type CustomerTokenVerifier = (token: string) => Promise<CustomerIdentity>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function remoteJwks(uri: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(uri));
}

export function createCustomerTokenVerifier(o: { issuer: string; audience: string; keys: JWTVerifyGetKey }): CustomerTokenVerifier {
  return async (token) => {
    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(token, o.keys, { issuer: o.issuer, audience: o.audience, algorithms: ["RS256", "ES256"] }));
    } catch (err) {
      throw new AppError("UNAUTHENTICATED", "Invalid or expired token", undefined, { cause: err });
    }
    const sub = payload["sub"];
    const email = payload["email"];
    if (typeof sub !== "string" || !UUID.test(sub) || typeof email !== "string" || !email.includes("@")) {
      throw new AppError("UNAUTHENTICATED", "Invalid or expired token");
    }
    const meta = payload["user_metadata"];
    const rawName = isRecord(meta) ? meta["full_name"] : undefined;
    const fullName = typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 120) : null;
    const amr = Array.isArray(payload["amr"]) ? payload["amr"].flatMap((m) => (isRecord(m) && typeof m["timestamp"] === "number" ? [m["timestamp"]] : [])) : [];
    const iat = typeof payload["iat"] === "number" ? payload["iat"] : undefined;
    const signedInAt = amr.length ? Math.min(...amr) : iat;
    const intendsCreator = isRecord(meta) && meta["intended_role"] === "creator";
    return { userId: sub.toLowerCase(), email: email.toLowerCase(), fullName, aal: payload["aal"] === "aal2" ? "aal2" : "aal1", ...(signedInAt !== undefined ? { signedInAt } : {}), ...(intendsCreator ? { intendedRole: "creator" as const } : {}) };
  };
}
