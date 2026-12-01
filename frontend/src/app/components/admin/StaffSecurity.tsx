import { useState } from "react";
import { z } from "zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fingerprint, KeyRound } from "lucide-react";
import { adminRequest } from "../../admin/adminApi";
import { keyErrorMessage, registerKey, securityState, webauthnSupported } from "../../admin/webauthn";
import { useConfirm, useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { errText, needsKey, useStepUp } from "./staff-ui";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "never");

/** Your security keys (WebAuthn). Admin and Super Admin need one; a TOTP code is never a substitute (DOC-029). */
export function StaffSecurity() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const step = useStepUp();
  const q = useQuery({ queryKey: ["admin", "security"], queryFn: securityState });
  const [nickname, setNickname] = useState("Security key");
  const [enrolmentCode, setEnrolmentCode] = useState("");
  const [busy, setBusy] = useState(false);
  const supported = webauthnSupported();
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "security"] });

  async function add() {
    setBusy(true);
    try {
      await registerKey(nickname.trim() || "Security key", enrolmentCode.trim() || undefined);
      setEnrolmentCode("");
      toast.success("Security key registered");
    } catch (err) {
      if (needsKey(err)) toast.error("Confirm with an existing security key first, then add the new one.");
      else if (errText(err).includes("enrolment code")) toast.error("Enrolment code not accepted", errText(err));
      else toast.error("The key was not registered", keyErrorMessage(err));
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  async function remove(id: string, name: string) {
    if (!(await confirm({ title: `Remove ${name}?`, body: "You will no longer be able to confirm admin actions with it.", confirmLabel: "Remove key", destructive: true }))) return;
    try {
      await adminRequest(`/admin/v1/security/keys/${id}`, z.null(), { method: "DELETE" }); // 204: no body
      toast.success("Security key removed");
    } catch (err) {
      toast.error("The key was not removed", errText(err));
    } finally {
      void refresh();
    }
  }

  // Owner design (25 Nov): the key sits beside the password, as a "Hardware security key" panel.
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-cyan-700"><Fingerprint className="h-5 w-5" /></span>
          <div><h3 className="text-[14.5px] font-bold text-slate-900">Hardware security key</h3><p className="mt-0.5 text-[11.5px] text-slate-500">WebAuthn{q.data ? ` · ${q.data.keys.length} key${q.data.keys.length === 1 ? "" : "s"}` : ""}</p></div>
        </div>
        {step.required && <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${step.confirmed ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}><span className={`h-1.5 w-1.5 rounded-full ${step.confirmed ? "bg-emerald-500" : "bg-amber-500"}`} />{step.confirmed ? "Key confirmed" : "Not confirmed"}</span>}
      </div>
      {!supported && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This browser does not support security keys. Use a current Chrome, Edge, Firefox or Safari.</p>}
      {q.isPending ? <div className="mt-4"><LoadingBlock lines={2} /></div> : q.isError ? <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /> : (
        <>
          <p className="mt-3 text-[12.5px] text-slate-600">
            {q.data.hardwareKeyRequired ? "Admin actions need your key confirmed in this session; it stays confirmed for 5 minutes." : "Your role does not need a security key."}
          </p>
          {q.data.keys.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {q.data.keys.map((k) => (
                <li key={k.id} className="flex items-center gap-3 px-3 py-2.5 text-xs">
                  <KeyRound className="h-4 w-4 text-slate-500" />
                  <div className="min-w-0 flex-1"><div className="truncate font-semibold text-slate-900">{k.nickname}</div><div className="text-slate-500">Added {when(k.createdAt)} · last used {when(k.lastUsedAt)}</div></div>
                  <button type="button" onClick={() => void remove(k.id, k.nickname)} disabled={!step.confirmed || q.data.keys.length === 1} title={q.data.keys.length === 1 ? "Add another key before removing your last one" : !step.confirmed ? "Confirm with a security key first" : undefined} className="text-[11.5px] font-semibold text-rose-600 hover:underline disabled:text-slate-400 disabled:no-underline">Remove</button>
                </li>
              ))}
            </ul>
          )}
          {q.data.hardwareKeyRequired && (
            <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
              {q.data.keys.length === 0 && (
                // Audit SEC-07: the first key needs the one-time code handed over with the account (never sent by the app).
                <label className="block space-y-1.5 text-xs font-bold text-slate-700">One-time enrolment code<input value={enrolmentCode} onChange={(e) => setEnrolmentCode(e.target.value)} required autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" maxLength={64} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-[13px] font-medium text-slate-900" /></label>
              )}
              <label className="block space-y-1.5 text-xs font-bold text-slate-700">Name for a new key<input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={60} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] font-medium text-slate-900" /></label>
              <div className="flex flex-wrap items-center gap-2">
                {q.data.keys.length > 0 && <button type="button" onClick={() => void step.confirm()} disabled={step.busy || step.confirmed} className="inline-flex items-center gap-1.5 rounded-xl bg-[#06B6D4] px-4 py-2 text-[12.5px] font-semibold text-[#0A0F24] hover:bg-cyan-400 disabled:opacity-60"><KeyRound className="h-4 w-4" />{step.busy ? "Touch your key…" : step.confirmed ? "Key confirmed" : "Confirm key"}</button>}
                <button type="submit" disabled={busy || !supported || (q.data.keys.length > 0 && !step.confirmed)} title={q.data.keys.length > 0 && !step.confirmed ? "Confirm with an existing key first" : undefined} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">{busy ? "Touch your key…" : "Add security key"}</button>
              </div>
              {q.data.keys.length > 0 && !step.confirmed && <p className="text-[11px] text-slate-500">Adding another key needs one of your keys first.</p>}
              {q.data.keys.length === 0 && <p className="text-[11px] text-slate-500">Your first key needs the one-time enrolment code you were given with your account. A Super Admin can issue a new one if it expired.</p>}
            </form>
          )}
        </>
      )}
    </div>
  );
}
