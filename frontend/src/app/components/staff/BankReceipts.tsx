import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { z } from "zod";
import { staffBankProofListSchema, type StaffBankProof } from "@mushin/contracts";
import { adminBlobUrl, adminRequest } from "../../admin/adminApi";
import { Badge, Card, CardTitle, DataTable, Drawer, Empty, Pills, errText, fmtNum, fmtWhen } from "./kit";

type Filter = "pending" | "approved" | "rejected" | "all";
const money = (minor: number, currency: string) => `${currency === "PKR" ? "Rs." : currency} ${fmtNum(Math.round(minor / 100))}`;
const what = (p: StaffBankProof) => (p.kind === "topup" ? `${fmtNum(p.packCredits ?? 0)} credits` : `${p.planName ?? p.planId} · ${p.interval === "year" ? "1 year" : "1 month"}`);
const TONE = { pending: "amber", approved: "emerald", rejected: "rose" } as const;

function ReceiptDrawer({ p, canDecide, onClose }: { p: StaffBankProof; canDecide: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [img, setImg] = useState<string | null>(null);
  const [imgError, setImgError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let url: string | null = null;
    adminBlobUrl(`/admin/v1/ops/bank-transfers/${p.id}/image`).then((u) => { url = u; setImg(u); }, (e: unknown) => setImgError(errText(e) ?? "Could not load the receipt."));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [p.id]);
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      adminRequest(`/admin/v1/ops/bank-transfers/${p.id}/decision`, z.object({ status: z.string() }), { method: "POST", body: { decision, ...(note.trim() ? { note: note.trim() } : {}) } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      onClose();
    },
  });
  return (
    <Drawer eyebrow="Bank transfer receipt" title={p.workspaceName} sub={`Sent ${fmtWhen(p.createdAt)}`} onClose={onClose}>
      <dl className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
        {[
          ["Sent by", `${p.submittedByName ?? "Unknown"}${p.submittedByEmail ? ` (${p.submittedByEmail})` : ""}`],
          ["For", what(p)],
          ["Amount expected", money(p.amountMinor, p.currency)],
          ["Transaction ID", p.payerReference ?? "Not given"],
          ["Status", p.status],
          ...(p.decidedAt ? [["Decided", `${fmtWhen(p.decidedAt)}${p.decidedByName ? ` by ${p.decidedByName}` : ""}`]] : []),
          ...(p.decisionNote ? [["Note", p.decisionNote]] : []),
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="break-all text-right font-semibold text-slate-900">{v}</dd></div>
        ))}
      </dl>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
        {img ? <a href={img} target="_blank" rel="noreferrer"><img src={img} alt="Receipt the customer sent" className="max-h-[520px] w-full object-contain" /></a> : <p className="p-6 text-center text-xs text-slate-500">{imgError ?? "Loading the receipt…"}</p>}
      </div>
      <p className="text-xs text-slate-500">Check the amount, the account it was sent to (Ali Saad Khan, HBL 02257900829903) and the date before approving. Approving turns on the {p.kind === "topup" ? "credits" : "plan"} at once and records the payment.</p>
      {p.status === "pending" && (canDecide ? (
        <div className="space-y-3">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Note (required to reject; the customer sees it)" className="w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-cyan-500" />
          {decide.error && <p className="text-xs font-semibold text-rose-700">{errText(decide.error)}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={decide.isPending || note.trim().length < 5} onClick={() => decide.mutate("reject")} className="rounded-xl border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-40">Reject</button>
            <button type="button" disabled={decide.isPending} onClick={() => decide.mutate("approve")} className="rounded-xl bg-[#00687a] px-4 py-2 text-sm font-bold text-white hover:bg-[#004e5c] disabled:opacity-40">Approve and grant</button>
          </div>
        </div>
      ) : <p className="text-xs font-semibold text-slate-500">Only the CEO approves or rejects receipts.</p>)}
    </Drawer>
  );
}

/** Bank transfer receipts (owner, 8 Dec): who sent what, the photo, and approve (grants it) or reject (with a reason). */
export function BankReceipts({ canDecide }: { canDecide: boolean }) {
  const [filter, setFilter] = useState<Filter>("pending");
  const [open, setOpen] = useState<StaffBankProof | null>(null);
  const q = useQuery({ queryKey: ["admin", "bank-transfers", filter], queryFn: () => adminRequest(`/admin/v1/ops/bank-transfers?status=${filter}`, staffBankProofListSchema), refetchInterval: 60_000 });
  const proofs = q.data?.proofs ?? [];
  return (
    <Card label="Bank transfer receipts">
      <CardTitle title="Bank transfer receipts" sub="Customers who paid by bank transfer and sent a photo of the receipt." right={<Pills<Filter> label="Receipt status" value={filter} onChange={setFilter} options={[{ id: "pending", label: "Waiting" }, { id: "approved", label: "Approved" }, { id: "rejected", label: "Rejected" }, { id: "all", label: "All" }]} />} />
      {q.isError ? <p className="p-4 text-sm text-rose-700">{errText(q.error)}</p> : proofs.length === 0 ? (
        <Empty title={filter === "pending" ? "No receipts waiting" : "No receipts"} body="New receipts appear here and in the bell, and are emailed to Admins." />
      ) : (
        <DataTable head={["Account", "Sent by", "For", "Amount", "Sent", "Status"]} minWidth={760}>
          {proofs.map((p) => (
            <tr key={p.id} onClick={() => setOpen(p)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
              <td className="px-4 py-3 font-semibold text-slate-900"><span className="inline-flex items-center gap-2"><Landmark className="h-4 w-4 text-[#00687a]" />{p.workspaceName}</span></td>
              <td className="px-4 py-3 text-slate-600">{p.submittedByName ?? "Unknown"}<span className="block text-[11px] text-slate-500">{p.submittedByEmail}</span></td>
              <td className="px-4 py-3">{what(p)}</td>
              <td className="px-4 py-3 font-semibold tabular-nums">{money(p.amountMinor, p.currency)}</td>
              <td className="px-4 py-3 text-slate-500">{fmtWhen(p.createdAt)}</td>
              <td className="px-4 py-3"><Badge tone={TONE[p.status]} dot>{p.status === "pending" ? "Waiting" : p.status === "approved" ? "Approved" : "Rejected"}</Badge></td>
            </tr>
          ))}
        </DataTable>
      )}
      {open && <ReceiptDrawer p={open} canDecide={canDecide} onClose={() => setOpen(null)} />}
    </Card>
  );
}
