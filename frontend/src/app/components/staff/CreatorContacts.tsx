import { useState } from "react";
import { z } from "zod";
import { Check, Plus, X } from "lucide-react";
import { adminRequest } from "../../admin/adminApi";
import { withNote } from "../admin/staff-ui";
import { Badge } from "./kit";
import type { StaffCreator } from "./creatorTypes";

const okSchema = z.looseObject({});
const field = "rounded-xl border border-slate-200 bg-[#f7f9fb] px-3 py-2 text-[13px] text-slate-900 focus:border-cyan-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600/20";
const STATUS: Record<string, { text: string; tone: "emerald" | "rose" | "slate" }> = {
  verified: { text: "Verified", tone: "emerald" },
  invalid: { text: "Wrong", tone: "rose" },
  domain_ok: { text: "Not verified", tone: "slate" },
  unverified: { text: "Not verified", tone: "slate" },
};

/**
 * Contacts in Creator Checks (owner, 29 Nov): mark a contact right or wrong, or add one. Customers who said a contact
 * was wrong put the creator in "Contact reported wrong"; any of these actions takes it out. Every action needs a reason.
 */
export function CreatorContacts({ c, canEdit, busy, run }: { c: StaffCreator; canEdit: boolean; busy: boolean; run: (fn: () => Promise<unknown>, done: string) => Promise<boolean> }) {
  const [kind, setKind] = useState<"email" | "phone">("email");
  const [value, setValue] = useState("");
  const [verified, setVerified] = useState(false);
  const [reason, setReason] = useState("");
  const why = withNote(reason, "Creator contacts");
  const needWhy = false;
  const url = `/admin/v1/catalogue/creators/${c.id}/contacts`;
  const mark = (id: string, status: "verified" | "invalid") =>
    run(() => adminRequest(`${url}/${id}`, okSchema, { method: "PATCH", body: { status, reason: why } }), status === "verified" ? "Marked right" : "Marked wrong").then((ok) => ok && setReason(""));
  const add = () =>
    run(() => adminRequest(url, okSchema, { method: "POST", body: { kind, value: value.trim(), verified, reason: why } }), "Contact added").then((ok) => {
      if (!ok) return;
      setValue("");
      setVerified(false);
      setReason("");
    });

  return (
    <section aria-label="Contacts" className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[13px] font-bold text-slate-900">Contacts</h3>
        {c.contactReportedWrong && <Badge tone="rose" dot>A customer said this is wrong</Badge>}
      </div>
      {c.contacts.length === 0 ? (
        <p className="text-xs text-slate-500">No email or phone yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {c.contacts.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-2 py-1.5 text-xs">
              <span className="w-12 font-semibold capitalize text-slate-600">{k.kind}</span>
              <span className="font-mono text-slate-900">{k.masked}</span>
              <Badge tone={STATUS[k.status]?.tone ?? "slate"}>{STATUS[k.status]?.text ?? k.status}</Badge>
              {canEdit && (
                <span className="ml-auto flex gap-1.5">
                  {k.status !== "verified" && <button type="button" disabled={busy || needWhy} onClick={() => void mark(k.id, "verified")} className="btn btn-soft btn-sm"><Check className="h-3.5 w-3.5" />Right</button>}
                  {k.status !== "invalid" && <button type="button" disabled={busy || needWhy} onClick={() => void mark(k.id, "invalid")} className="btn btn-outline btn-sm"><X className="h-3.5 w-3.5" />Wrong</button>}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && c.status !== "trashed" && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap gap-2">
            <select value={kind} onChange={(e) => setKind(e.target.value as "email" | "phone")} aria-label="Contact type" className={field}>
              <option value="email">Email</option>
              <option value="phone">Phone</option>
            </select>
            <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={254} aria-label="New contact" placeholder={kind === "email" ? "name@example.com" : "0300 1234567"} className={`${field} min-w-0 flex-1`} />
            <label className="flex items-center gap-1.5 text-xs text-slate-700"><input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />Confirmed with the creator</label>
          </div>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} aria-label="Reason for the contact change" placeholder="Note (optional, e.g. Creator replied from this address)" className={`${field} w-full`} />
          <button type="button" disabled={busy || needWhy || value.trim().length < 3} onClick={() => void add()} className="btn btn-primary btn-sm"><Plus className="h-3.5 w-3.5" />Add contact</button>
        </div>
      )}
    </section>
  );
}
