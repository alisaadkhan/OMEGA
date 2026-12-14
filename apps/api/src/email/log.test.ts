import { describe, expect, it } from "vitest";
import { emailLogError, emailLogParty, emailLogTemplate, redirectedTo } from "./log";

const mail = (sendId: string, to: string, template?: string) => ({ sendId, to, from: "MUSHIN <hello@mail.mushiniq.com>", subject: "s", text: "t", unsubscribeUrl: "u", ...(template ? { template } : {}) });

describe("email send log (0132)", () => {
  it("names the template from the email or its sendId", () => {
    expect(emailLogTemplate(mail("notification:abc", "a@b.pk", "notification.credits_low"))).toBe("notification.credits_low");
    expect(emailLogTemplate(mail("staff-password-reset:123", "a@b.pk"))).toBe("staff-password-reset");
  });
  it("keeps customer addresses, but masks creators and outsiders and hashes their send id (security review, 8 Dec)", () => {
    expect(emailLogParty(mail("notification:1", "owner@brand.pk"))).toEqual({ recipient: "owner@brand.pk", sendId: "notification:1" });
    for (const id of ["approach:9", "staff-approach:c:1", "removal-done:7", "trial-received:visitor@x.pk:2026-12-08T10", "rate-question:c1", "rate-catalogue:c1:tok", "inbox-reply:m1"]) {
      const p = emailLogParty(mail(id, "creator.name@gmail.com"));
      expect(p.recipient).toBe("c***@g***.com");
      expect(p.sendId).not.toContain("@");
      expect(p.sendId).not.toContain("creator");
    }
    expect(emailLogParty(mail("uuid-1", "creator@x.pk", "outreach")).recipient).toBe("c***@x***.pk");
    expect(emailLogParty(mail("uuid-2", "creator@x.pk", "creator_rate_catalogue_update")).recipient).toBe("c***@x***.pk");
  });
  it("never keeps an email address from a provider's error, and gives masked sends a random id", () => {
    expect(emailLogError("550 mailbox creator.name@gmail.com does not exist")).toBe("550 mailbox c***@g***.com does not exist");
    const a = emailLogParty(mail("removal-done:7", "x@y.pk")).sendId;
    expect(a).not.toBe(emailLogParty(mail("removal-done:7", "x@y.pk")).sendId);
  });
});

describe("redirectedTo (testing: creator emails go to the owner, 9 Dec)", () => {
  it("sends every email to the test address, marks the subject, and changes nothing when no address is set", async () => {
    const sent: { to: string; subject: string }[] = [];
    const base = { mode: "resend" as const, send: async (e: { to: string; subject: string }) => (sent.push({ to: e.to, subject: e.subject }), { ok: true as const, messageId: "m" }) };
    const email = { sendId: "s", from: "A <a@mail.example.com>", to: "creator@example.com", subject: "Collab?", text: "Hi", unsubscribeUrl: "https://x/u" };
    await redirectedTo(base, "owner@example.com")?.send(email);
    expect(sent).toEqual([{ to: "owner@example.com", subject: "[TEST, for a creator] Collab?" }]);
    expect(redirectedTo(base, null)).toBe(base);
    expect(redirectedTo(null, "owner@example.com")).toBeNull();
  });
});
