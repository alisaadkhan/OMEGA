import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Plus, ShieldCheck, Users as UsersIcon, X } from "lucide-react";
import { approvalSchema, staffAuditListSchema, staffCreatedSchema, staffDirectorySchema, staffPasswordResetResultSchema, type ApprovalRequest } from "@mushin/contracts";
import type { AdminRole } from "../../admin/AdminAuthContext";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { errText, needsKey, useStepUp } from "../admin/staff-ui";
import { Drawer, fmtAgo, fmtWhen, initials } from "./kit";
import { pageOf, target, words } from "./ActivityLogPage";

const ROLE_LABEL: Record<string, string> = { support: "Support", admin: "Admin", super_admin: "CEO" };
const input = "h-10 w-full rounded-lg bg-slate-100 px-3 text-[13px] text-slate-900 placeholder:text-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-500";

/** Adds a staff member (always Support at first) and shows their one-time login details once. */
function AddStaff({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [copied, setCopied] = useState(false);
  const create = useMutation({
    mutationFn: () => adminRequest("/admin/v1/staff", staffCreatedSchema, { method: "POST", body: { email: email.trim(), name: name.trim(), reason: `Added from Staff Team: ${name.trim()}` } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "staff"] }),
  });
  const valid = name.trim().length > 0 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const done = create.data;
  const handover = done ? `MUSHIN staff sign-in\nEmail: ${email.trim()}\nTemporary password: ${done.temporaryPassword}\nAuthenticator key: ${done.totpSecret}` : "";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#131b2e]/60 p-4" role="presentation" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Add staff member" onClick={(e) => e.stopPropagation()} className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between bg-slate-100 px-6 py-4">
          <div><h3 className="text-[15px] font-semibold text-slate-900">Add staff member</h3><p className="text-xs text-slate-600">New staff start as Support. Change the role afterwards.</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200"><X className="h-4 w-4" /></button>
        </div>
        {!done ? (
          <form className="space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); if (valid) create.mutate(); }}>
            <label className="block space-y-1.5 text-[11px] font-semibold text-slate-800">Full name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Ayesha Khan" className={input} /></label>
            <label className="block space-y-1.5 text-[11px] font-semibold text-slate-800">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} placeholder="name@mushin.pk" className={input} /></label>
            {create.isError && <p className="text-xs text-rose-700">{errText(create.error)}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="h-9 rounded-lg bg-slate-100 px-4 text-[13px] font-medium text-slate-900 hover:bg-slate-200">Cancel</button>
              <button type="submit" disabled={!valid || create.isPending} className="h-9 rounded-lg bg-black px-4 text-[13px] font-medium text-white hover:bg-[#131b2e] disabled:opacity-50">{create.isPending ? "Creating…" : "Create account"}</button>
            </div>
          </form>
        ) : (
          <div className="space-y-4 p-6" role="status">
            <div className="rounded-xl bg-[#acedff] p-4 text-[#001f26]"><div className="text-[15px] font-semibold">One-time login details</div><p className="mt-1 text-xs text-[#004e5c]">Give these to {name.trim()} in person or another safe way. They are not shown again.</p></div>
            <dl className="space-y-3 rounded-xl bg-slate-100 p-4 text-[13px]">
              <div className="flex justify-between gap-3"><dt className="text-[10px] font-semibold uppercase text-slate-600">Email</dt><dd className="font-medium text-slate-900">{email.trim()}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-[10px] font-semibold uppercase text-slate-600">Temporary password</dt><dd className="font-mono font-semibold text-slate-900">{done.temporaryPassword}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-[10px] font-semibold uppercase text-slate-600">Authenticator key</dt><dd className="break-all font-mono font-semibold text-[#00687a]">{done.totpSecret}</dd></div>
            </dl>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => void navigator.clipboard?.writeText(handover).then(() => setCopied(true))} className="h-9 rounded-lg bg-[#00687a] px-4 text-[13px] font-medium text-white hover:opacity-90">{copied ? "Copied" : "Copy details"}</button>
              <button type="button" onClick={onClose} className="h-9 rounded-lg bg-black px-4 text-[13px] font-medium text-white">Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

type StaffRow = NonNullable<ReturnType<typeof staffDirectorySchema.parse>["staff"]>[number];

/**
 * One staff member's profile (owner, 30 Nov: "open each profile and see their activity, and revoke their access"):
 * who they are, their role and status, everything they did in the console (newest first, with the page) and, for the
 * CEO, revoking or restoring their access.
 */
function StaffProfile({ s, canChange, canReset, busy, onRevoke, onRestore, onClose }: { s: StaffRow; canChange: boolean; canReset: boolean; busy: boolean; onRevoke: () => void; onRestore: () => void; onClose: () => void }) {
  const off = s.status !== "active";
  const log = useQuery({ queryKey: ["admin", "staff-activity", s.id], queryFn: () => adminRequest(`/admin/v1/audit/search?staffId=${s.id}&limit=200`, staffAuditListSchema) });
  const events = log.data?.events ?? [];
  const pages = events.reduce<Record<string, number>>((acc, e) => ((acc[pageOf(e.action)] = (acc[pageOf(e.action)] ?? 0) + 1), acc), {});
  return (
    <Drawer eyebrow="Staff profile" title={s.name} sub={`${s.email} · ${ROLE_LABEL[s.role] ?? s.role}`} onClose={onClose}>
      <dl className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Status</dt><dd className={`mt-0.5 font-bold ${off ? "text-rose-700" : "text-[#00687a]"}`}>{off ? "Access revoked" : "Active"}</dd></div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Last sign-in</dt><dd className="mt-0.5 font-bold text-slate-900">{s.lastLoginAt ? fmtAgo(s.lastLoginAt) : "Never"}</dd></div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3"><dt className="text-[10px] font-semibold uppercase text-slate-500">Actions</dt><dd className="mt-0.5 font-bold tabular-nums text-slate-900">{log.data ? events.length : "—"}</dd></div>
      </dl>
      {canChange && (
        <div className={`rounded-xl p-4 ring-1 ${off ? "bg-cyan-50 ring-cyan-200" : "bg-rose-50 ring-rose-200"}`}>
          <p className="text-[12.5px] text-slate-800">{off ? `${s.name} cannot sign in. Restoring lets them sign in again with their own password and code.` : `Revoking access signs ${s.name} out everywhere and stops them signing in. Nothing they did is deleted.`}</p>
          {off ? (
            <button type="button" disabled={busy} onClick={onRestore} className="btn btn-primary btn-sm mt-3">Restore access</button>
          ) : (
            <button type="button" disabled={busy} onClick={onRevoke} className="btn btn-danger btn-sm mt-3">Revoke access</button>
          )}
        </div>
      )}
      {canReset && !off && <ResetPassword s={s} />}
      {Object.keys(pages).length > 0 && (
        <div>
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Where they worked</h3>
          <div className="flex flex-wrap gap-1.5">{Object.entries(pages).sort((a, b) => b[1] - a[1]).map(([page, n]) => <span key={page} className="rounded-full bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold text-cyan-800">{page} · {n}</span>)}</div>
        </div>
      )}
      <div>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Activity</h3>
        {log.isPending ? <LoadingBlock lines={4} /> : log.isError ? <ErrorState body={errText(log.error)} onRetry={() => void log.refetch()} /> : events.length === 0 ? <p className="text-slate-500">Nothing recorded yet.</p> : (
          <ul className="space-y-1.5">
            {events.map((e) => (
              <li key={e.id} className="rounded-xl border border-slate-200/80 bg-white p-2.5">
                <div className="flex items-start justify-between gap-2"><span className="font-semibold text-slate-900">{words(e)}</span><span className="shrink-0 font-mono text-[10px] text-slate-500">{fmtWhen(e.createdAt)}</span></div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600"><span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">{pageOf(e.action)}</span>{target(e) !== "—" && <span>{target(e)}</span>}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Drawer>
  );
}

/** The CEO resets a staff member's password (owner, 6 Dec): a reason, then the new temporary password shown once. */
function ResetPassword({ s }: { s: StaffRow }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [temp, setTemp] = useState<string | null>(null);
  const reset = useMutation({
    mutationFn: () => adminRequest(`/admin/v1/staff/${s.id}/password-reset`, staffPasswordResetResultSchema, { method: "POST", body: { reason: reason.trim() } }),
    onSuccess: (r) => { setTemp(r.temporaryPassword); setReason(""); toast.success(`${s.name}'s password was reset`, "They were signed out everywhere."); },
    onError: (e) => toast.error("Couldn't reset the password", errText(e)),
  });
  const handover = temp ? `MUSHIN staff sign-in
Email: ${s.email}
Temporary password: ${temp}
Change it in Settings after signing in.` : "";
  return (
    <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
      <h3 className="text-[13px] font-bold text-slate-900">Reset password</h3>
      {temp ? (
        <div className="mt-2 space-y-2">
          <p className="text-[12.5px] text-slate-700">Give {s.name} this temporary password yourself (it is shown only now). They sign in with it and their usual authenticator code, then change it in Settings.</p>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200"><span className="font-mono text-[13px] font-semibold text-slate-900">{temp}</span>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(handover).then(() => toast.success("Copied"))} className="btn btn-outline btn-sm">Copy</button></div>
          <button type="button" onClick={() => setTemp(null)} className="text-[12px] font-semibold text-slate-500 hover:text-slate-900">Done</button>
        </div>
      ) : (
        <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); reset.mutate(); }}>
          <p className="text-[12.5px] text-slate-700">Makes a new temporary password and signs {s.name} out everywhere. Their authenticator and passkeys stay as they are.</p>
          <input aria-label="Reason for the password reset" value={reason} onChange={(e) => setReason(e.target.value)} minLength={12} maxLength={1000} required placeholder="e.g. Forgot their password; asked on the team call" className={input} />
          <button type="submit" disabled={reset.isPending || reason.trim().length < 12} className="btn btn-outline btn-sm">{reset.isPending ? "Resetting…" : "Reset password"}</button>
        </form>
      )}
    </div>
  );
}

/**
 * Staff Team (owner design, 29 Nov): everyone with console access. The CEO adds staff, changes a role or suspends someone
 * in one step (no Approvals page any more); each change is audited. The CEO account itself is never changed here.
 */
export function StaffTeamPage({ me, role }: { me: string; role: AdminRole }) {
  const qc = useQueryClient();
  const toast = useToast();
  const step = useStepUp();
  const q = useQuery({ queryKey: ["admin", "staff"], queryFn: () => adminRequest("/admin/v1/staff", staffDirectorySchema) });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const ceo = role === "super_admin";
  /** Request and approve in one go: the CEO's own request is approved at once (0108). */
  const apply = async (staffId: string, body: ApprovalRequest, done: string) => {
    const keyed = async <T,>(run: () => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (err) {
        if (needsKey(err) && (await step.confirm())) return run();
        throw err;
      }
    };
    setBusy(staffId);
    try {
      const req = await keyed(() => adminRequest("/admin/v1/approvals", approvalSchema, { method: "POST", body }));
      const r = await keyed(() => adminRequest(`/admin/v1/approvals/${req.id}/decision`, approvalSchema, { method: "POST", body: { decision: "approve", note: "Staff Team page" } }));
      if (r.status !== "executed") throw new Error(typeof r.result?.["error"] === "string" ? r.result["error"] : "Not carried out");
      toast.success(done);
    } catch (err) {
      toast.error("Not changed", errText(err));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ["admin", "staff"] });
    }
  };
  const staff = q.data?.staff ?? [];
  const active = staff.filter((s) => s.status === "active").length;
  const suspended = staff.filter((s) => s.status !== "active").length;
  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#00687a]">Team &amp; access</span>
          <h1 className="text-2xl font-semibold text-slate-900">Staff Team</h1>
          <p className="text-[13px] text-slate-600">Who can use this console, their role and access.</p>
        </div>
        {ceo && <button type="button" onClick={() => setAdding(true)} className="inline-flex h-9 items-center gap-2 self-start rounded-lg bg-black px-4 text-[13px] font-medium text-white hover:bg-[#131b2e]"><Plus className="h-4 w-4" />Add staff</button>}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {([["Total staff", staff.length, UsersIcon, "text-slate-900"], ["Active", active, ShieldCheck, "text-[#00687a]"], ["Access revoked", suspended, Ban, "text-slate-900"]] as const).map(([label, n, Icon, tone]) => (
          <div key={label} className="flex items-center justify-between rounded-2xl bg-white p-5 shadow-sm">
            <div><div className="text-[10px] font-semibold uppercase text-slate-600">{label}</div><div className={`text-xl font-semibold tabular-nums ${tone}`}>{q.data ? n : "—"}</div></div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Icon className="h-5 w-5" /></div>
          </div>
        ))}
      </div>
      {q.isPending ? <LoadingBlock lines={4} /> : q.isError ? <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /> : (
        <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead><tr className="bg-slate-100 text-[10px] font-semibold uppercase text-slate-600"><th className="px-6 py-3.5">Name &amp; email</th><th className="px-3 py-3.5">Role</th><th className="px-3 py-3.5">Status</th><th className="px-3 py-3.5">Last sign-in</th><th className="px-6 py-3.5 text-right">Actions</th></tr></thead>
              <tbody>
                {staff.map((s, i) => {
                  const editable = ceo && s.id !== me && s.role !== "super_admin";
                  const off = s.status !== "active";
                  return (
                    <tr key={s.id} className={`${i % 2 ? "bg-slate-50/60" : "bg-white"} hover:bg-slate-100/60`}>
                      <td className="px-6 py-3.5">
                        <button type="button" onClick={() => setOpenId(s.id)} aria-label={`Open ${s.name}'s profile`} className="flex items-center gap-3 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#dae2fd] text-[11px] font-semibold text-[#131b2e]">{initials(s.name)}</div>
                          <div className="min-w-0"><div className="truncate text-[13px] font-medium text-slate-900 hover:underline">{s.name}{s.id === me ? " (you)" : ""}</div><div className="truncate text-xs text-slate-600">{s.email}</div></div>
                        </button>
                      </td>
                      <td className="px-3 py-3.5">
                        {editable ? (
                          <select aria-label={`Role of ${s.name}`} value={s.role} disabled={busy === s.id} onChange={(e) => void apply(s.id, { action: "staff.role.change", payload: { staffId: s.id, role: e.target.value as "support" | "admin" }, reason: `Role set to ${e.target.value} from the Staff Team page` }, `${s.name} is now ${ROLE_LABEL[e.target.value]}`)} className="h-8 rounded-lg bg-slate-100 px-2.5 text-[13px] text-slate-900 focus:outline-none">
                            <option value="support">Support</option>
                            <option value="admin">Admin</option>
                          </select>
                        ) : <span className="text-[13px] text-slate-800">{ROLE_LABEL[s.role] ?? s.role}</span>}
                      </td>
                      <td className="px-3 py-3.5">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${off ? "bg-[#ffdad6] text-[#93000a]" : "bg-[#acedff] text-[#004e5c]"}`}><span className={`h-1.5 w-1.5 rounded-full ${off ? "bg-[#ba1a1a]" : "bg-[#00687a]"}`} />{off ? "Access revoked" : "Active"}</span>
                      </td>
                      <td className="px-3 py-3.5 text-[13px] tabular-nums text-slate-600">{s.lastLoginAt ? fmtAgo(s.lastLoginAt) : "Never"}</td>
                      <td className="px-6 py-3.5 text-right">
                        {editable && (off ? (
                          <button type="button" disabled={busy === s.id} onClick={() => void apply(s.id, { action: "staff.suspend", payload: { staffId: s.id, suspended: false }, reason: "Reinstated from the Staff Team page" }, `${s.name} can sign in again`)} className="h-8 rounded-lg bg-[#00687a] px-3 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50">Restore access</button>
                        ) : (
                          <button type="button" disabled={busy === s.id} onClick={() => void apply(s.id, { action: "staff.suspend", payload: { staffId: s.id, suspended: true }, reason: "Suspended from the Staff Team page" }, `${s.name} is suspended`)} className="h-8 rounded-lg bg-slate-100 px-3 text-[11px] font-semibold text-slate-900 hover:bg-[#ffdad6] hover:text-[#93000a] disabled:opacity-50">Revoke access</button>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {adding && <AddStaff onClose={() => setAdding(false)} />}
      {(() => {
        const s = staff.find((x) => x.id === openId);
        if (!s) return null;
        const canChange = ceo && s.id !== me && s.role !== "super_admin";
        // Owner, 6 Dec: the CEO resets Admins and Support; an Admin resets Support.
        const canReset = s.id !== me && s.role !== "super_admin" && (ceo || (role === "admin" && s.role === "support"));
        return (
          <StaffProfile
            s={s}
            canChange={canChange}
            canReset={canReset}
            busy={busy === s.id}
            onRevoke={() => void apply(s.id, { action: "staff.suspend", payload: { staffId: s.id, suspended: true }, reason: "Access revoked from the staff profile" }, `${s.name}'s access is revoked`)}
            onRestore={() => void apply(s.id, { action: "staff.suspend", payload: { staffId: s.id, suspended: false }, reason: "Access restored from the staff profile" }, `${s.name} can sign in again`)}
            onClose={() => setOpenId(null)}
          />
        );
      })()}
    </div>
  );
}
