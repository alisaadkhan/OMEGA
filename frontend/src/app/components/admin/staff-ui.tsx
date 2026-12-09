import { useState } from "react";
import { useToast } from "../../lib/toast";

export const errText = (err: unknown) => (err instanceof Error ? err.message : undefined);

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
          toast.error(`Couldn't ${label.toLowerCase()}`, errText(err));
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
