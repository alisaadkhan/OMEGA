/* global process, console, Buffer, URL -- Node script */
// Local-only sign-in stub for customer E2E: one JWKS on :4999 and ES256 tokens (Supabase claim shape) for fixed test
// identities, written to ./identities.json. Real Supabase sign-in is not exercised by this stub.
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as jose from "jose";
const { publicKey, privateKey } = await jose.generateKeyPair("ES256", { extractable: true });
const jwk = { ...(await jose.exportJWK(publicKey)), kid: "e2e", alg: "ES256", use: "sig" };
const issuer = "http://localhost:4999/auth/v1";
const people = {
  owner: { sub: "11111111-1111-4111-8111-111111111111", email: "owner@e2e.test", name: "Olivia Owner" },
  admin: { sub: "22222222-2222-4222-8222-222222222222", email: "admin@e2e.test", name: "Adam Admin" },
  member: { sub: "33333333-3333-4333-8333-333333333333", email: "member@e2e.test", name: "Mona Member" },
  outsider: { sub: "44444444-4444-4444-8444-444444444444", email: "outsider@e2e.test", name: "Omar Outsider" },
  expired: { sub: "55555555-5555-4555-8555-555555555555", email: "expired@e2e.test", name: "Ed Expired" },
  // Joins the owner's workspace through a real invitation link (team journey).
  invitee: { sub: "66666666-6666-4666-8666-666666666666", email: "invitee@e2e.test", name: "Ivy Invitee" },
  // Signed up but never opened the confirmation link (owner directive 2026-11-15: the API serves such an account nothing).
  unverified: { sub: "99999999-9999-4999-8999-999999999999", email: "unverified@e2e.test", name: "Una Unverified" },
  // Creator portal (Stage 2): the synthetic creator fxchaicorner signs in with the address MUSHIN wrote to (instant claim),
  // and a second person opens the same forwarded link with another address (downgraded, logged).
  creator: { sub: "c1111111-1111-4111-8111-111111111111", email: "fxchaicorner@e2e-fixtures.mushiniq.com", name: "Fixture Chai Corner" },
  forwarded: { sub: "c2222222-2222-4222-8222-222222222222", email: "forwarded@e2e.test", name: "Fran Forwarded" },
  // Signed up as a creator (user_metadata.intended_role, 31 Dec), creator set-up not finished, now on a fresh device.
  intended: { sub: "c3333333-3333-4333-8333-333333333333", email: "intended@e2e.test", name: "Ina Intended", meta: { intended_role: "creator" } },
};
const exp = Math.floor(Date.now() / 1000) + 10 * 3600;
const out = {};
for (const [role, p] of Object.entries(people)) {
  const tokenExp = role === "expired" ? Math.floor(Date.now() / 1000) - 60 : exp;
  const token = await new jose.SignJWT({ email: p.email, role: "authenticated", user_metadata: { full_name: p.name, email_verified: true, ...p.meta } })
    .setProtectedHeader({ alg: "ES256", kid: "e2e" }).setIssuer(issuer).setAudience("authenticated").setSubject(p.sub).setIssuedAt().setExpirationTime(tokenExp).sign(privateKey);
  out[role] = { ...p, token, exp: tokenExp };
}
const dir = process.env.E2E_OUT ?? join(tmpdir(), "mushin-e2e");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "identities.json"), JSON.stringify(out));
// Supabase Auth admin lookup (audit SEC-03): the API reads a user's confirmed email here, with the service key.
export const E2E_SERVICE_KEY = "e2e-service-key-not-a-secret";
const confirmedAt = new Date().toISOString();

