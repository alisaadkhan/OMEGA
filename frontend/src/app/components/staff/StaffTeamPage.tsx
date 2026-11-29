import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Plus, ShieldCheck, Users as UsersIcon, X } from "lucide-react";
import { approvalSchema, staffCreatedSchema, staffDirectorySchema, type ApprovalRequest } from "@mushin/contracts";
import type { AdminRole } from "../../admin/AdminAuthContext";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { errText, needsKey, useStepUp } from "../admin/staff-ui";
import { fmtAgo, initials } from "./kit";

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
        {([["Total staff", staff.length, UsersIcon, "text-slate-900"], ["Active", active, ShieldCheck, "text-[#00687a]"], ["Suspended", suspended, Ban, "text-slate-900"]] as const).map(([label, n, Icon, tone]) => (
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
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#dae2fd] text-[11px] font-semibold text-[#131b2e]">{initials(s.name)}</div>
                          <div className="min-w-0"><div className="truncate text-[13px] font-medium text-slate-900">{s.name}{s.id === me ? " (you)" : ""}</div><div className="truncate text-xs text-slate-600">{s.email}</div></div>
                        </div>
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
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${off ? "bg-[#ffdad6] text-[#93000a]" : "bg-[#acedff] text-[#004e5c]"}`}><span className={`h-1.5 w-1.5 rounded-full ${off ? "bg-[#ba1a1a]" : "bg-[#00687a]"}`} />{off ? "Suspended" : "Active"}</span>
                      </td>
                      <td className="px-3 py-3.5 text-[13px] tabular-nums text-slate-600">{s.lastLoginAt ? fmtAgo(s.lastLoginAt) : "Never"}</td>
                      <td className="px-6 py-3.5 text-right">
                        {editable && (off ? (
                          <button type="button" disabled={busy === s.id} onClick={() => void apply(s.id, { action: "staff.suspend", payload: { staffId: s.id, suspended: false }, reason: "Reinstated from the Staff Team page" }, `${s.name} can sign in again`)} className="h-8 rounded-lg bg-[#00687a] px-3 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50">Activate</button>
                        ) : (
                          <button type="button" disabled={busy === s.id} onClick={() => void apply(s.id, { action: "staff.suspend", payload: { staffId: s.id, suspended: true }, reason: "Suspended from the Staff Team page" }, `${s.name} is suspended`)} className="h-8 rounded-lg bg-slate-100 px-3 text-[11px] font-semibold text-slate-900 hover:bg-[#ffdad6] hover:text-[#93000a] disabled:opacity-50">Suspend</button>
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
    </div>
  );
}
