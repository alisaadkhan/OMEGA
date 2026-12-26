import { describe, expect, it } from "vitest";
import {
  canSeePrivateData, canTransition, CLAIM_STATES, DRAFT_FIELDS, editableField, hashClaimToken, LOCKED_FIELDS, maskEmail, newClaimToken, sha256Hex, tier1Decision,
} from "./claim-state";
import { checkLink, CONTACT_HOSTS, findContactLeaks, maskContactLeaks, maskLeaks } from "./contact-leakage";

describe("claim state machine (spec B.2)", () => {
  it("a verified owner never drops back to unverified, and a rejected claim reopens only through review", () => {
    expect(canTransition("verified_anchor", "unverified")).toBe(false);
    expect(canTransition("verified_anchor", "pending_review")).toBe(false);
    expect(canTransition("rejected", "verified_anchor")).toBe(false);
    expect(canTransition("rejected", "pending_review")).toBe(true);
  });
  it("only an extra account (linked_pending) can be verified via its anchor's links", () => {
    for (const from of CLAIM_STATES) expect(canTransition(from, "auto_verified_via_anchor")).toBe(from === "linked_pending");
  });
  it("nothing returns to linked_pending, and no state moves to itself", () => {
    for (const from of CLAIM_STATES) {
      expect(canTransition(from, "linked_pending")).toBe(false);
      expect(canTransition(from, from)).toBe(false);
    }
  });
  it("private data only for verified owners: never while unverified, pending or disputed", () => {
    expect(CLAIM_STATES.filter(canSeePrivateData)).toEqual(["verified_anchor", "auto_verified_via_anchor"]);
  });
});

describe("claim tokens and the forwarded-email trap (spec B.1.4, C.2)", () => {
  it("tokens are 32 random bytes; only the SHA-256 is kept and it matches the link token", () => {
    const a = newClaimToken();
    const b = newClaimToken();
    expect(a.token).not.toBe(b.token);
    expect(Buffer.from(a.token, "base64url")).toHaveLength(32);
    expect(a.hash).toHaveLength(32);
    expect(hashClaimToken(a.token).equals(a.hash)).toBe(true);
  });
  it("instant Tier 1 only for the exact, provider-verified address the outreach went to", () => {
    const sent = sha256Hex("Brand@Gmail.com ");
    expect(tier1Decision({ loginEmail: "brand@gmail.com", loginEmailVerified: true, outreachEmailHash: sent })).toEqual({ kind: "instant_tier1" });
    expect(tier1Decision({ loginEmail: "brand@gmail.com", loginEmailVerified: false, outreachEmailHash: sent })).toMatchObject({ kind: "downgrade", reason: "email_unverified" });
    expect(tier1Decision({ loginEmail: "agency.staff@gmail.com", loginEmailVerified: true, outreachEmailHash: sent }))
      .toEqual({ kind: "downgrade", notifyOriginalAddress: true, reason: "email_mismatch" });
    expect(tier1Decision({ loginEmail: "brand@gmail.com", loginEmailVerified: true, outreachEmailHash: "zz" })).toMatchObject({ kind: "downgrade" });
  });
  it("masks business emails before verification", () => {
    expect(maskEmail("brand@gmail.com")).toBe("b***@g***.com");
    expect(maskEmail("ali.khan@mail.example.pk")).toBe("a***@m***.pk");
    expect(maskEmail("not-an-email")).toBe("***");
  });
});

describe("locked fields", () => {
  it("no locked field can be staged as a draft", () => {
    for (const f of LOCKED_FIELDS) expect(editableField(f)).toBe(false);
    for (const f of DRAFT_FIELDS) expect(editableField(f)).toBe(true);
    expect(LOCKED_FIELDS.some((f) => (DRAFT_FIELDS as readonly string[]).includes(f))).toBe(false);
  });
});

