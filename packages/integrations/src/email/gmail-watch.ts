/**
 * Gmail push for Approach replies (owner, 8 Dec). Gmail's users.watch() sends a Google Cloud Pub/Sub message to our
 * webhook whenever the reply mailbox changes; a watch lasts 7 days, so the daily job renews it. This needs an OAuth
 * client and a refresh token for the mailbox (Gmail API scope gmail.readonly), which the owner creates once.
 * Nothing here reads mail: the webhook only triggers the existing IMAP read.
 */
export type GmailWatchConfig = { clientId: string; clientSecret: string; refreshToken: string; topic: string };
export type GmailWatchResult = { ok: true; historyId: string; expiresAt: Date } | { ok: false; reason: string };

export async function renewGmailWatch(c: GmailWatchConfig, fetchImpl: typeof fetch = fetch): Promise<GmailWatchResult> {
  try {
    const tokenRes = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!tokenRes.ok) return { ok: false, reason: `Google sign-in refused (${tokenRes.status}); the refresh token may be revoked` };
    const token = ((await tokenRes.json()) as { access_token?: string }).access_token;
    if (!token) return { ok: false, reason: "Google sign-in returned no access token" };
    const watchRes = await fetchImpl("https://gmail.googleapis.com/gmail/v1/users/me/watch", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ topicName: c.topic, labelIds: ["INBOX"], labelFilterBehavior: "INCLUDE" }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!watchRes.ok) return { ok: false, reason: `Gmail watch refused (${watchRes.status}); check the Pub/Sub topic and its publisher permission` };
    const w = (await watchRes.json()) as { historyId?: string; expiration?: string };
    return { ok: true, historyId: String(w.historyId ?? ""), expiresAt: new Date(Number(w.expiration ?? 0)) };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : "Gmail watch failed" };
  }
}

/** The Pub/Sub push body: `message.data` is base64 JSON `{ emailAddress, historyId }`. Null when it is not one. */
export function parseGmailPush(body: unknown): { emailAddress: string; historyId: string } | null {
  const data = (body as { message?: { data?: unknown } } | null)?.message?.data;
  if (typeof data !== "string" || data.length > 4096) return null;
  try {
    const v = JSON.parse(Buffer.from(data, "base64").toString("utf8")) as { emailAddress?: unknown; historyId?: unknown };
    return typeof v.emailAddress === "string" ? { emailAddress: v.emailAddress.toLowerCase(), historyId: String(v.historyId ?? "") } : null;
  } catch {
    return null;
  }
}
