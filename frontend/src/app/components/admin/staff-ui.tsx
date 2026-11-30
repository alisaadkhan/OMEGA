import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { setKeyHandler } from "../../admin/adminApi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, ShieldCheck } from "lucide-react";
import { keyErrorMessage, securityState, stepUp, webauthnSupported } from "../../admin/webauthn";
import { ApiError } from "../../api/http";
import { useToast } from "../../lib/toast";

/** "Needs your security key" errors from the staff API (reason hardware_key_required). */
export const needsKey = (err: unknown) => err instanceof ApiError && err.status === 403 && /security key/i.test(err.message);
export const errText = (err: unknown) => (err instanceof Error ? err.message : undefined);

type StepUpCtx = { confirmed: boolean; required: boolean; hasKey: boolean; busy: boolean; confirm: () => Promise<boolean> };
const Ctx = createContext<StepUpCtx>({ confirmed: false, required: false, hasKey: false, busy: false, confirm: async () => false });
export const useStepUp = () => useContext(Ctx);

/**
 * The session's hardware-key state for the whole console. Admin and Super Admin actions need a key confirmed in this
 * session (it lasts 5 minutes, checked by the server on every admin action); Support never needs one.
 */
export function StepUpProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Re-read every 30 s so the bar shows when the 5-minute confirmation has run out.
  const q = useQuery({ queryKey: ["admin", "security"], queryFn: securityState, staleTime: 30_000, refetchInterval: 30_000 });
  const confirm = useCallback(async () => {
    if (!webauthnSupported()) {
      toast.error("This browser cannot use security keys");
      return false;
    }
    setBusy(true);
    try {
      await stepUp();
      await qc.invalidateQueries({ queryKey: ["admin"] });
      toast.success("Security key confirmed for 5 minutes");
      return true;
    } catch (err) {
      toast.error("Security key not confirmed", keyErrorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, [qc, toast]);
  // Every staff call that the server refuses for want of the key asks here and is retried (adminRequest).
  useEffect(() => {
    setKeyHandler(confirm);
    return () => setKeyHandler(null);
  }, [confirm]);
  const value = { confirmed: q.data?.factors.includes("hwk") ?? false, required: q.data?.hardwareKeyRequired ?? false, hasKey: (q.data?.keys.length ?? 0) > 0, busy, confirm };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Header strip: whether privileged actions are available right now, and the one action that makes them so. */
export function StepUpBar({ onSetUp }: { onSetUp: () => void }) {
  const s = useStepUp();
  if (!s.required) return null;
  if (s.confirmed) {
    return (
      <div className="flex items-center gap-2 border-b border-emerald-100 bg-emerald-50 px-6 py-2 text-xs text-emerald-800" role="status">
        <ShieldCheck className="h-3.5 w-3.5" /> Security key confirmed. Admin actions are available for 5 minutes after each confirmation.
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-amber-100 bg-amber-50 px-6 py-2 text-xs text-amber-900" role="status">
      <KeyRound className="h-3.5 w-3.5" />
      {s.hasKey ? "Admin actions need your security key." : "Admin actions need a security key. Register one first."}
      {s.hasKey ? (
        <button onClick={() => void s.confirm()} disabled={s.busy} className="btn btn-dark btn-sm ml-auto">{s.busy ? "Waiting for key…" : "Confirm with security key"}</button>
      ) : (
        <button onClick={onSetUp} className="btn btn-dark btn-sm ml-auto">Register a security key</button>
      )}
    </div>
  );
}

/**
 * Owner, 30 Nov: buttons work without typing anything. A note is optional; when it is short or empty the action and
 * page are written as the reason, so the audit log always says what was done and where (the API wants 12+ characters).
 */
export function withNote(note: string, action: string): string {
  const n = note.trim();
  if (n.length >= 12) return n;
  return `${action}${n ? `: ${n}` : ""} (staff console)`;
}

/**
 * A small form for an action that needs a written reason (at least 12 characters, as the API requires). The action is
 * only offered as a button until opened, so nothing happens on a single click.
 */
export function ReasonAction({ label, confirmLabel, onSubmit, destructive, disabled, disabledReason }: { label: string; confirmLabel: string; onSubmit: (reason: string) => Promise<unknown>; destructive?: boolean; disabled?: boolean; disabledReason?: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const step = useStepUp();
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} disabled={disabled} title={disabled ? disabledReason : undefined} className={`btn btn-sm ${destructive ? "btn-danger-outline" : "btn-soft"}`}>
        {label}
      </button>
    );
  }
  const ok = true;
  return (
    <form
      className="flex flex-wrap items-center gap-1.5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ok) return;
        setBusy(true);
        try {
          await onSubmit(withNote(reason, label));
          setOpen(false);
          setReason("");
        } catch (err) {
          if (needsKey(err) && (await step.confirm())) {
            try {
              await onSubmit(withNote(reason, label));
              setOpen(false);
              setReason("");
            } catch (again) {
              toast.error(`Couldn't ${label.toLowerCase()}`, errText(again));
            }
          } else if (!needsKey(err)) toast.error(`Couldn't ${label.toLowerCase()}`, errText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} aria-label={`Reason to ${label.toLowerCase()}`} placeholder="Note (optional)" className="w-64 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11.5px] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20" />
      <button type="submit" disabled={!ok || busy} className={`btn btn-sm ${destructive ? "btn-danger" : "btn-primary"}`}>{busy ? "Working…" : confirmLabel}</button>
      <button type="button" onClick={() => setOpen(false)} className="text-[11px] text-slate-500 hover:underline">Cancel</button>
    </form>
  );
}