describe("contact-leakage scanner", () => {
  it.each([
    ["phone", "Call 0300-1234567 for collabs"],
    ["phone", "WhatsApp +92 300 123 4567"],
    ["phone", "0092 321 7654321"],
    ["phone", "zero three zero zero one two three four five six seven"],
    ["phone", "0 3 0 0 1 2 3 4 5 6 7"],
    ["email", "mail me at chef.ali@gmail.com"],
    ["email", "chef.ali [at] gmail [dot] com"],
    ["email", "chef.ali (at) gmail (dot) com"],
    ["messaging_link", "join https://chat.whatsapp.com/AbCdEf"],
    ["messaging_link", "wa.me/923001234567"],
    ["messaging_link", "t.me/chefali"],
    ["handle", "DM me on @chef.ali.official"],
    ["payment_link", "pay at paypal.me/chefali"],
  ])("finds %s in %j", (kind, text) => {
    expect(findContactLeaks(text).map((l) => l.kind)).toContain(kind);
  });

  it.each([
    "Shoot at 03:00 PM on 25-12-2026",
    "Rate: Rs 100,000 per reel, 50,000 per story",
    "I have 1,250,000 followers and 3.5% engagement",
    "Delivered 12 videos in 2026, 4.8 out of 5",
    "Price 15000 PKR",
    "Order #20261225",
    // Spec edge case 15, word for word.
    "Post at 03:00 PM",
    "100,000 views",
    "2026-12-14",
  ])("leaves %j alone", (text) => {
    expect(findContactLeaks(text)).toEqual([]);
  });

  it("masks every leak and keeps the rest of the message", () => {
    expect(maskContactLeaks("Hi! Call 0300-1234567 or mail chef@gmail.com. Rate Rs 50,000."))
      .toBe("Hi! Call [phone hidden] or mail [email hidden]. Rate Rs 50,000.");
  });
});

describe("portfolio links are parsed, not pattern-matched (second security review, 26 Dec)", () => {
  it.each([
    ["https://wa%2Eme/923001234567", "messaging_link"],
    ["https://WA.ME/923001234567", "messaging_link"],
    ["https://chat.whatsapp.com/AbCdEf", "messaging_link"],
    ["https://m.me/some.page", "messaging_link"],
    ["https://www.paypal.com/paypalme/someone", "payment_link"],
    ["https://example.com/go?to=wa.me%2F923001234567", "messaging_link"],
    ["https://example.com/contact/0300-1234567", "phone"],
    ["https://example.com/u/%2B923001234567", "phone"],
    ["https://example.com/write?to=sana%40gmail.com", "email"],
    // Third security review: double encoding, the whole host list inside the query, a phone in the host name.
    ["https://example.com/x?to=wa%252Eme%252F923001234567", "messaging_link"],
    ["https://www.instagram.com/p/abc/?next=m.me/some.page", "messaging_link"],
    ["https://example.com/#signal.me/abc", "messaging_link"],
    ["https://example.com/r?u=https%3A%2F%2Fwww.paypal.com%2Fpaypalme%2Fx", "payment_link"],
    ["https://03001234567.example.com/", "phone"],
  ])("%s is removed (%s)", (url, kind) => {
    const r = checkLink(url);
    expect(r.href).toBeNull();
    expect(r.kinds).toContain(kind);
  });
  it("keeps ordinary links in canonical form, long numeric post ids included", () => {
    expect(checkLink("https://www.Instagram.com/p/Cx9/")).toEqual({ href: "https://www.instagram.com/p/Cx9/", host: "www.instagram.com", kinds: [] });
    expect(checkLink("https://www.tiktok.com/@sana/video/7301234567890123456").kinds).toEqual([]);
    expect(checkLink("https://www.facebook.com/photo/?fbid=123456789012").kinds).toEqual([]);
    expect(checkLink("https://youtu.be/dQw4w9WgXcQ").href).toBe("https://youtu.be/dQw4w9WgXcQ");
  });
  it("refuses what is not a plain https link", () => {
    for (const bad of ["http://example.com", "javascript:alert(1)", "https://wa.me@example.com/x", "not a url"]) expect(checkLink(bad).href).toBeNull();
    // A malformed escape, or an address encoded over and over, is refused instead of being checked as written.
    for (const bad of ["https://example.com/wa%2Eme/923001234567%ZZ", "https://example.com/x?to=wa%25252525252Eme"]) expect(checkLink(bad)).toMatchObject({ href: null, kinds: [] });
  });
});

describe("one contact-host list for text and links (security review of 003e1ed)", () => {
  it("every contact and payment host is masked in text, plain, percent-encoded and double-encoded, with its kind", () => {
    for (const g of CONTACT_HOSTS) {
      for (const h of g.hosts) {
        for (const written of [h, h.replaceAll(".", "%2E"), h.replaceAll(".", "%252E"), `https://www.${h}/pay/x1`, h.toUpperCase()]) {
          const r = maskLeaks(`Reach me on ${written} today`);
          expect({ written, kinds: r.kinds, text: r.text }).toEqual({ written, kinds: [g.kind], text: `Reach me on [${g.kind.replace("_", " ")} hidden] today` });
          expect(checkLink(`https://example.com/go?to=${encodeURIComponent(written)}`).kinds).toContain(g.kind);
        }
      }
    }
  });

  it("other words and ordinary links stay as written", () => {
    for (const t of ["Shot in Lahore, otherwise.com is a client", "Reels on instagram.com/p/abc", "Let's meet at the mall", "Budget 50% upfront", "Rate: 5% off"]) {
      expect(maskLeaks(t)).toEqual({ text: t, kinds: [] });
    }
  });
});

