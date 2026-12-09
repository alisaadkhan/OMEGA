import { describe, expect, it, vi } from "vitest";
import { MockEmailProvider, notifyEmailProvider, ResendEmailProvider } from "./index";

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
