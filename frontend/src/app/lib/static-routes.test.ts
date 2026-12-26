import { describe, expect, it } from "vitest";
import { DASH_VIEWS } from "../components/dashboard/Sidebar";
import { ALL_VIEWS } from "../components/staff/nav";
import { DASHBOARD_PAGES, STAFF_PAGES, staticRouteDirs } from "./static-routes";
import { CREATOR_VIEWS } from "../components/creator/views";

describe("clean addresses: every page has a file on the host (owner, 8 Dec)", () => {
  it("lists every dashboard and staff page", () => {
    expect(DASHBOARD_PAGES).toEqual(expect.arrayContaining([...DASH_VIEWS]));
    expect(STAFF_PAGES).toEqual(expect.arrayContaining(ALL_VIEWS.map((v) => v.id)));
    expect(staticRouteDirs()).toEqual(expect.arrayContaining(["login", "auth/confirm", "dashboard/billing", "_omega_/checks", "_omega_/reset", "unsubscribe"]));
    // Creator portal (Stage 2): every portal page, the claim-link page and the platform sign-in return have a file.
    expect(staticRouteDirs()).toEqual(expect.arrayContaining(["creator", "creator/claim", "creator/oauth/callback", ...CREATOR_VIEWS.map((v) => `creator/${v}`), "_omega_/claims", "_omega_/conduct"]));
  });
});
