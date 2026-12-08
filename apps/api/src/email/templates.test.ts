import { describe, expect, it } from "vitest";
import { EMAIL_TEMPLATES, notificationTemplate, staffAlertTemplate } from "./registry";

describe("email templates (one file per email, owner 8 Dec)", () => {
  it("has a unique id per template, and each renders its sample with a subject, text and the shared design", () => {
    const ids = EMAIL_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of EMAIL_TEMPLATES) {
      const m = t.render(t.sample, "https://mushin.site");
      expect(m.subject.trim(), t.id).not.toBe("");
      expect(m.html, t.id).toContain("<!DOCTYPE html>");
      if (t.sentBy === "mushin") expect(m.text.trim(), t.id).not.toBe("");
      else expect(t.supabase, t.id).toBeDefined();
    }
  });

  it("never puts a creator's or brand's email address into a creator message (relay only)", () => {
    const t = EMAIL_TEMPLATES.find((x) => x.id === "creator_approach");
    const m = t?.render(t.sample, "https://mushin.site");
    expect(m?.html).not.toMatch(/ayesha@|@lahorebakes/);
    expect(m?.text).toContain("MUSHIN passes your reply on");
  });

  it("maps known notification and staff alert kinds to their own file, and unknown kinds to the generic one", () => {
    expect(notificationTemplate("payment_failed").id).toBe("payment_failed");
    expect(notificationTemplate("something_new").id).toBe("default");
    expect(staffAlertTemplate("ticket").id).toBe("staff_ticket");
    expect(staffAlertTemplate(null).id).toBe("staff_default");
  });
});
