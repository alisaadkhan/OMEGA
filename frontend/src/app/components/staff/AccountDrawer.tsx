import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { activityFeedSchema, approvalSchema, staffAccountSchema, staffPlanGrantResultSchema, staffSuspendResultSchema, type StaffWorkspace } from "@mushin/contracts";
import type { AdminRole } from "../../admin/AdminAuthContext";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { needsKey, useStepUp, withNote } from "../admin/staff-ui";
import { AccountHistory } from "./AccountHistory";
import { X } from "lucide-react";
import { Badge, Drawer, errText, fmtAgo, fmtNum, fmtWhen, initials } from "./kit";

const PLANS = [
  { id: "explorer", label: "Explorer" },
  { id: "growth", label: "Growth" },
  { id: "scale", label: "Scale" },
] as const;
const input = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[12.5px] text-slate-900 focus:border-cyan-600 focus:bg-white focus:outline-none";
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div>
    <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">{title}</div>
    {children}
  </div>
);

/** Runs a privileged call; when the server asks for the security key, confirms it once and retries. */
function useKeyed() {
  const step = useStepUp();
  return async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (needsKey(err) && (await step.confirm())) return fn();
      throw err;
    }
  };
}

function AssignPlan({ workspaceId, onDone }: { workspaceId: string; onDone: () => void }) {
  const keyed = useKeyed();
  const toast = useToast();
  const [planId, setPlanId] = useState<(typeof PLANS)[number]["id"]>("growth");
  const [months, setMonths] = useState(1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await keyed(() => adminRequest(`/admin/v1/ops/workspaces/${workspaceId}/plan`, staffPlanGrantResultSchema, { method: "POST", body: { planId, months, reason: withNote(reason, `Assigned ${planId} plan for ${months} month(s)`) } }));
      toast.success(`Plan assigned until ${fmtWhen(r.periodEnd)}`, `${fmtNum(r.monthlyCredits)} credits granted for the first month.`);
      setReason("");
      onDone();
    } catch (err) {
      toast.error("Plan not assigned", errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-2 rounded-xl border border-slate-200 p-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] font-semibold text-slate-600">Plan<select value={planId} onChange={(e) => setPlanId(e.target.value as typeof planId)} className={`mt-1 ${input}`}>{PLANS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        <label className="text-[11px] font-semibold text-slate-600">Months (no payment)<input type="number" min={1} max={24} value={months} onChange={(e) => setMonths(Math.max(1, Math.min(24, Number(e.target.value) || 1)))} className={`mt-1 ${input} tabular-nums`} /></label>
      </div>
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} placeholder="Note (optional)" aria-label="Reason for the plan" className={input} />
      <button type="submit" disabled={busy} className="btn btn-primary w-full">{busy ? "Assigning…" : "Assign complimentary plan"}</button>
      <p className="text-[11px] text-slate-500">Refused when the account already pays through the payment provider. Recorded in the audit log.</p>
    </form>
  );
}

export function AddCredits({ workspaceId, role, onDone }: { workspaceId: string; role: AdminRole; onDone: () => void }) {
  const keyed = useKeyed();
  const toast = useToast();
  const [amount, setAmount] = useState(500);
  const [days, setDays] = useState(30);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { action: "credits.grant", payload: { workspaceId, amount, expiresInDays: days }, reason: withNote(reason, `Added ${amount} credits`) };
      const req = await keyed(() => adminRequest("/admin/v1/approvals", approvalSchema, { method: "POST", body }));
      // A Super Admin may approve their own credit grant (0071); anyone else waits for a second person.
      if (role === "super_admin") {
        await keyed(() => adminRequest(`/admin/v1/approvals/${req.id}/decision`, approvalSchema, { method: "POST", body: { decision: "approve", note: "Added from the Users page" } }));
        toast.success(`${fmtNum(amount)} credits added`);
      } else toast.success("Credit request sent", "Another staff member approves it under Approvals.");
      setReason("");
      onDone();
    } catch (err) {
      toast.error("Credits not added", errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-2 rounded-xl border border-slate-200 p-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] font-semibold text-slate-600">Credits<input type="number" min={1} max={100000} value={amount} onChange={(e) => setAmount(Math.max(1, Math.min(100_000, Math.round(Number(e.target.value) || 1))))} className={`mt-1 ${input} tabular-nums`} /></label>
        <label className="text-[11px] font-semibold text-slate-600">Expire after (days)<input type="number" min={1} max={365} value={days} onChange={(e) => setDays(Math.max(1, Math.min(365, Math.round(Number(e.target.value) || 1))))} className={`mt-1 ${input} tabular-nums`} /></label>
      </div>
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} placeholder="Note (optional)" aria-label="Reason for the credits" className={input} />
      <button type="submit" disabled={busy} className="btn btn-primary w-full">{busy ? "Working…" : role === "super_admin" ? "Add credits" : "Request credits (needs a second person)"}</button>
    </form>
  );
}

