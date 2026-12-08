import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Logger } from "@mushin/core";
import { parseGmailPush } from "@mushin/integrations";
import { bearerToken } from "../../http/bearer";
import type { AppModule } from "../../http/types";

/** Google signs Pub/Sub push requests with an OIDC token (RS256) from these keys. */
const GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs";

export type GmailPushConfig = { audience: string; serviceAccount: string; mailbox: string | null };

/**
 * Gmail push for Approach replies (owner, 8 Dec). Google Cloud Pub/Sub POSTs here when the reply mailbox changes; the
 * request must carry Google's signed token for our audience and the configured push service account, or it is refused.
 * A valid push only triggers the existing mailbox read (approach_receive files each reply once), so a forged or repeated
 * push can at most cause one extra read. Registered only when GMAIL_PUSH_AUDIENCE and GMAIL_PUSH_SERVICE_ACCOUNT are set.
 */
export function createGmailPushModule(o: { config: GmailPushConfig; onPush: () => Promise<void>; logger: Logger; keys?: JWTVerifyGetKey }): AppModule {
  const keys = o.keys ?? createRemoteJWKSet(new URL(GOOGLE_JWKS));
  async function verified(token: string | null): Promise<boolean> {
    if (!token) return false;
    try {
      const { payload } = await jwtVerify(token, keys, { issuer: ["https://accounts.google.com", "accounts.google.com"], audience: o.config.audience, algorithms: ["RS256"] });
      return payload["email"] === o.config.serviceAccount && payload["email_verified"] === true;
    } catch {
      return false;
    }
  }
  return {
    name: "gmail-push",
    register(app) {
      app.post("/webhooks/gmail", { bodyLimit: 16_384 }, async (req, reply) => {
        if (!(await verified(bearerToken(req)))) return reply.status(401).send();
        const push = parseGmailPush(req.body);
        // Acknowledged either way (Pub/Sub retries anything else); only a push for our mailbox reads it.
        if (push && (!o.config.mailbox || push.emailAddress === o.config.mailbox.toLowerCase())) {
          await o.onPush().catch((err: unknown) => o.logger.warn({ err }, "gmail push: mailbox read failed"));
        }
        return reply.status(204).send();
      });
    },
  };
}
