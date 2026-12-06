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

  it("keeps the creator's own words and drops the quoted earlier email", () => {
    const gmail = "Sounds great, my rate is 40k.\n\nThanks\nSana\n\nOn Mon, 7 Dec 2026 at 10:00, MUSHIN <mushin.app@gmail.com> wrote:\n> Brand wants to work with you\n> …";
    expect(replyText(gmail)).toBe("Sounds great, my rate is 40k.\n\nThanks\nSana");
    expect(replyText("Yes!\r\n-----Original Message-----\r\nFrom: MUSHIN")).toBe("Yes!");
    expect(replyText("<div>Hi <b>there</b></div><div>Call me</div><blockquote>old</blockquote>", true)).toContain("Hi there");
  });
});