// Supabase Storage, in memory (Stage 2): creator proof screenshots go to a private bucket. Local only, never persisted;
// the same calls the API's storage client makes (bucket create/update, object put/get/delete).
const objects = new Map();
function storage(req, res, key) {
  const path = (req.url ?? "").split("?")[0];
  if (!path.startsWith("/storage/v1/")) return false;
  if (key && (req.headers.apikey !== key || req.headers.authorization !== `Bearer ${key}`)) { res.writeHead(401); res.end(); return true; }
  const send = (status, body = "{}", type = "application/json") => { res.writeHead(status, { "content-type": type }); res.end(body); };
  if (/^\/storage\/v1\/bucket(\/[\w-]+)?$/.test(path)) return send(200), true;
  const m = /^\/storage\/v1\/object\/([\w-]+)$|^\/storage\/v1\/object\/([\w-]+)\/(.+)$/.exec(path);
  if (!m) return send(404, '{"statusCode":"404"}'), true;
  if (req.method === "DELETE") { req.resume(); for (const k of objects.keys()) if (k.startsWith(`${m[1] ?? m[2]}/`)) objects.delete(k); return send(200), true; }
  const id = `${m[2]}/${m[3]}`;
  if (req.method === "GET") { const o = objects.get(id); return (o ? send(200, o.body, o.type) : send(404, '{"statusCode":"404"}')), true; }
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => { objects.set(id, { body: Buffer.concat(chunks), type: req.headers["content-type"] ?? "application/octet-stream" }); send(200, JSON.stringify({ Key: id })); });
  return true;
}
createServer((req, res) => {
  if (storage(req, res, E2E_SERVICE_KEY)) return;
  // The browser's Supabase client talks to this stub, never to a hosted project (mandate v3 §2.2). It answers the
  // calls the app makes the way Supabase Auth does: CORS, refresh refused (sessions here are minted by the harness, so
  // there is nothing to refresh), sign-out accepted, current user unknown.
  const path = (req.url ?? "").split("?")[0];
  if (path.startsWith("/auth/v1/") && !path.startsWith("/auth/v1/admin/")) {
    res.setHeader("access-control-allow-origin", req.headers.origin ?? "*");
    res.setHeader("access-control-allow-headers", req.headers["access-control-request-headers"] ?? "*");
    res.setHeader("access-control-allow-methods", "GET, POST, PUT, OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (path === "/auth/v1/token") return json(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" });
    if (path === "/auth/v1/logout") {
      res.writeHead(204);
      return res.end();
    }
    if (path === "/auth/v1/user") return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    return json(404, { code: 404, error_code: "not_found", msg: "Not handled by the E2E stub" });
  }
  const admin = /^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/.exec(req.url ?? "");
  if (admin) {
    if (req.headers.apikey !== E2E_SERVICE_KEY || req.headers.authorization !== `Bearer ${E2E_SERVICE_KEY}`) {
      res.writeHead(401);
      return res.end();
    }
    const p = Object.values(people).find((x) => x.sub === admin[1]);
    res.writeHead(p ? 200 : 404, { "content-type": "application/json" });
    return res.end(p ? JSON.stringify({ id: p.sub, email: p.email, email_confirmed_at: p === people.unverified ? null : confirmedAt }) : "{}");
  }
  // Escrow E2E (Stage 3): a new sign-in for one fixed identity, issued ?age= seconds ago (0 to 1 day; default now). The API
  // asks for a sign-in in the last 15 minutes before a payout method changes, so the journey checks an old and a fresh
  // one. Local stub only; nothing here exists in production.
  const fresh = /^\/e2e\/fresh\/([a-z]+)$/.exec(path);
  if (fresh && people[fresh[1]] && req.method === "POST") {
    const p = people[fresh[1]];
    const age = Math.min(86400, Math.max(0, Number(new URL(req.url ?? "/", "http://stub").searchParams.get("age")) || 0));
    void new jose.SignJWT({ email: p.email, role: "authenticated", user_metadata: { full_name: p.name, email_verified: true } })
      .setProtectedHeader({ alg: "ES256", kid: "e2e" }).setIssuer(issuer).setAudience("authenticated").setSubject(p.sub)
      .setIssuedAt(Math.floor(Date.now() / 1000) - age).setExpirationTime(exp).sign(privateKey)
      .then((token) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ token, exp })); });
    return;
  }
  if (req.url === "/jwks.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ keys: [jwk] }));
  } else {
    res.writeHead(404);
    res.end();
  }
}).listen(4999, "127.0.0.1", () => console.log("e2e auth stub ready"));
