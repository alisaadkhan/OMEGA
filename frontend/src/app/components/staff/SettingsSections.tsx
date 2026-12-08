import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Eye, EyeOff, KeyRound, LogOut, Monitor, ShieldCheck, Smartphone } from "lucide-react";
import { z } from "zod";
import { staffNotificationPrefsSchema, staffSessionListSchema } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Card, errText, fmtAgo } from "./kit";

const Head = ({ icon, title, sub, right }: { icon: React.ReactNode; title: string; sub: string; right?: React.ReactNode }) => (
  <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-5 sm:flex-row sm:items-center">
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-100 bg-cyan-50 text-cyan-700">{icon}</div>
      <div><h2 className="text-base font-bold text-slate-900">{title}</h2><p className="mt-0.5 text-xs text-slate-500">{sub}</p></div>
    </div>
    {right}
  </div>
);
const field = "w-full rounded-2xl border border-slate-200 bg-[#F8FAFC] px-4 py-2.5 text-sm text-slate-900 focus:border-cyan-600 focus:bg-white focus:outline-none";

/** Settings → Password (owner design, 25 Nov): current, new and repeated; other devices are signed out after a change. */
export function PasswordCard({ aside }: { aside?: React.ReactNode }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const change = useMutation({
    mutationFn: () => adminRequest("/admin/v1/auth/password", z.unknown(), { method: "POST", body: { currentPassword: current, newPassword: next } }),
    onSuccess: () => {
      toast.success("Password changed", "Your other devices were signed out.");
      setCurrent("");
      setNext("");
      setAgain("");
    },
    onError: (err) => toast.error("Password not changed", errText(err)),
  });
  const mismatch = again.length > 0 && again !== next;
  const ok = current.length > 0 && next.length >= 12 && next === again && !change.isPending;
  const type = show ? "text" : "password";
  return (
    <Card label="Password and passkey">
      <Head icon={<ShieldCheck className="h-5 w-5" />} title="Password & passkey" sub="Change your sign-in password and confirm your passkey." />
      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_minmax(0,420px)]">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok) change.mutate(); }}>
        <h3 className="text-[14px] font-bold text-slate-900">Change password</h3>
        <label className="block space-y-1.5 text-xs font-bold text-slate-700">Current password
          <input type={type} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} maxLength={200} className={field} />
        </label>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label className="block space-y-1.5 text-xs font-bold text-slate-700">New password
            <input type={type} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} maxLength={200} placeholder="At least 12 characters" className={field} />
          </label>
          <label className="block space-y-1.5 text-xs font-bold text-slate-700">Confirm new password
            <input type={type} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} maxLength={200} placeholder="Repeat the new password" className={field} aria-invalid={mismatch} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setShow((v) => !v)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900">{show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{show ? "Hide" : "Show"} passwords</button>
          <span className={`text-xs ${mismatch ? "font-semibold text-rose-700" : "text-slate-500"}`} role={mismatch ? "alert" : undefined}>{mismatch ? "The two new passwords are not the same." : `${next.length} / 12 characters minimum`}</span>
        </div>
        <button type="submit" disabled={!ok} className="inline-flex items-center gap-2 rounded-xl bg-[#0A0F24] px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-black disabled:opacity-50"><KeyRound className="h-4 w-4" />{change.isPending ? "Updating…" : "Update password"}</button>
        <p className="text-[11.5px] text-slate-500">Your other signed-in devices are signed out afterwards.</p>
      </form>
      {aside}
      </div>
    </Card>
  );
}

/** Plain name for a browser's user agent ("Chrome on Windows"); the raw string is never shown. */
export function deviceName(ua: string | null): { name: string; phone: boolean } {
  if (!ua) return { name: "Unknown device", phone: false };
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "an unknown system";
  return { name: `${browser} on ${os}`, phone: /iPhone|Android|Mobile/.test(ua) };
}

