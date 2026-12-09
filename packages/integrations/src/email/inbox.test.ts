import { describe, expect, it } from "vitest";
import { replyAddress, replyText, tokenFrom } from "./inbox";

const token = "abc123def456ghi789jk";

describe("Approach replies (owner, 6 Dec)", () => {
  it("gives each conversation its own reply address on MUSHIN's mailbox and reads the token back", () => {
    const addr = replyAddress("mushin.app@gmail.com", token);
    expect(addr).toBe(`mushin.app+r_${token}@gmail.com`);
    expect(tokenFrom(["someone@else.pk", addr.toUpperCase()], "mushin.app@gmail.com")).toBe(token);
    expect(tokenFrom([`other+r_${token}@gmail.com`], "mushin.app@gmail.com")).toBeNull(); // another mailbox
    expect(tokenFrom(["mushin.app+r_short@gmail.com"], "mushin.app@gmail.com")).toBeNull();
    expect(() => replyAddress("mushin.app@gmail.com", "Bad Token!")).toThrow();
  });

  it("reads the code only from MUSHIN's own mailbox, wherever the address appears (owner, 9 Dec: replies never mixed)", () => {
    const user = "mushinreplies@gmail.com";
    const other = "zyx987wvu654tsr321qp";
    // In To, Cc, or the Delivered-To header; any letter case.
    expect(tokenFrom([`MushinReplies+r_${token}@Gmail.com`], user)).toBe(token);
    expect(tokenFrom(["brand@shop.pk", `mushinreplies+r_${token}@gmail.com`], user)).toBe(token);
    // The plain mailbox, other mailboxes, other domains and look-alikes carry no conversation.
    expect(tokenFrom([user], user)).toBeNull();
    expect(tokenFrom([`mushinreplies+r_${token}@gmail.com.evil.pk`], user)).toBeNull();
    expect(tokenFrom([`xmushinreplies+r_${token}@gmail.com`], user)).toBeNull();
    expect(tokenFrom([`mushinreplies+r_${token}@googlemail.com`], user)).toBeNull();
    expect(tokenFrom([`mushinreplies+x_${token}@gmail.com`], user)).toBeNull();
    expect(tokenFrom([`mushinreplies+r_${token}!@gmail.com`], user)).toBeNull();
    // Two conversations' addresses in one email: the first (the To line) decides, never a blend.
    expect(tokenFrom([`mushinreplies+r_${token}@gmail.com`, `mushinreplies+r_${other}@gmail.com`], user)).toBe(token);
    // Every address made for the mailbox reads back to its own code.
    for (const t of [token, other, "0".repeat(20), "z9".repeat(20)]) expect(tokenFrom([replyAddress(user, t)], user)).toBe(t);
  });

  it("keeps the creator's own words and drops the quoted earlier email", () => {
    const gmail = "Sounds great, my rate is 40k.\n\nThanks\nSana\n\nOn Mon, 7 Dec 2026 at 10:00, MUSHIN <mushin.app@gmail.com> wrote:\n> Brand wants to work with you\n> …";
    expect(replyText(gmail)).toBe("Sounds great, my rate is 40k.\n\nThanks\nSana");
    expect(replyText("Yes!\r\n-----Original Message-----\r\nFrom: MUSHIN")).toBe("Yes!");
    // Live, 10 Dec: Gmail put "wrote:" on its own line.
    expect(replyText("yo\n\nOn Thu, Dec 10, 2026 at 1:18 AM MUSHIN Outreach <\nmushinreplies+r_85f1b6d1d4e0678ec49edf3c9e60a8@gmail.com>\nwrote:\n\n> yo\n")).toBe("yo");
    expect(replyText("yo\n\nOn Thu, Dec 10, 2026 at 1:18 AM MUSHIN Outreach <a@b.com>\nwrote:")).toBe("yo");
    expect(replyText("On Monday I can post twice.\nThanks")).toBe("On Monday I can post twice.\nThanks");
    expect(replyText("<div>Hi <b>there</b></div><div>Call me</div><blockquote>old</blockquote>", true)).toContain("Hi there");
  });
});