function SuspendAccount({ workspaceId, suspended, onDone }: { workspaceId: string; suspended: boolean; onDone: () => void }) {
  const keyed = useKeyed();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await keyed(() => adminRequest(`/admin/v1/ops/workspaces/${workspaceId}/${suspended ? "restore" : "suspend"}`, staffSuspendResultSchema, { method: "POST", body: { reason: withNote(reason, suspended ? "Restored the account" : "Suspended the account") } }));
      toast.success(r.suspended ? "Account suspended" : "Account restored", `${r.people} ${r.people === 1 ? "person" : "people"} affected.`);
      setReason("");
      onDone();
    } catch (err) {
      toast.error("Not changed", errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className={`space-y-2 rounded-xl border p-3 ${suspended ? "border-amber-200 bg-amber-50/50" : "border-rose-200 bg-rose-50/40"}`}>
      <p className="text-[11.5px] text-slate-700">{suspended ? "This account is suspended: its people cannot sign in or use MUSHIN." : "Suspending stops everyone in this account from signing in or using MUSHIN until it is restored. Nothing is deleted."}</p>
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} placeholder="Note (optional)" aria-label={suspended ? "Reason to restore" : "Reason to suspend"} className={input} />
      <button type="submit" disabled={busy} className={`btn w-full ${suspended ? "btn-success" : "btn-danger"}`}>{busy ? "Working…" : suspended ? "Restore account" : "Suspend account"}</button>
    </form>
  );
}

/** A customer's photo, or their initials when they have none. */
export function Avatar({ src, name, size = "h-8 w-8 text-[11px]", className = "" }: { src: string | null | undefined; name: string; size?: string; className?: string }) {
  return src ? (
    <img src={src} alt="" className={`${size} shrink-0 rounded-full object-cover ${className}`} />
  ) : (
    <div aria-hidden className={`${size} flex shrink-0 items-center justify-center rounded-full bg-[#131b2e] font-bold text-[#4cd7f6] ${className}`}>{initials(name)}</div>
  );
}

/** In a side drawer (Trials). */
export function AccountDrawer({ workspace, role, onClose }: { workspace: StaffWorkspace; role: AdminRole; onClose: () => void }) {
  return (
    <Drawer eyebrow="Account details" title={workspace.name} sub={`${workspace.ownerEmail} · created ${fmtWhen(workspace.createdAt)}`} onClose={onClose}>
      <AccountDetails workspace={workspace} role={role} />
    </Drawer>
  );
}

