import { describe, expect, it } from "vitest";
import { mailboxProblem } from "./service";

describe("mailboxProblem (staff inbox, owner 31 Dec)", () => {
  it("names a rejected sign-in as the app password or IMAP setting", () => {
    expect(mailboxProblem({ authenticationFailed: true, responseText: "Invalid credentials for someone@gmail.com" })).toMatch(/could not sign in.*app password.*IMAP/);
  });
  it("names a network failure by its code", () => {
    expect(mailboxProblem({ code: "ETIMEDOUT" })).toMatch(/did not answer \(ETIMEDOUT\)/);
  });
  it("never repeats the server's own text, which can carry an address", () => {
    const text = mailboxProblem(new Error("NO [AUTH] someone@gmail.com is locked"));
    expect(text).not.toMatch(/@/);
    expect(text).toMatch(/could not be read/);
    expect(mailboxProblem({ code: "weird code with someone@x.com" })).not.toMatch(/@/);
  });
});
