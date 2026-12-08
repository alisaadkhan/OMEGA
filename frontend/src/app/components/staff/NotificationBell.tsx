import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, Bell, CheckCheck, ClipboardList, Clock, CreditCard, Flag, LifeBuoy, MailCheck, RefreshCw, ShieldAlert, UserPlus, XCircle } from "lucide-react";
import { staffAlertsSchema, staffNotificationListSchema, type StaffNotification } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { fmtAgo } from "./kit";
import { navigate } from "../../lib/route";

const ICON: Record<StaffNotification["kind"], { icon: typeof Bell; tone: string }> = {
  new_user: { icon: UserPlus, tone: "bg-cyan-100 text-cyan-800" },
  subscription: { icon: CreditCard, tone: "bg-emerald-100 text-emerald-800" },
  trial_request: { icon: ClipboardList, tone: "bg-violet-100 text-violet-800" },
  ticket: { icon: LifeBuoy, tone: "bg-indigo-100 text-indigo-800" },
  profile_report: { icon: Flag, tone: "bg-rose-100 text-rose-800" },
  creator_review: { icon: ShieldAlert, tone: "bg-amber-100 text-amber-900" },
  payment_failed: { icon: XCircle, tone: "bg-rose-100 text-rose-800" },
  youtube_clearing: { icon: Clock, tone: "bg-amber-100 text-amber-900" },
  payment_proof: { icon: CreditCard, tone: "bg-teal-100 text-teal-800" },
};

/**
 * The console bell (owner, 25 Nov): new users, subscriptions, trial forms, tickets, profile reports and creators that
 * need review, plus any alert threshold crossed right now. Clicking one opens its page and marks it read.
 */