/** Beside the account list (Users, owner design 29 Nov): a dark header with the photo, id, plan and age, then the details. */
export function AccountPanel({ workspace, role, onClose }: { workspace: StaffWorkspace; role: AdminRole; onClose: () => void }) {
  const acct = useQuery({ queryKey: ["admin", "account", workspace.id], queryFn: () => adminRequest(`/admin/v1/ops/workspaces/${workspace.id}/account`, staffAccountSchema) });
  const plan = acct.data?.plan;
  return (
    <aside aria-label="Account details" className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <div className="space-y-4 bg-[#131b2e] p-5 text-white">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#4cd7f6]"><span className="h-1.5 w-1.5 rounded-full bg-[#06B6D4]" />Account details</span>
          <button type="button" onClick={onClose} aria-label="Close account details" className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          <Avatar src={workspace.ownerAvatarUrl} name={workspace.name} size="h-11 w-11 text-[13px]" className="ring-1 ring-white/15" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2"><h2 className="truncate text-[15.5px] font-bold">{workspace.name}</h2>{acct.data?.history.suspended && <span className="rounded-full border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">Suspended</span>}</div>
            <p className="truncate font-mono text-[12px] text-slate-300">{workspace.ownerEmail}</p>
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-[11px]">
          <div><dt className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-300">Account id</dt><dd className="mt-0.5 font-mono font-bold">{workspace.id.slice(0, 8)}</dd></div>
          <div><dt className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-300">Plan</dt><dd className="mt-0.5 truncate font-bold text-[#4cd7f6]">{plan ? `${plan.name ?? "Plan"} · ${plan.status === "trialing" ? "trial" : plan.status}` : workspace.subscriptionStatus ?? "No plan"}</dd></div>
          <div><dt className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-300">Created</dt><dd className="mt-0.5 font-mono font-semibold">{fmtAgo(workspace.createdAt)}</dd></div>
        </dl>
      </div>
      <div className="space-y-5 p-5 text-[12.5px]"><AccountDetails workspace={workspace} role={role} /></div>
    </aside>
  );
}

function AccountDetails({ workspace, role }: { workspace: StaffWorkspace; role: AdminRole }) {
  const qc = useQueryClient();
  // Owner, 30 Nov: Support sees the whole account too; only Admins and the CEO change it.
  const admin = true;
  const canChange = role !== "support";
  const acct = useQuery({ queryKey: ["admin", "account", workspace.id], queryFn: () => adminRequest(`/admin/v1/ops/workspaces/${workspace.id}/account`, staffAccountSchema), enabled: admin });
  const [allActivity, setAllActivity] = useState(false);
  const limit = allActivity ? 100 : 20;
  const feed = useQuery({ queryKey: ["admin", "account-activity", workspace.id, limit], queryFn: () => adminRequest(`/admin/v1/ops/workspaces/${workspace.id}/activity?limit=${limit}`, activityFeedSchema), enabled: admin });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin"] });
  const a = acct.data;
  const plan = a?.plan;
  const used = a ? a.credits.spent30d : 0;
  const pool = a ? used + Math.max(0, a.credits.available) : 0;
  return (
    <>
      {!admin ? (
        <p className="rounded-xl bg-slate-50 p-3 text-slate-600">Plan, credits and activity are open to Admins. Use Customer Access to view an account with the customer's consent.</p>
      ) : acct.isPending ? <LoadingBlock lines={6} /> : acct.isError ? <ErrorState body={errText(acct.error)} onRetry={() => void acct.refetch()} /> : a ? (
        <>
          <Section title="Plan">
            {plan ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900">{plan.name ?? "No plan"}</span>
                <Badge tone={plan.status === "active" ? "emerald" : plan.status === "trialing" ? "cyan" : "amber"}>{plan.status}</Badge>
                {plan.complimentary && <Badge tone="indigo">Complimentary</Badge>}
                <span className="text-xs text-slate-500">{plan.status === "trialing" ? `Trial ends ${fmtWhen(plan.trialEndsAt)}` : plan.periodEnd ? `Until ${fmtWhen(plan.periodEnd)}` : ""}</span>
              </div>
            ) : <p className="text-slate-500">No subscription.</p>}
          </Section>
          <Section title="Credits">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-800 tabular-nums"><span>{fmtNum(used)} used in 30 days</span><span>{fmtNum(a.credits.available)} available{a.credits.reserved ? ` · ${fmtNum(a.credits.reserved)} held` : ""}</span></div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#06b6d4]" style={{ width: `${pool ? Math.round((used / pool) * 100) : 0}%` }} /></div>
            <p className="mt-1 text-[11px] text-slate-500">{fmtNum(a.credits.granted30d)} credits granted in the last 30 days.</p>
          </Section>
          <Section title="Credit history">
            {a.ledger.length === 0 ? <p className="text-slate-500">No credit movements yet.</p> : (
              <ul className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-3 py-1">
                {a.ledger.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 border-b border-slate-100 py-1.5 last:border-b-0">
                    <span className="min-w-0 truncate text-slate-700">{l.note ?? `${l.kind}${l.action ? ` · ${l.action.replace(/_/g, " ")}` : ""}`}{l.byStaff ? " (staff)" : ""}<span className="ml-2 text-[10.5px] text-slate-400">{fmtAgo(l.createdAt)}</span></span>
                    <span className={`shrink-0 font-mono text-[11px] font-bold ${l.amount < 0 ? "text-rose-600" : "text-emerald-700"}`}>{l.amount > 0 ? "+" : ""}{fmtNum(l.amount)} cr</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={`People (${a.members.length})`}>
            <ul className="space-y-1.5">{a.members.map((m) => <li key={m.email} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-2.5"><Avatar src={m.avatarUrl} name={m.name ?? m.email} size="h-7 w-7 text-[10px]" /><span className="min-w-0 flex-1 truncate"><span className="font-semibold text-slate-900">{m.name ?? m.email}</span> <span className="text-slate-500">{m.name ? m.email : ""}</span></span><Badge tone={m.role === "owner" ? "slate" : "cyan"}>{m.role}</Badge></li>)}</ul>
          </Section>
          <AccountHistory h={a.history} />
          <Section title={allActivity ? "All activity (latest 100)" : "Recent activity"}>
            {feed.isPending ? <LoadingBlock lines={3} /> : feed.isError ? <ErrorState body={errText(feed.error)} /> : feed.data.events.length === 0 ? <p className="text-slate-500">No activity recorded.</p> : (
              <>
                <ul className="space-y-1.5">{feed.data.events.map((e) => <li key={e.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-2.5"><span className="min-w-0 truncate text-slate-800">{e.actor?.name ?? "Someone"} {e.text}</span><span className="shrink-0 font-mono text-[10px] text-slate-500">{fmtWhen(e.at)}</span></li>)}</ul>
                {!allActivity && feed.data.events.length >= 20 && <button type="button" onClick={() => setAllActivity(true)} className="btn btn-outline btn-sm mt-2 w-full">Show all activity</button>}
              </>
            )}
          </Section>
          {role === "super_admin" && <Section title="Add credits"><AddCredits workspaceId={workspace.id} role={role} onDone={refresh} /></Section>}
          {canChange && <Section title={a.history.suspended ? "Suspended" : "Suspend account"}><SuspendAccount workspaceId={workspace.id} suspended={a.history.suspended} onDone={refresh} /></Section>}
          {role === "super_admin" && <Section title="Assign plan"><AssignPlan workspaceId={workspace.id} onDone={refresh} /></Section>}
        </>
      ) : null}
    </>
  );
}
