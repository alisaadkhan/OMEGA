import { useState } from "react";
import { CheckCircle2, Copy, ImagePlus, Landmark } from "lucide-react";
import { BANK_PROOF_MAX_BYTES, type BankProof, type BankTransferSubmit, type BillingPlans } from "@mushin/contracts";
import { useSubmitBankTransfer } from "../../api/billing";
import { money } from "../../lib/plans";
import { Alert, Button, Field, Modal, Pill } from "../../ui/kit";

/** MUSHIN's bank account for transfers (owner, 8 Dec). The QR is the bank's own, cropped from the owner's card. */
export const BANK_ACCOUNT = {
  bank: "HBL (Habib Bank Limited)",
  title: "Ali Saad Khan",
  account: "02257900829903",
  iban: "PK32HABB0002257900829903",
  branch: "IBB Mewa Mandi",
  qr: "/pay-hbl-qr.png",
} as const;

export type BankTarget = { kind: "subscription"; planId: NonNullable<BankTransferSubmit["planId"]>; interval: NonNullable<BankTransferSubmit["interval"]> } | { kind: "topup"; packId: string };

/** Shrinks a phone photo to at most 1600 px and re-encodes it as JPEG, so receipts stay small and readable. */
async function shrink(file: File): Promise<{ base64: string; type: "image/jpeg" }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const q of [0.85, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", q));
    if (blob && blob.size <= BANK_PROOF_MAX_BYTES) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { base64: btoa(bin), type: "image/jpeg" };
    }
  }
  throw new Error("This photo is too large. Try a screenshot of the receipt instead.");
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
      <span className="text-ink-soft">{label}</span>
      <button type="button" className="flex items-center gap-1.5 font-semibold tabular-nums text-on hover:text-teal" onClick={() => void navigator.clipboard?.writeText(value).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); })}>
        {value} {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-teal" /> : <Copy className="h-3.5 w-3.5 opacity-50" />}
      </button>
    </div>
  );
}

/** Pay by bank transfer: the account and QR, the amount to send, then a photo of the receipt for our team to check. */
export function BankTransferDialog({ target, plans, onClose }: { target: BankTarget | null; plans: BillingPlans | undefined; onClose: () => void }) {
  const submit = useSubmitBankTransfer();
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const plan = target?.kind === "subscription" ? plans?.plans.find((p) => p.id === target.planId) : undefined;
  const pack = target?.kind === "topup" ? plans?.topupPacks.find((k) => k.id === target.packId) : undefined;
  // The amount shown is the server catalogue's PKR price; the server sets the same amount on the receipt.
  const amount = plan
    ? target?.kind === "subscription" && target.interval === "year"
      ? { amountMinor: plan.display.yearlyPerMonth.amountMinor * 12, currency: plan.display.yearlyPerMonth.currency }
      : plan.display.monthly
    : pack?.display;
  const what = plan ? `${plan.name} plan, ${target?.kind === "subscription" && target.interval === "year" ? "1 year" : "1 month"}` : pack ? `${pack.credits.toLocaleString("en-US")} credits` : "";

  const close = () => {
    setFile(null); setReference(""); setProblem(null); setSent(false); submit.reset();
    onClose();
  };

  async function send() {
    if (!target || !file) return;
    setProblem(null);
    try {
      const img = await shrink(file);
      await submit.mutateAsync({ ...target, imageType: img.type, imageBase64: img.base64, ...(reference.trim() ? { payerReference: reference.trim() } : {}) });
      setSent(true);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not send the receipt. Try again.");
    }
  }

  return (
    <Modal open={target !== null} onClose={close} label="Pay by bank transfer" width="max-w-[760px]">
      <div className="flex flex-col gap-5 p-6 sm:p-8">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-on"><Landmark className="h-6 w-6 text-teal" /> Pay by bank transfer</h2>
          <p className="mt-1 text-[13px] text-ink-soft">Send the amount below to our bank account, then attach a photo or screenshot of the receipt. Our team checks it and turns on your {target?.kind === "topup" ? "credits" : "plan"}, usually within a few hours.</p>
        </div>
        {sent ? (
          <Alert tone="success">Receipt received. We will check it and let you know as soon as your {target?.kind === "topup" ? "credits are added" : "plan is active"}.</Alert>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-[220px_1fr]">
              <img src={BANK_ACCOUNT.qr} alt="HBL QR code for the MUSHIN bank account" width={220} height={256} className="mx-auto w-[220px] rounded-xl bg-white p-2 ring-1 ring-surface-top" />
              <div className="flex flex-col justify-between gap-3">
                <div className="divide-y divide-surface-top rounded-xl px-4 py-2 ring-1 ring-surface-top">
                  <CopyRow label="Bank" value={BANK_ACCOUNT.bank} />
                  <CopyRow label="Account title" value={BANK_ACCOUNT.title} />
                  <CopyRow label="Account number" value={BANK_ACCOUNT.account} />
                  <CopyRow label="IBAN" value={BANK_ACCOUNT.iban} />
                  <CopyRow label="Branch" value={BANK_ACCOUNT.branch} />
                </div>
                {amount && (
                  <div className="rounded-xl bg-cyan-pale/25 px-4 py-3 ring-1 ring-cyan-soft/30">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-teal">Amount to send</div>
                    <div className="text-2xl font-bold tabular-nums text-on">{money(amount)}</div>
                    <div className="text-xs text-ink-soft">{what}</div>
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-surface-top px-4 py-4 text-sm text-ink-soft hover:border-cyan">
                <ImagePlus className="h-5 w-5 text-teal" />
                <span className="flex-1">{file ? <span className="font-semibold text-on">{file.name}</span> : "Attach a photo or screenshot of the receipt"}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
              <Field label="Transaction ID (optional)" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} placeholder="From your bank or wallet app" />
              {(problem ?? submit.error?.message) && <Alert tone="error">{problem ?? submit.error?.message}</Alert>}
            </div>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>{sent ? "Done" : "Cancel"}</Button>
          {!sent && <Button disabled={!file || !amount} loading={submit.isPending} onClick={() => void send()}>Send receipt</Button>}
        </div>
      </div>
    </Modal>
  );
}

/** This account's receipts that still matter: waiting for review, or not accepted (with the reason). */
export function BankTransferStatus({ proofs }: { proofs: BankProof[] }) {
  const shown = proofs.filter((p) => p.status === "pending" || (p.status === "rejected" && Date.now() - new Date(p.createdAt).getTime() < 14 * 86_400_000)).slice(0, 3);
  if (!shown.length) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="bank-transfers">
      {shown.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-low px-4 py-3 text-xs">
          <span className="text-on">
            <span className="font-semibold">Bank transfer · {p.kind === "topup" ? `${p.packCredits?.toLocaleString("en-US") ?? ""} credits` : `${p.planName ?? p.planId} plan`}</span> · {money(p)}
            {p.status === "rejected" && p.decisionNote && <span className="block text-ink-soft">Not accepted: {p.decisionNote}</span>}
          </span>
          <Pill tone={p.status === "pending" ? "amber" : "danger"} dot>{p.status === "pending" ? "Waiting for review" : "Not accepted"}</Pill>
        </div>
      ))}
    </div>
  );
}
