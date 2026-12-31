import { randomUUID } from "node:crypto";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from "jose";

export type TestClaims = {
  sub?: string;
  email?: string | null;
  fullName?: string;
  /** Supabase's user_metadata.email_verified; true unless a test says otherwise. */
  emailVerified?: boolean;
  issuer?: string;
  audience?: string;
  expiresIn?: string;
  /** Authenticator assurance level (two-step sign-in); omitted unless a test sets it. */
  aal?: "aal1" | "aal2";
  /** user_metadata.intended_role (sign-up as a creator, 31 Dec). */
  intendedRole?: string;
};

export async function createTestIssuer() {
  const issuer = "https://test-project.supabase.co/auth/v1";
  const audience = "authenticated";
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const kid = "test-key";
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
  const keys: JWTVerifyGetKey = createLocalJWKSet({ keys: [jwk] });

  async function sign(claims: TestClaims = {}): Promise<string> {
    const body: Record<string, unknown> = { role: "authenticated" };
    if (claims.email !== null) body["email"] = claims.email ?? "ahmed@mushin.pk";
    if (claims.aal) body["aal"] = claims.aal;
    body["user_metadata"] = { ...(claims.fullName ? { full_name: claims.fullName } : {}), email_verified: claims.emailVerified ?? true, ...(claims.intendedRole ? { intended_role: claims.intendedRole } : {}) };
    return new SignJWT(body)
      .setProtectedHeader({ alg: "ES256", kid })
      .setSubject(claims.sub ?? randomUUID())
      .setIssuer(claims.issuer ?? issuer)
      .setAudience(claims.audience ?? audience)
      .setIssuedAt()
      .setExpirationTime(claims.expiresIn ?? "15m")
      .sign(privateKey);
  }

  return { issuer, audience, keys, sign };
}