export function NotificationBell({ onOverview }: { onOverview: () => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "unread">("all");
  const box = useRef<HTMLDivElement>(null);
  const list = useQuery({ queryKey: ["admin", "staff-notifications"], queryFn: () => adminRequest("/admin/v1/notifications", staffNotificationListSchema), refetchInterval: 30_000 });
  const alerts = useQuery({ queryKey: ["admin", "alerts"], queryFn: () => adminRequest("/admin/v1/ops/alerts", staffAlertsSchema), refetchInterval: 60_000 });
  const read = useMutation({
    mutationFn: (ids?: string[]) => adminRequest("/admin/v1/notifications/read", null, { method: "POST", body: ids ? { ids } : {} }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["admin", "staff-notifications"] }),
  });
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const items = list.data?.notifications ?? [];
  const active = alerts.data?.alerts ?? [];
  // Alerts count towards the badge until "Mark all as read"; one only counts again when it is new (stored per browser).
  const [seenAlerts, setSeenAlerts] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("mushin.staff.seenAlerts") ?? "[]") as string[]; } catch { return []; }
  });
  const newAlerts = active.filter((a) => !seenAlerts.includes(a.key)).length;
  const count = (list.data?.unread ?? 0) + newAlerts;
  const markAll = () => {
    const keys = active.map((a) => a.key);
    setSeenAlerts(keys);
    try { localStorage.setItem("mushin.staff.seenAlerts", JSON.stringify(keys)); } catch { /* private window: badge only */ }
    if ((list.data?.unread ?? 0) > 0) read.mutate(undefined);
  };
  const openOne = (n: StaffNotification) => {
    if (!n.read) read.mutate([n.id]);
    setOpen(false);
    if (n.link) navigate(n.link);
  };
  const unread = list.data?.unread ?? 0;
  const shown = tab === "unread" ? items.filter((n) => !n.read) : items;
  // Owner, 1 Dec: the customer dashboard's bell and panel, with the console's own notifications and alerts.
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-label={`Notifications${count ? ` (${count} new)` : ""}`} aria-expanded={open} className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-slate-50 text-slate-700 transition-all hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400/40">
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {count > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-white tabular-nums">{count > 99 ? "99+" : count}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.97 }} transition={{ duration: 0.18, ease: "easeOut" }} style={{ transformOrigin: "top right" }}
            className="absolute right-0 top-full z-50 mt-2 w-[400px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200/70" role="dialog" aria-label="Notifications">
            <div className="space-y-2.5 border-b border-slate-100 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-semibold tracking-tight text-slate-900">Notifications</span>
                <button type="button" onClick={markAll} disabled={count === 0 || read.isPending} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-semibold text-[#00687a] transition-colors hover:bg-cyan-50 disabled:text-slate-400 disabled:hover:bg-transparent">
                  <CheckCheck className="h-3.5 w-3.5" /> Mark all as read
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {(["all", "unread"] as const).map((t) => (
                  <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t} className="tab !py-1 !text-[11.5px]">{t === "all" ? "All" : `Unread${unread ? ` (${unread})` : ""}`}</button>
                ))}
                <button type="button" onClick={() => { void list.refetch(); void alerts.refetch(); }} title="Refresh" aria-label="Refresh notifications" className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900">
                  <RefreshCw className={`h-3.5 w-3.5 ${list.isFetching ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
            {active.length > 0 && (
              <button type="button" onClick={() => { setOpen(false); onOverview(); }} className="flex w-full items-start gap-3 border-b border-amber-200 bg-amber-50 px-3.5 py-3 text-left hover:bg-amber-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span><span className="block text-[13px] font-bold text-amber-900">{active.length} alert{active.length === 1 ? "" : "s"} right now</span><span className="block text-xs text-amber-900">{active[0]?.message}</span></span>
              </button>
            )}
            {list.isPending ? <p className="py-8 text-center text-xs text-slate-500">Loading…</p> : shown.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-8 text-center">
                <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700"><MailCheck className="h-7 w-7" /></span>
                <div className="text-[15px] font-semibold text-slate-900">You&apos;re all caught up</div>
                <p className="mt-1 max-w-[280px] text-xs text-slate-600">{items.length === 0 ? "New users, subscriptions, trial forms, tickets and reports appear here." : "No unread notifications."}</p>
              </div>
            ) : (
              <ul className="max-h-[440px] divide-y divide-slate-100 overflow-y-auto">
                {shown.map((n) => {
                  const I = ICON[n.kind];
                  return (
                    <li key={n.id}>
                      <button type="button" onClick={() => openOne(n)} className={`flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors ${n.read ? "bg-white hover:bg-slate-50" : "bg-cyan-50/40 hover:bg-cyan-50/80"}`}>
                        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${I.tone}`}><I.icon className="h-4 w-4" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className={`text-[13px] leading-snug text-slate-900 ${n.read ? "font-medium" : "font-bold"}`}>{n.title}</span>
                            {!n.read && <span aria-label="Unread" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#06B6D4]" />}
                          </span>
                          {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600">{n.body}</span>}
                          <span className="mt-1 block text-[11px] text-slate-400">{fmtAgo(n.createdAt)}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Unread notifications per console page, for the sidebar (owner, 26 Nov: "that page should be highlighted with the
 * number"). Being on a page reads its notifications, so its highlight clears once you have seen it.
 */
export function usePageNotifications(view: string): Record<string, number> {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin", "staff-notifications"], queryFn: () => adminRequest("/admin/v1/notifications", staffNotificationListSchema), refetchInterval: 30_000 });
  const here = list.data?.byPage[view] ?? 0;
  useEffect(() => {
    if (!here) return;
    void adminRequest("/admin/v1/notifications/read", null, { method: "POST", body: { page: view } })
      .then(() => qc.invalidateQueries({ queryKey: ["admin", "staff-notifications"] }))
      .catch(() => undefined);
  }, [view, here, qc]);
  return list.data?.byPage ?? {};
}

/** Settings: email me about these (each staff member's own choice; the bell always shows them). */
export function NotificationEmailToggle() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin", "staff-notifications"], queryFn: () => adminRequest("/admin/v1/notifications", staffNotificationListSchema) });
  const set = useMutation({
    mutationFn: (on: boolean) => adminRequest("/admin/v1/notifications/email", null, { method: "PUT", body: { on } }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["admin", "staff-notifications"] }),
  });
  const on = list.data?.emailOn ?? true;
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Email notifications</h3>
        <p className="mt-0.5 text-xs text-slate-600">Email me about new users, subscriptions, trial forms, tickets, profile reports and creators that need review. The bell shows them either way.</p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label="Email notifications" disabled={list.isPending || set.isPending} onClick={() => set.mutate(!on)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-cyan-600" : "bg-slate-300"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}
