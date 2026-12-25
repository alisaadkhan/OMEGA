import Fastify from "fastify";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { createGmailPushModule } from "./index";

const logger = { warn: () => {}, info: () => {}, error: () => {}, debug: () => {} } as never;
const AUD = "https://mushin.site/api/webhooks/gmail";
const SA = "gmail-push@mushin-project.iam.gserviceaccount.com";

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "g", alg: "RS256" }] });
  let pushes = 0;
  const app = Fastify();
  createGmailPushModule({ config: { audience: AUD, serviceAccount: SA, mailbox: "replies@mushin.site" }, onPush: async () => void pushes++, logger, keys }).register(app, {} as never);
  const token = (o: { aud?: string; email?: string; key?: typeof privateKey; iss?: string } = {}) =>
    new SignJWT({ email: o.email ?? SA, email_verified: true }).setProtectedHeader({ alg: "RS256", kid: "g" }).setIssuer(o.iss ?? "https://accounts.google.com").setAudience(o.aud ?? AUD).setIssuedAt().setExpirationTime("5m").sign(o.key ?? privateKey);
  const body = (email: string) => ({ message: { data: Buffer.from(JSON.stringify({ emailAddress: email, historyId: "42" })).toString("base64"), messageId: "1" }, subscription: "projects/p/subscriptions/s" });
  const post = async (auth: string | null, payload: object = body("replies@mushin.site")) =>
    (await app.inject({ method: "POST", url: "/webhooks/gmail", headers: auth ? { authorization: `Bearer ${auth}` } : {}, payload })).statusCode;
  return { post, token, body, other, pushes: () => pushes };
}

describe("Gmail push webhook (owner, 8 Dec)", () => {
  it("reads the mailbox only for a Google-signed push for our audience, service account and mailbox", async () => {
    const s = await setup();
    expect(await s.post(null)).toBe(401);
    expect(await s.post("not-a-token")).toBe(401);
    expect(await s.post(await s.token({ aud: "https://evil.example/hook" }))).toBe(401);
    expect(await s.post(await s.token({ email: "someone@evil.example" }))).toBe(401);
    expect(await s.post(await s.token({ key: s.other.privateKey }))).toBe(401);
    expect(await s.post(await s.token({ iss: "https://evil.example" }))).toBe(401);
    expect(s.pushes()).toBe(0);
    expect(await s.post(await s.token())).toBe(204);
    expect(s.pushes()).toBe(1);
    // Another mailbox or a body that is not a Gmail push is acknowledged (no Pub/Sub retries) but reads nothing.
    expect(await s.post(await s.token(), s.body("someone@else.com"))).toBe(204);
    expect(await s.post(await s.token(), { hello: "world" })).toBe(204);
    expect(s.pushes()).toBe(1);
    // Two RSA key pairs and several signatures: well under a second alone, but it timed out at the 5 s default when the
    // whole unit project ran under load (audit 24 Dec). The checks themselves are unchanged.
  }, 30_000);
});
