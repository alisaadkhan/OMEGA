import { describe, expect, it, vi } from "vitest";
import { MockEmailProvider, notifyEmailProvider, ResendEmailProvider, SmtpEmailProvider } from "./index";

describe("notifyEmailProvider reply-to (owner, 8 Dec)", () => {
  it("adds the configured reply-to to emails that do not name one, and keeps an email's own", async () => {
    const sent: unknown[] = [];
    const spy = vi.spyOn(MockEmailProvider.prototype, "send").mockImplementation(async (email) => {
      sent.push(email);
      return { ok: true, messageId: "m" };
    });
    const p = notifyEmailProvider({ mode: "test", from: "MUSHIN <hello@mail.mushiniq.com>", replyTo: "saad@mushiniq.com" });
    const base = { sendId: "s", from: "MUSHIN <hello@mail.mushiniq.com>", to: "a@b.pk", subject: "Hi", text: "Hi", unsubscribeUrl: "https://x" };
    await p?.send(base);
    await p?.send({ ...base, replyTo: "reply+abc@mushiniq.com" });
    expect(sent).toEqual([expect.objectContaining({ replyTo: "saad@mushiniq.com" }), expect.objectContaining({ replyTo: "reply+abc@mushiniq.com" })]);
    expect(notifyEmailProvider({ mode: "off" })).toBeNull();
    spy.mockRestore();
  });
});

describe("Resend refusals", () => {
  it("keep Resend's own explanation, so the email log says what to fix", async () => {
    const fetch = (async () => new Response(JSON.stringify({ name: "validation_error", message: "The mail.example.com domain is not verified." }), { status: 403 })) as typeof globalThis.fetch;
    const r = await new ResendEmailProvider({ apiKey: "re_test", fetch }).send({ sendId: "s1", from: "A <a@mail.example.com>", to: "b@example.com", subject: "Hi", text: "Hi", unsubscribeUrl: "https://example.com/u" });
    expect(r).toEqual({ ok: false, reason: "validation_error: The mail.example.com domain is not verified.", retryable: false });
  });
});

describe("attachments (Approach, owner 9 Dec)", () => {
  const file = { fileName: "brief.pdf", contentType: "application/pdf", content: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) };
  const base = { sendId: "s2", from: "A <a@mail.example.com>", to: "b@example.com", subject: "Hi", text: "Hi", unsubscribeUrl: "https://example.com/u" };

  it("Resend gets each file as base64 with its name and type; an email without files sends none", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetch = (async (_url: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ id: "re_1" }), { status: 200 }))) as typeof globalThis.fetch;
    const p = new ResendEmailProvider({ apiKey: "re_test", fetch });
    await p.send({ ...base, attachments: [file] });
    await p.send(base);
    expect(bodies[0]?.["attachments"]).toEqual([{ filename: "brief.pdf", content: Buffer.from(file.content).toString("base64"), content_type: "application/pdf" }]);
    expect(bodies[1]).not.toHaveProperty("attachments");
  });

  it("Gmail (SMTP) gets the same files", async () => {
    const mails: Record<string, unknown>[] = [];
    const p = new SmtpEmailProvider({ host: "smtp.gmail.com", port: 465, user: "u", pass: "p", transport: { sendMail: async (m) => (mails.push(m), { messageId: "x" }) } });
    await p.send({ ...base, attachments: [file] });
    expect(mails[0]?.["attachments"]).toEqual([{ filename: "brief.pdf", content: Buffer.from(file.content), contentType: "application/pdf" }]);
  });
});
