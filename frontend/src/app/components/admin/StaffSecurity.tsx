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

/** Your passkeys (WebAuthn). Admin and Super Admin need one; a TOTP code is never a substitute (DOC-029). */
export function StaffSecurity() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const step = useStepUp();
  const q = useQuery({ queryKey: ["admin", "security"], queryFn: securityState });
  const [nickname, setNickname] = useState("Passkey");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const supported = webauthnSupported();
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "security"] });

  async function add() {
    setBusy(true);
    try {
      await registerKey(nickname.trim() || "Passkey", password);
      toast.success("Passkey added");
    } catch (err) {
      if (needsKey(err)) toast.error("Confirm with one of your passkeys first, then add the new one.");
      else if (errText(err).includes("password")) toast.error("Password not accepted", errText(err));
      else toast.error("The passkey was not added", keyErrorMessage(err));
    } finally {
      setBusy(false);
      setPassword("");
      void refresh();
    }
  }

  async function remove(id: string, name: string) {
    if (!(await confirm({ title: `Remove ${name}?`, body: "You will no longer be able to confirm admin actions with it.", confirmLabel: "Remove key", destructive: true }))) return;
    try {
      await adminRequest(`/admin/v1/security/keys/${id}`, z.null(), { method: "DELETE" }); // 204: no body
      toast.success("Passkey removed");
    } catch (err) {
      toast.error("The key was not removed", errText(err));
    } finally {
      void refresh();
    }
  }

  // Owner design (25 Nov): the key sits beside the password, as a "Passkey" panel.
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-cyan-700"><Fingerprint className="h-5 w-5" /></span>
          <div><h3 className="text-[14.5px] font-bold text-slate-900">Passkey</h3><p className="mt-0.5 text-[11.5px] text-slate-500">WebAuthn{q.data ? ` · ${q.data.keys.length} key${q.data.keys.length === 1 ? "" : "s"}` : ""}</p></div>
        </div>
        {step.required && <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${step.confirmed ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}><span className={`h-1.5 w-1.5 rounded-full ${step.confirmed ? "bg-emerald-500" : "bg-amber-500"}`} />{step.confirmed ? "Key confirmed" : "Not confirmed"}</span>}
      </div>
      {!supported && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This browser does not support passkeys. Use a current Chrome, Edge, Firefox or Safari.</p>}
      {q.isPending ? <div className="mt-4"><LoadingBlock lines={2} /></div> : q.isError ? <ErrorState body={errText(q.error)} onRetry={() => void q.refetch()} /> : (
        <>
          <p className="mt-3 text-[12.5px] text-slate-600">
            {q.data.hardwareKeyRequired ? "Admin actions need your key confirmed in this session; it stays confirmed for 5 minutes." : "Your role does not need a passkey."}
          </p>
          {q.data.keys.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {q.data.keys.map((k) => (
                <li key={k.id} className="flex items-center gap-3 px-3 py-2.5 text-xs">
                  <KeyRound className="h-4 w-4 text-slate-500" />
                  <div className="min-w-0 flex-1"><div className="truncate font-semibold text-slate-900">{k.nickname}</div><div className="text-slate-500">Added {when(k.createdAt)} · last used {when(k.lastUsedAt)}</div></div>
                  <button type="button" onClick={() => void remove(k.id, k.nickname)} disabled={!step.confirmed || q.data.keys.length === 1} title={q.data.keys.length === 1 ? "Add another key before removing your last one" : !step.confirmed ? "Confirm with a passkey first" : undefined} className="text-[11.5px] font-semibold text-rose-600 hover:underline disabled:text-slate-400 disabled:no-underline">Remove</button>
                </li>
              ))}
            </ul>
          )}
          {q.data.hardwareKeyRequired && (
            <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
              {/* Owner, 9 Dec (like Discord): the current password, then Windows Hello, Touch ID, Face ID or a phone. */}
              <label className="block space-y-1.5 text-xs font-bold text-slate-700">Name for the new passkey<input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={60} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] font-medium text-slate-900" /></label>
              <label className="block space-y-1.5 text-xs font-bold text-slate-700">Your current password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" maxLength={200} className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] font-medium text-slate-900" /></label>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" disabled={busy || !supported || !password || (q.data.keys.length > 0 && !step.confirmed)} title={q.data.keys.length > 0 && !step.confirmed ? "Confirm with one of your passkeys first" : undefined} className="rounded-xl bg-[#06B6D4] px-4 py-2 text-[12.5px] font-semibold text-[#0A0F24] hover:bg-cyan-400 disabled:opacity-50">{busy ? "Follow your device's prompt…" : "Add passkey"}</button>
                {q.data.keys.length > 0 && <button type="button" onClick={() => void step.confirm()} disabled={step.busy || step.confirmed} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"><KeyRound className="h-4 w-4" />{step.busy ? "Touch your key…" : step.confirmed ? "Key confirmed" : "Confirm key"}</button>}
              </div>
              {q.data.keys.length > 0 && !step.confirmed && <p className="text-[11px] text-slate-500">You already have a passkey: confirm with it first, then add another.</p>}
              <p className="text-[11px] text-slate-500">After your password, your device asks for Windows Hello, Touch ID, Face ID or your phone (scan the QR code).</p>
            </form>
          )}
        </>
      )}
    </div>
  );
}
