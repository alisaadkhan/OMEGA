import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, ChevronDown, LogOut, Menu, Settings as SettingsIcon, X } from "lucide-react";
import { Avatar } from "../../ui/kit";
import { RoleLinks } from "../dashboard/BrandHome";
import type { CreatorView } from "./views";

/**
 * Creator portal frame (owner's mockups, 30 Dec): white top bar with four sections, a bell, the account menu, and the
 * footer. No Brand / Creator switch: an account is one or the other (owner, 30 Dec). Settings lives in the account menu.
 */
export type NavGroup = "home" | "kit" | "deals" | "payouts" | "settings";
const NAV: { id: Exclude<NavGroup, "settings">; label: string; to: CreatorView }[] = [
  { id: "home", label: "Home", to: "home" },
  { id: "kit", label: "Media Kit", to: "profile" },
  { id: "deals", label: "Deals & Messages", to: "orders" },
  { id: "payouts", label: "Payouts", to: "payouts" },
];
export function groupOf(view: CreatorView | null): NavGroup {
  if (view === "profile" || view === "rates" || view === "demographics" || view === "portfolio" || view === "accounts") return "kit";
  if (view === "messages" || view === "orders") return "deals";
  if (view === "payouts" || view === "payments") return "payouts";
  if (view === "settings") return "settings";
  return "home";
}

const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]";

function AccountMenu({ name, avatarUrl, onGo, onSignOut }: { name: string; avatarUrl: string | null; onGo: (v: CreatorView) => void; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const item = `flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-[#F8FAFC] hover:text-[#0A0F24] ${FOCUS}`;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" aria-label={`${name} account menu`} className={`press flex items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-[#F1F5F9] ${FOCUS}`}>
        <Avatar name={name} src={avatarUrl} size={32} />
        <span className="hidden max-w-[10rem] truncate text-[14px] font-semibold text-[#0A0F24] sm:inline">{name}</span>
        <ChevronDown className="h-4 w-4 text-[#475569]" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="pop-in absolute right-0 top-12 z-50 w-56 rounded-2xl border border-[#E2E8F0] bg-white p-1.5 shadow-lg">
          <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); onGo("settings"); }}><SettingsIcon className="h-4 w-4" aria-hidden />Settings</button>
          <RoleLinks current="creator" className={item} />
          <button role="menuitem" type="button" className={item} onClick={onSignOut}><LogOut className="h-4 w-4" aria-hidden />Sign out</button>
        </div>
      )}
    </div>
  );
}

