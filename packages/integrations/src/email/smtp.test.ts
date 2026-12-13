import { describe, expect, it } from "vitest";
import { notifyEmailProvider, SmtpEmailProvider } from "./index";

const email = { sendId: "staff-notification:abc:def", from: "MUSHIN <mushin.app@gmail.com>", to: "owner@brand.pk", subject: "[MUSHIN staff] New ticket", text: "Hello", unsubscribeUrl: "https://app/_omega_#settings" };

describe("SMTP notification emails (owner, 1 Dec: Gmail with an app password)", () => {
  it("hands the message to the mailbox with the unsubscribe headers and a stable message id", async () => {
    const sent: Record<string, unknown>[] = [];
    const p = new SmtpEmailProvider({ host: "smtp.gmail.com", port: 465, user: "u", pass: "p", transport: { sendMail: async (m) => (sent.push(m), { messageId: "<x@gmail>" }) } });
    expect(await p.send(email)).toEqual({ ok: true, messageId: "<x@gmail>" });
    expect(sent[0]).toMatchObject({ from: email.from, to: email.to, subject: email.subject, text: "Hello", messageId: "<staff-notification-abc-def@mushin.notify>" });
    expect((sent[0]?.["headers"] as Record<string, string>)["List-Unsubscribe"]).toBe("<https://app/_omega_#settings>");
  });

  it("a refusal (5xx: wrong password, bad address) is final; a timeout may be retried", async () => {
    const refuse = new SmtpEmailProvider({ host: "h", port: 465, user: "u", pass: "p", transport: { sendMail: async () => { throw Object.assign(new Error("535 Username and Password not accepted"), { responseCode: 535 }); } } });
    expect(await refuse.send(email)).toMatchObject({ ok: false, retryable: false });
    const timeout = new SmtpEmailProvider({ host: "h", port: 465, user: "u", pass: "p", transport: { sendMail: async () => { throw Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" }); } } });
    expect(await timeout.send(email)).toMatchObject({ ok: false, retryable: true });
  });

  it("picks the provider from the configuration", () => {
    expect(notifyEmailProvider({ mode: "off" })).toBeNull();
    expect(notifyEmailProvider({ mode: "test", from: "x" })?.mode).toBe("test");
    expect(notifyEmailProvider({ mode: "smtp", from: "x", host: "smtp.gmail.com", port: 465, user: "u", pass: "p" })?.mode).toBe("smtp");
  });
});
