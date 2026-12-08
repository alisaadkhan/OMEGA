/**
 * Clean addresses (owner, 8 Dec): www.mushiniq.com/login instead of /#/login. The staff console lives under /_omega_
 * (/_omega_/checks). Old links with "#/" (emails already sent, bookmarks) are rewritten to the clean form on load.
 */
export const STAFF_BASE = "/_omega_";
export const ROUTE_EVENT = "mushin:route";

const isStaff = (pathname: string) => pathname === STAFF_BASE || pathname.startsWith(`${STAFF_BASE}/`);
const baseOf = (pathname: string) => (isStaff(pathname) ? STAFF_BASE : "");

/** The route inside this part of the site, without slashes or query: "login", "dashboard/billing", "checks". */
export function routePath(): string {
  if (typeof window === "undefined") return "";
  const p = window.location.pathname;
  return p.slice(baseOf(p).length).replace(/^\/+|\/+$/g, "");
}

/** The query of the current address ("?id=…" → URLSearchParams). */
export const routeQuery = () => new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);

/**
 * Opens a route in this part of the site (customer site or staff console) without reloading. Accepts "login",
 * "/login", "#/login" and "dashboard/billing?x=1"; "" is the home page. Tells the routers (ROUTE_EVENT).
 */
export function navigate(route: string, o: { replace?: boolean } = {}) {
  const r = route.replace(/^#?\/*/, "");
  const url = `${baseOf(window.location.pathname)}/${r}`;
  if (`${window.location.pathname}${window.location.search}` !== url) window.history[o.replace ? "replaceState" : "pushState"](null, "", url);
  window.dispatchEvent(new Event(ROUTE_EVENT));
}

/** Calls `fn` whenever the route changes (navigate, Back/Forward). */
export function onRouteChange(fn: () => void): () => void {
  window.addEventListener(ROUTE_EVENT, fn);
  window.addEventListener("popstate", fn);
  return () => {
    window.removeEventListener(ROUTE_EVENT, fn);
    window.removeEventListener("popstate", fn);
  };
}

/** A stored "#/dashboard/billing" style link (notifications) as a clean path: "/dashboard/billing". */
export const cleanLink = (link: string) => `/${link.replace(/^#?\/*/, "")}`;

/**
 * Old "#/…" addresses become clean ones, once, before the app starts: /#/login → /login, /_omega_#checks → /_omega_/checks,
 * /?code=x#/reset-password → /reset-password?code=x. Supabase's own fragments (#access_token=…, #error=…) are left alone.
 */
export function upgradeLegacyAddress() {
  const { pathname, search, hash } = window.location;
  const staff = isStaff(pathname);
  // A staff reset link keeps its token after the "#" (/_omega_/reset#token=…); an old one (#reset?token=…) moves there.
  if (staff && hash.startsWith("#token=")) return;
  const old = /^#\/?reset\?token=([A-Za-z0-9_-]{20,100})$/.exec(hash);
  if (staff && old) return void window.history.replaceState(null, "", `${STAFF_BASE}/reset#token=${old[1]}`);
  const m = staff ? /^#\/?([a-z][^#]*)$/i.exec(hash) : /^#\/([^#]*)$/.exec(hash);
  if (!m) return;
  const [path = "", query = ""] = (m[1] ?? "").split("?");
  if (/^(access_token|error|error_code|error_description|type)=/.test(path)) return;
  const q = new URLSearchParams(search);
  new URLSearchParams(query).forEach((v, k) => q.set(k, v));
  const qs = q.toString();
  window.history.replaceState(null, "", `${baseOf(pathname)}/${path.replace(/^\/+/, "")}${qs ? `?${qs}` : ""}`);
}

/**
 * Clicks on the app's own links ("/terms", "/dashboard") open without a page reload. New-tab clicks, other sites,
 * downloads and /api links keep the browser's normal behaviour.
 */
export function interceptLinks() {
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a");
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    const href = a.getAttribute("href") ?? "";
    if (!href.startsWith("/") || href.startsWith("//") || href.startsWith("/api/")) return;
    e.preventDefault();
    const url = new URL(href, window.location.origin);
    if (isStaff(url.pathname) !== isStaff(window.location.pathname)) return void window.location.assign(url.href);
    window.history.pushState(null, "", `${url.pathname}${url.search}`);
    window.dispatchEvent(new Event(ROUTE_EVENT));
    window.scrollTo(0, 0);
  });
}