/** Settings → Active sessions: every device signed in to this staff account, and signing out the others. */
export function SessionsCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin", "my-sessions"], queryFn: () => adminRequest("/admin/v1/auth/sessions", staffSessionListSchema) });
  const others = useMutation({
    mutationFn: () => adminRequest("/admin/v1/auth/sessions/sign-out-others", z.unknown(), { method: "POST" }),
    onSuccess: () => {
      toast.success("Other devices signed out");
      void qc.invalidateQueries({ queryKey: ["admin", "my-sessions"] });
    },
    onError: (err) => toast.error("Could not sign the other devices out", errText(err)),
  });
  const sessions = q.data?.sessions ?? [];
  return (
    <Card label="Active sessions">
      <Head
        icon={<Monitor className="h-5 w-5" />}
        title={`Active sessions${q.data ? ` · ${sessions.length} device${sessions.length === 1 ? "" : "s"}` : ""}`}
        sub="Devices signed in to your MUSHIN staff account."
        right={<button type="button" disabled={others.isPending || sessions.length < 2} onClick={() => others.mutate()} className="btn btn-danger-outline btn-sm self-start"><LogOut className="h-3.5 w-3.5" />Sign out other devices</button>}
      />
      {q.isPending ? <div className="mt-4"><LoadingBlock lines={3} /></div> : q.isError ? <div className="mt-4"><ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /></div> : (
        <ul className="mt-2 divide-y divide-slate-100">
          {sessions.map((s) => {
            const d = deviceName(s.userAgent);
            return (
              <li key={s.id} className="flex items-center justify-between gap-3 py-3.5">
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">{d.phone ? <Smartphone className="h-5 w-5" /> : <Monitor className="h-5 w-5" />}</span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-bold text-slate-900">{d.name}{s.current && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800 ring-1 ring-emerald-200">This device</span>}</span>
                    <span className="block text-xs text-slate-500">{s.ip ?? "IP unknown"} · signed in {fmtAgo(s.signedInAt)}</span>
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const KINDS: { kind: z.infer<typeof staffNotificationPrefsSchema>["muted"][number]; title: string; body: string }[] = [
  { kind: "subscription", title: "Credit & plan updates", body: "A customer subscribes, changes plan or buys credits." },
  { kind: "trial_request", title: "Trial requests", body: "A brand asks for the free trial." },
  { kind: "new_user", title: "New users", body: "Someone signs up for MUSHIN." },
  { kind: "ticket", title: "Tickets", body: "A customer opens or replies to a ticket." },
  { kind: "profile_report", title: "Reported profiles", body: "A customer reports a creator as wrong." },
  { kind: "creator_review", title: "Creators to check", body: "A creator is hidden automatically or needs a check." },
  { kind: "payment_failed", title: "Failed payments", body: "A customer's payment did not go through." },
  { kind: "payment_proof", title: "Bank transfer receipts", body: "A customer sent a receipt to review." },
  { kind: "youtube_clearing", title: "YouTube channels clearing soon", body: "YouTube channels reach day 27 of the 30-day limit." },
];

/** Settings → Alert preferences (owner design, 25 Nov): which kinds of alert reach this person's bell and email. */
export function AlertPreferencesCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin", "notification-prefs"], queryFn: () => adminRequest("/admin/v1/notifications/preferences", staffNotificationPrefsSchema) });
  const save = useMutation({
    mutationFn: (muted: string[]) => adminRequest("/admin/v1/notifications/preferences", staffNotificationPrefsSchema, { method: "PUT", body: { muted } }),
    onSuccess: (d) => {
      qc.setQueryData(["admin", "notification-prefs"], d);
      void qc.invalidateQueries({ queryKey: ["admin", "notifications"] });
    },
    onError: (err) => toast.error("Not saved", errText(err)),
  });
  const muted = new Set(q.data?.muted ?? []);
  return (
    <Card label="Alert preferences">
      <Head icon={<BellRing className="h-5 w-5" />} title="Alert & notification preferences" sub="Choose which updates show up in your bell and your email." />
      {q.isPending ? <div className="mt-4"><LoadingBlock lines={3} /></div> : q.isError ? <div className="mt-4"><ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /></div> : (
        <ul className="mt-2 divide-y divide-slate-100">
          {KINDS.map((k) => {
            const on = !muted.has(k.kind);
            return (
              <li key={k.kind} className="flex items-center justify-between gap-4 py-3.5">
                <span><span className="block text-[13.5px] font-bold text-slate-900">{k.title}</span><span className="block text-xs text-slate-500">{k.body}</span></span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={k.title}
                  disabled={save.isPending}
                  onClick={() => save.mutate(on ? [...muted, k.kind] : [...muted].filter((x) => x !== k.kind))}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-cyan-600" : "bg-slate-300"} disabled:opacity-60`}
                >
                  <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
