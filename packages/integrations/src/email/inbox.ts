import { ImapFlow } from "imapflow";

/**
 * Creator replies to Approach emails (owner, 6 Dec). Each conversation has its own reply address on MUSHIN's mailbox,
 * `name+r_<token>@domain` (Gmail delivers plus-addresses to the same inbox). The inbox is read for unread mail to such
 * an address; each reply is handed to `file` with its token and its own text (the quoted earlier email removed), and
 * marked read only once `file` has saved it (audit 7 Dec: a reply marked read first was lost if saving failed).
 */
/**
 * One email from the mailbox. `token` is set when it answers a MUSHIN email (an Approach conversation or a rate
 * question); other mail has none and goes only to the staff inbox (owner, 10 Dec). `from` is the sender's address.
 */
export type InboundReply = { token: string | null; messageId: string; body: string; from?: string; fromName?: string | null; subject?: string };
export interface ReplyInbox {
  /** Hands each new reply to `file`; a reply whose `file` throws stays unread and is offered again next time. Returns how many were filed. */
  fetchReplies(file: (r: InboundReply) => Promise<void>): Promise<number>;
}

const TOKEN = /^[a-z0-9]{20,40}$/;
/** Marks mail MUSHIN has looked at; other mail in the mailbox keeps its read/unread state. */
const LOOKED_AT = "MushinFiled";
/** How far back the mailbox is read for replies. */
const INBOX_DAYS = 14;

/** The reply address of one conversation on the mailbox `user` (e.g. mushin.app@gmail.com). */
export function replyAddress(user: string, token: string): string {
  if (!TOKEN.test(token)) throw new Error("bad reply token");
  const [local = "", domain = ""] = user.split("@");
  return `${local}+r_${token}@${domain}`;
}

/** The conversation token in any of the addresses a message was sent to, or null. */
export function tokenFrom(addresses: readonly string[], user: string): string | null {
  const [local = "", domain = ""] = user.toLowerCase().split("@");
  for (const a of addresses) {
    const m = new RegExp(`^${escape(local)}\\+r_([a-z0-9]{20,40})@${escape(domain)}$`).exec(a.trim().toLowerCase());
    if (m?.[1]) return m[1];
  }
  return null;
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The reply's own words: everything above the first quote marker ("On … wrote:", an "Original Message" line, a "From:"
 * header block) with trailing ">" lines removed. Plain text only; HTML is reduced to its text.
 */
export function replyText(raw: string, html = false): string {
  let t = raw.replace(/\r\n/g, "\n");
  if (html) {
    t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr)>/gi, "\n").replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  }
  const lines = t.split("\n");
  // Gmail wraps a long "On <date> <name> <address> wrote:" over up to three lines (live, 10 Dec), so the next two are read with it.
  const wrote = (i: number) => [1, 2, 3].some((n) => /^\s*On .{3,300} wrote:\s*$/i.test(lines.slice(i, i + n).join(" ").replace(/\s+/g, " ")));
  const cut = lines.findIndex((l, i) => wrote(i) || /^\s*-{2,}\s*Original Message\s*-{2,}/i.test(l) || /^\s*From:\s.+/i.test(l) || /^\s*>/.test(l));
  const kept = (cut === -1 ? lines : lines.slice(0, cut)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return kept.slice(0, 20000);
}

type Part = { part?: string; type?: string; childNodes?: Part[] };
function findPart(node: Part | undefined, type: string): string | null {
  if (!node) return null;
  if (node.type === type) return node.part ?? "1";
  for (const c of node.childNodes ?? []) {
    const p = findPart(c, type);
    if (p) return p;
  }
  return null;
}

/** Gmail (or any IMAP mailbox) read over TLS with the same app password used to send. */
export class ImapReplyInbox implements ReplyInbox {
  constructor(private readonly o: { host: string; port: number; user: string; pass: string }) {}

  async fetchReplies(file: (r: InboundReply) => Promise<void>): Promise<number> {
    const client = new ImapFlow({ host: this.o.host, port: this.o.port, secure: true, auth: { user: this.o.user, pass: this.o.pass }, logger: false, socketTimeout: 20_000 });
    let filed = 0;
    await client.connect();
    try {
      const lock = await client.getMailboxLock("INBOX");
      try {
        // Live, 10 Dec: Gmail's search matches whole words only, so asking it for mail "to mushinreplies+r_" found
        // nothing, and a reply someone had opened in Gmail was skipped as read. Now: the last 14 days of mail not yet
        // looked at, matched to a conversation here. "Looked at" is a hidden keyword (Gmail keeps it as a label), so
        // opening the mailbox in Gmail changes nothing; servers without keywords fall back to read/unread.
        const keywords = client.mailbox && client.mailbox.permanentFlags?.has("\\*");
        const done = keywords ? LOOKED_AT : "\\Seen";
        const since = new Date(Date.now() - INBOX_DAYS * 86_400_000);
        const uids = (await client.search(keywords ? { since, unKeyword: LOOKED_AT } : { since, seen: false }, { uid: true })) || [];
        for (const uid of uids.slice(-50)) {
          const msg = await client.fetchOne(String(uid), { envelope: true, bodyStructure: true, headers: ["delivered-to", "x-original-to"] }, { uid: true });
          if (!msg) continue;
          const headerText = msg.headers ? msg.headers.toString("utf8") : "";
          const headerAddrs = [...headerText.matchAll(/<?([^\s<>]+@[^\s<>]+)>?/g)].map((m) => m[1] ?? "");
          const to = [...(msg.envelope?.to ?? []), ...(msg.envelope?.cc ?? [])].map((a) => a.address ?? "");
          const token = tokenFrom([...to, ...headerAddrs], this.o.user);
          const messageId = msg.envelope?.messageId ?? `uid-${uid}`;
          const sender = msg.envelope?.from?.[0];
          // Every new email is filed now (owner, 10 Dec: staff inbox); mail MUSHIN sent itself is skipped.
          if (token || (sender?.address && sender.address.toLowerCase() !== this.o.user.toLowerCase())) {
            const plain = findPart(msg.bodyStructure as Part, "text/plain");
            const part = plain ?? findPart(msg.bodyStructure as Part, "text/html");
            let text = "";
            if (part) {
              const dl = await client.download(String(uid), part, { uid: true });
              const chunks: Buffer[] = [];
              if (dl.content) for await (const c of dl.content) chunks.push(Buffer.from(c as Buffer));
              text = Buffer.concat(chunks).toString("utf8");
            }
            try {
              await file({ token, messageId, body: replyText(text, !plain), from: sender?.address ?? "", fromName: sender?.name ?? null, subject: msg.envelope?.subject ?? "" });
              filed++;
            } catch {
              continue; // left unread: offered again on the next read
            }
          }
          await client.messageFlagsAdd(String(uid), token ? [done, "\\Seen"] : [done], { uid: true });
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
    return filed;
  }
}

/** Test inbox: hand it replies; each fetch returns them once. */
export class MockReplyInbox implements ReplyInbox {
  private queue: InboundReply[] = [];
  push(r: InboundReply) {
    this.queue.push(r);
  }
  async fetchReplies(file: (r: InboundReply) => Promise<void>) {
    const q = this.queue;
    this.queue = [];
    let filed = 0;
    for (const r of q) {
      try {
        await file(r);
        filed++;
      } catch {
        this.queue.push(r); // like IMAP: a reply that could not be saved stays unread
      }
    }
    return filed;
  }
}
