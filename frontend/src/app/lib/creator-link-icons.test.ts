import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { bioLinksFrom } from "@mushin/contracts";
import { CreatorLinkIcons } from "../components/dashboard/CreatorLinkIcons";

describe("CreatorLinkIcons (owner, 24 Nov)", () => {
  const links = bioLinksFrom([
    "https://www.instagram.com/ali.food/", "https://youtube.com/@AliFoodPK", "https://www.tiktok.com/@ali_eats", "https://linktr.ee/alieats",
    "https://beacons.ai/ali", "https://wa.me/923001234567", "https://x.com/alieats", "https://facebook.com/alieats", "https://snapchat.com/add/ali",
    "https://linkedin.com/in/ali", "https://alieats.pk/shop", "http://instagram.com/ali.food",
  ]);
  const html = renderToStaticMarkup(createElement(CreatorLinkIcons, { links, all: true })); // the staff console view

  it("draws one icon button per kind, and no link address anywhere in the markup (owner, 30 Nov)", () => {
    expect(html.match(/<button [^>]*>/g) ?? []).toHaveLength(11);
    expect(html).not.toMatch(/<a /);
    for (const host of ["instagram.com", "youtube.com", "tiktok.com", "linktr.ee", "wa.me", "alieats.pk"]) expect(html).not.toContain(host);
    expect([...html.matchAll(/data-link-kind="([a-z]+)"/g)].map((m) => m[1])).toEqual(["instagram", "youtube", "tiktok", "linktree", "beacons", "whatsapp", "x", "facebook", "snapchat", "linkedin", "website"]);
  });

  it("names each icon by its platform only, on hover and for screen readers", () => {
    for (const name of ["Instagram", "YouTube", "TikTok", "Linktree", "WhatsApp", "X", "Website"]) expect(html).toContain(`aria-label="Open ${name}"`);
    expect(html).not.toContain("@ali.food");
  });

  it("shows customers only Instagram, TikTok and YouTube, never other links (owner, 6 Dec)", () => {
    const customer = renderToStaticMarkup(createElement(CreatorLinkIcons, { links }));
    expect([...customer.matchAll(/data-link-kind="([a-z]+)"/g)].map((m) => m[1])).toEqual(["instagram", "youtube", "tiktok"]);
  });

  it("renders nothing when there are no links", () => {
    expect(renderToStaticMarkup(createElement(CreatorLinkIcons, { links: [] }))).toBe("");
  });
});
