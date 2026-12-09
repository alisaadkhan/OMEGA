import type { StaffRole, StaffTokens } from "./tokens";

/** A signed-in staff access token (two-factor sign-in), for tests of console actions. */
export function staffToken(tokens: StaffTokens, staffId: string, role: StaffRole): Promise<string> {
  return tokens.signAccess({ staffId, role, factors: ["otp"] });
}
