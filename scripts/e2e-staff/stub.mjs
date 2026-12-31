/* global process, console, Buffer -- Node script */
// Sign-in stub for the staff/team E2E: JWKS on :4998 and ES256 tokens in Supabase's claim shape (with
// user_metadata.email_verified), written to <E2E_STAFF_OUT>/identities.json. Real Supabase sign-in is not exercised.
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as jose from "jose";
const { publicKey, privateKey } = await jose.generateKeyPair("ES256", { extractable: true });
const jwk = { ...(await jose.exportJWK(publicKey)), kid: "team", alg: "ES256", use: "sig" };
const issuer = "http://localhost:4998/auth/v1";
const people = {
  owner: { sub: "a1111111-1111-4111-8111-111111111111", email: "olivia@team.test", name: "Olivia Owner", verified: true },
  invitee: { sub: "a2222222-2222-4222-8222-222222222222", email: "sara@team.test", name: "Sara Invitee", verified: true },
  stranger: { sub: "a3333333-3333-4333-8333-333333333333", email: "mallory@team.test", name: "Mallory Stranger", verified: true },
  // Owner, 7 Dec: the free-trial form needs a signed-in account; this one sends the journey's trial request.
  trial: { sub: "a4444444-4444-4444-8444-444444444444", email: "owner@e2e-trial-brand.pk", name: "Trial Brand Owner", verified: true },
  // Creator portal (Stage 2): two creators send screenshot proofs for staff to approve and to reject. They sign up as
  // creators (user_metadata.intended_role, 31 Dec): one account is a brand OR a creator, so no brand workspace is made.
  creatorA: { sub: "a5555555-5555-4555-8555-555555555555", email: "creator.a@team.test", name: "Creator Approved", verified: true, meta: { intended_role: "creator" } },
  creatorB: { sub: "a6666666-6666-4666-8666-666666666666", email: "creator.b@team.test", name: "Creator Rejected", verified: true, meta: { intended_role: "creator" } },
};
const exp = Math.floor(Date.now() / 1000) + 10 * 3600;
const out = {};
for (const [role, p] of Object.entries(people)) {
  const token = await new jose.SignJWT({ email: p.email, role: "authenticated", user_metadata: { full_name: p.name, email_verified: p.verified, ...(p.meta ?? {}) } })
    .setProtectedHeader({ alg: "ES256", kid: "team" }).setIssuer(issuer).setAudience("authenticated").setSubject(p.sub).setIssuedAt().setExpirationTime(exp).sign(privateKey);
  out[role] = { ...p, token, exp };
}
const dir = process.env.E2E_STAFF_OUT ?? join(tmpdir(), "mushin-e2e-staff");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "identities.json"), JSON.stringify(out));
const confirmedAt = new Date(Date.now() - 86_400_000).toISOString();

// Supabase Storage, in memory (Stage 2): creator proof screenshots (staff review them) go to a private bucket. Local only, never persisted;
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
  if (storage(req, res, "e2e-service-key-not-a-secret")) return;
  // The API asks the Auth server whether a customer's email is confirmed before customer routes (the trial form needs a
  // signed-in account since 7 Dec). Local stub: every person here is confirmed.
  const admin = new RegExp("^/auth/v1/admin/users/([0-9a-f-]{36})$").exec(req.url ?? "");
  if (admin) {
    const p = Object.values(people).find((x) => x.sub === admin[1]);
    res.writeHead(p ? 200 : 404, { "content-type": "application/json" });
    return res.end(p ? JSON.stringify({ id: p.sub, email: p.email, email_confirmed_at: confirmedAt }) : "{}");
  }
  if (req.url === "/jwks.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ keys: [jwk] }));
  } else {
    res.writeHead(404);
    res.end();
  }
}).listen(4998, "127.0.0.1", () => console.log("staff e2e auth stub ready"));