describe("overlapping contacts and partial encodings (security review of bdf2c14)", () => {
  it("a contact glued to a host word is hidden whole, with both kinds logged", () => {
    const phone = maskLeaks("Call 0300 123456 7/wa.me now");
    expect(phone.text).toBe("Call [phone hidden] now");
    expect(phone.kinds.sort()).toEqual(["messaging_link", "phone"]);
    const mail = maskLeaks("Mail sana [at] gmail [dot] com/wa.me now");
    expect(mail.text).not.toMatch(/sana|gmail/);
    expect(mail.kinds.sort()).toEqual(["email", "messaging_link"]);
    // A kind the caller leaves out can neither hide nor shorten one it asks for.
    expect(maskLeaks("Call 0300 123456 7/wa.me now", ["messaging_link"]).text).toBe("Call 0300 123456 [messaging link hidden] now");
  });

  it("a stray % or any number of encoding rounds cannot hide a host; an endlessly encoded word is hidden", () => {
    const encode = (x: string, rounds: number) => Array.from({ length: rounds }).reduce<string>((w) => w.replaceAll("%", "%25"), x.replaceAll(".", "%2E"));
    for (const written of ["wa%2Eme%", "100%-wa%2Eme", encode("wa.me", 4), encode("wa.me", 6), "wa%EF%BC%8Eme"]) {
      // (A long "%2525…" run also reads as a phone number; the word is hidden once either way.)
      const r = maskLeaks(`Ping ${written} ok`);
      expect({ written, text: r.text, link: r.kinds.includes("messaging_link") }).toEqual({ written, text: "Ping [messaging link hidden] ok", link: true });
    }
    const endless = maskLeaks(`Ping ${encode("x.y", 11)} ok`);
    expect([endless.text, endless.kinds.includes("messaging_link")]).toEqual(["Ping [messaging link hidden] ok", true]);
    expect(maskLeaks("Discount 100% for 50%25 of buyers").kinds).toEqual([]);
  });

  it("encoded UTF-8 next to a stray %, and encoded emails, phones and handles are hidden too (review of 1393c28)", () => {
    for (const [written, kind] of [
      ["wa%EF%BC%8Eme%", "messaging_link"], ["t%EF%BC%8Eme/x?%", "messaging_link"], ["w%D0%B0.me%", "messaging_link"],
      ["sana%40gmail.com", "email"], ["sana%2540gmail.com", "email"], ["0300%2D1234567", "phone"], ["%40sana.contact", "handle"],
    ] as const) {
      const r = maskLeaks(`Ping ${written} ok`);
      expect({ written, text: r.text, kinds: r.kinds }).toEqual({ written, text: `Ping [${kind.replace("_", " ")} hidden] ok`, kinds: [kind] });
    }
  });

  it("decoding reads the whole text: every kind, every phone candidate, and contacts split over words (review of 75cd631)", () => {
    // A word holding an encoded phone and an encoded email: a caller asking only for emails still gets the email hidden.
    const mixed = "Ping 0300%2D1234567%2Fsana%40gmail.com ok";
    expect(maskLeaks(mixed, ["email"]).text).not.toMatch(/sana|gmail/);
    expect(maskLeaks(mixed).kinds.sort()).toEqual(["email", "phone"]);
    // The first number-like run is no phone; the second one is.
    expect(maskLeaks("Order 12345%2D67890 call 0300%2D1234567 ok").text).toBe("Order 12345%2D67890 call [phone hidden] ok");
    // A phone split over three words, one of them encoded.
    expect(maskLeaks("Call 0300 %3123 4567 today")).toEqual({ text: "Call [phone hidden] today", kinds: ["phone"] });
  });

  it("emoji before a contact, written or percent-encoded, never shift the mask (review of fd0e048)", () => {
    const emoji = "😀🎉👍🏽🇵🇰💬🔥";
    for (const before of [emoji, encodeURIComponent(emoji), `${emoji} ${encodeURIComponent(emoji)} ${emoji}`]) {
      for (const [contact, label] of [["0300 1234567", "phone"], ["sana@gmail.com", "email"], ["wa.me/x1", "messaging link"], ["sana%40gmail.com", "email"]]) {
        expect(maskLeaks(`${before} call ${contact} thanks ${emoji}`).text).toBe(`${before} call [${label} hidden] thanks ${emoji}`);
      }
    }
  });
});