export function CreatorShell({ active, unread, name, avatarUrl, onGo, onSignOut, children }: {
  active: NavGroup; unread: number; name: string; avatarUrl: string | null; onGo: (v: CreatorView) => void; onSignOut: () => void; children: ReactNode;
}) {
  const [drawer, setDrawer] = useState(false);
  const go = (v: CreatorView) => { setDrawer(false); onGo(v); };
  return (
    <div className="font-staff flex min-h-screen flex-col bg-[#F8FAFC] text-[#0A0F24] antialiased">
      <a href="#creator-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold">Skip to content</a>
      <header className="sticky top-0 z-40 w-full border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 md:px-8">
          <div className="flex items-center gap-8">
            <button type="button" onClick={() => go("home")} className={`flex items-center gap-2.5 rounded-lg text-[22px] font-bold tracking-tight text-[#0A0F24] ${FOCUS}`}>
              MUSHIN<span className="rounded-full border border-[#E2E8F0] bg-[#F1F5F9] px-2.5 py-0.5 text-[11px] font-semibold tracking-normal text-[#475569] md:hidden">Creator</span>
            </button>
            <nav aria-label="Creator portal" className="hidden items-center gap-6 md:flex">
              {NAV.map((n) => (
                <button key={n.id} type="button" onClick={() => go(n.to)} aria-current={active === n.id ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 border-b-2 pb-1 pt-1.5 text-[14px] font-semibold transition-colors ${FOCUS} ${active === n.id ? "border-[#06B6D4] text-[#0A0F24]" : "border-transparent text-[#475569] hover:text-[#0A0F24]"}`}>
                  {n.label}
                  {n.id === "deals" && unread > 0 && <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#0E7490] px-1 text-[11px] font-semibold text-white tabular-nums">{unread}<span className="sr-only"> unread</span></span>}
                </button>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3">
            <button type="button" onClick={() => go("messages")} aria-label={unread > 0 ? `Messages, ${unread} unread` : "Messages"} className={`press relative flex h-9 w-9 items-center justify-center rounded-full text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0A0F24] ${FOCUS}`}>
              <Bell className="h-5 w-5" aria-hidden />
              {unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#06B6D4] ring-2 ring-white" />}
            </button>
            <AccountMenu name={name} avatarUrl={avatarUrl} onGo={go} onSignOut={onSignOut} />
            <button type="button" onClick={() => setDrawer(!drawer)} aria-expanded={drawer} aria-controls="creator-drawer" aria-label={drawer ? "Close menu" : "Open menu"} className={`press -mr-2 rounded-xl p-2 text-[#0A0F24] hover:bg-[#F1F5F9] md:hidden ${FOCUS}`}>
              {drawer ? <X className="h-6 w-6" aria-hidden /> : <Menu className="h-6 w-6" aria-hidden />}
            </button>
          </div>
        </div>
        {drawer && (
          <nav id="creator-drawer" aria-label="Creator portal menu" className="pop-in space-y-1 border-t border-[#E2E8F0] bg-white px-4 py-3 md:hidden">
            {[...NAV, { id: "settings" as const, label: "Settings", to: "settings" as CreatorView }].map((n) => (
              <button key={n.id} type="button" onClick={() => go(n.to)} aria-current={active === n.id ? "page" : undefined}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[14px] font-semibold ${FOCUS} ${active === n.id ? "bg-[#ECFEFF] text-[#0E7490]" : "text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0A0F24]"}`}>
                {n.label}
                {n.id === "deals" && unread > 0 && <span className="rounded-full bg-[#0E7490] px-1.5 text-[11px] font-semibold text-white tabular-nums">{unread}</span>}
              </button>
            ))}
          </nav>
        )}
      </header>
      <main id="creator-main" className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 md:px-6 md:py-8">{children}</main>
      <footer className="mt-auto w-full border-t border-[#E2E8F0] bg-[#F8FAFC]">
        <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-4 px-4 py-8 md:flex-row md:px-8">
          <p className="text-[13px] text-[#475569]">© 2026 MUSHIN. All rights reserved.</p>
          <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[13px] text-[#475569]">
            <a href="/terms" className="hover:text-[#0E7490] hover:underline">Terms of Service</a>
            <a href="/privacy" className="hover:text-[#0E7490] hover:underline">Privacy Policy</a>
            <button type="button" onClick={() => go("payments")} className="hover:text-[#0E7490] hover:underline">How payments work</button>
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** Page heading row used by every creator page: title, a short line under it, and optional actions on the right. */
export function PageHead({ title, sub, right, back }: { title: string; sub?: ReactNode; right?: ReactNode; back?: { label: string; onClick: () => void } }) {
  return (
    <div className="rise mb-6">
      {back && <button type="button" onClick={back.onClick} className={`mb-4 inline-flex items-center gap-1.5 rounded text-[14px] font-semibold text-[#0E7490] hover:underline ${FOCUS}`}>← {back.label}</button>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[24px] font-bold leading-8 tracking-tight text-[#0A0F24] md:text-[28px] md:leading-9">{title}</h1>
          {sub && <div className="mt-0.5 text-[14px] text-[#475569]">{sub}</div>}
        </div>
        {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
      </div>
    </div>
  );
}

/** The "Test mode — no real money yet" pill, shown while MUSHIN escrow is not live. */
export function TestModePill({ tone = "cyan" }: { tone?: "cyan" | "amber" }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${tone === "amber" ? "bg-[#FFFBEB] text-[#92400E]" : "bg-[#ECFEFF] text-[#0E7490]"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${tone === "amber" ? "bg-[#92400E]" : "bg-[#06B6D4]"}`} />Test mode — no real money yet
    </span>
  );
}
