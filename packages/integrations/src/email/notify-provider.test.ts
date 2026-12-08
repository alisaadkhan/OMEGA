import { describe, expect, it, vi } from "vitest";
import { MockEmailProvider, notifyEmailProvider } from "./index";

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
