import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Archive, Pencil, Plus, Save, Send } from "lucide-react";
import { creatorRateInputV2Schema, creatorRateListSchema, inboxDetailSchema, inboxListSchema, inboxReplyInputSchema, rateCataloguePreviewSchema, rateCatalogueSendInputSchema, rateCatalogueSendResultSchema, rateInquiryListSchema, rateQuestionPreviewSchema, rateQuestionSendInputSchema, type CreatorRate, type InboxMetadata, type RateInquiry } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { readRatePrices } from "../../lib/rate-price";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Badge, Card, DataTable, Empty, Kpi, PageHeader, Pills, errText, fmtNum, fmtWhen } from "./kit";

type Filter = "not_sent" | "sent" | "replied" | "priced" | "failed" | "all";
type CataloguePreview = z.infer<typeof rateCataloguePreviewSchema>["previews"];
const DEFAULT_RATE_SUBJECT = "Quick question: your rate for one video";
const DEFAULT_RATE_MESSAGE = "Hi {{name}},\n\nMUSHIN helps brands in Pakistan find creators to work with. Your {{platform}} profile (@{{handle}}) is listed on MUSHIN.\n\nWhat is your usual price for one video? Please reply with your rate and currency. We will show it on your MUSHIN profile so brands know before they contact you.";

const STATUS: Record<RateInquiry["status"], { label: string; tone: "slate" | "amber" | "rose" | "cyan" | "emerald" }> = {
  not_sent: { label: "Not Sent", tone: "amber" },
  sending: { label: "Sending", tone: "amber" },
  sent: { label: "Asked", tone: "slate" },
  failed: { label: "Not sent", tone: "rose" },
  replied: { label: "Replied", tone: "cyan" },
  priced: { label: "Price set", tone: "emerald" },
};

function RateComposer({ creatorId }: { creatorId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const rates = useQuery({ queryKey: ["admin", "creator-rates", creatorId], queryFn: () => adminRequest(`/admin/v1/catalogue/creators/${creatorId}/rates`, creatorRateListSchema), enabled: open });
  const [editing, setEditing] = useState<CreatorRate | null>(null);
  const [service, setService] = useState("Short");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("PKR");
  const [deliverables, setDeliverables] = useState("");
  const [terms, setTerms] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [publicationStatus, setPublicationStatus] = useState<"draft" | "published" | "archived">("draft");
  const [saving, setSaving] = useState(false);
  const begin = (rate?: CreatorRate) => {
    setEditing(rate ?? null); setService(rate?.service ?? "Short"); setAmount(rate ? (rate.amountLabel ?? String(rate.amount)) : "");
    setCurrency(rate?.currency ?? "PKR"); setDeliverables(rate?.deliverables ?? ""); setTerms(rate?.terms ?? "");
    setInternalNotes(""); setPublicationStatus(rate?.publicationStatus ?? "draft"); setOpen(true);
  };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const displayAmount = amount.trim();
    const firstNumber = displayAmount.match(/\d+(?:[,.]\d+)?/)?.[0]?.replace(/,/g, "") ?? "0";
    const shorthand = displayAmount.match(/\d+(?:[,.]\d+)?\s*([kKmM])\b/)?.[1]?.toLowerCase();
    const numericAmount = Number(firstNumber) * (shorthand === "k" ? 1000 : shorthand === "m" ? 1_000_000 : 1);
    const parsed = creatorRateInputV2Schema.safeParse({ id: editing?.id ?? null, origin: "admin", service, amount: numericAmount, amountLabel: displayAmount, currency,
      deliverables, terms, internalNotes: internalNotes || null, publicationStatus, inquiryId: editing?.inquiryId ?? null });
    if (!parsed.success) { toast.error("Check the rate details", parsed.error.issues[0]?.message); return; }
    setSaving(true);
    try {
      await adminRequest(`/admin/v1/catalogue/creators/${creatorId}/rates`, z.object({ saved: z.literal(true) }), { method: "PUT", body: parsed.data });
      toast.success(`${publicationStatus === "published" ? "Published" : "Saved"} ${service} rate`);
      setOpen(false); await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (err) {
      toast.error("Couldn't save the rate", errText(err));
    } finally {
      setSaving(false);
    }
  }
  async function archive(rate: CreatorRate) {
    setSaving(true);
    try {
      await adminRequest(`/admin/v1/catalogue/creators/${creatorId}/rates`, z.object({ saved: z.literal(true) }), { method: "PUT", body: {
        id: rate.id, origin: "admin", service: rate.service, amount: rate.amount, currency: rate.currency,
        deliverables: rate.deliverables, terms: rate.terms, internalNotes: null, publicationStatus: "archived", inquiryId: rate.inquiryId,
      } });
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (err) { toast.error("Couldn't archive the rate", errText(err)); }
    finally { setSaving(false); }
  }
  return (
    <div className="space-y-2">
      {rates.data?.rates.filter((r) => r.publicationStatus !== "archived").map((r) => <div key={r.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-100 bg-white p-2.5">
        <div className="min-w-0"><p className="text-xs font-semibold text-slate-800">{r.service} · {r.currency} {r.amountLabel ?? r.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} <span className="font-normal text-slate-500">· {r.publicationStatus}</span></p>{r.deliverables && <p className="mt-1 text-[11px] text-slate-600">{r.deliverables}</p>}{r.terms && <p className="mt-1 text-[11px] text-slate-500">Terms: {r.terms}</p>}</div>
        <span className="flex gap-2"><button type="button" onClick={() => begin(r)} className="text-[11px] font-semibold text-cyan-800"><Pencil className="mr-1 inline h-3 w-3" />Edit</button><button type="button" disabled={saving} onClick={() => void archive(r)} className="text-[11px] font-semibold text-rose-700"><Archive className="mr-1 inline h-3 w-3" />Archive</button></span>
      </div>)}
      {rates.isLoading && <p className="text-xs text-slate-500">Loading rates…</p>}{rates.isError && <p role="alert" className="text-xs text-rose-700">{errText(rates.error)}</p>}
      {!open && <button type="button" onClick={() => begin()} className="btn btn-secondary btn-sm"><Plus className="h-3.5 w-3.5" />Add / Edit Rates &amp; Details</button>}
      {open && <form className="grid gap-2 rounded-lg border border-cyan-200 bg-cyan-50/40 p-3 sm:grid-cols-2" onSubmit={(e) => void save(e)}>
        <label className="text-[11px] font-semibold">Service / tier<input value={service} onChange={(e) => setService(e.target.value)} maxLength={100} placeholder="Short, Long, Dedicated…" className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
        <label className="text-[11px] font-semibold">Amount / range<input value={amount} onChange={(e) => setAmount(e.target.value)} maxLength={200} placeholder="100000 - 250000, 100k–250k, or custom text" className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
        <label className="text-[11px] font-semibold">Currency<input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0, 3))} maxLength={3} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
        <label className="text-[11px] font-semibold">Visibility<select value={publicationStatus} onChange={(e) => setPublicationStatus(e.target.value as typeof publicationStatus)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"><option value="draft">Draft</option><option value="published">Published</option></select></label>
        <label className="text-[11px] font-semibold sm:col-span-2">Deliverables / explanation<textarea value={deliverables} onChange={(e) => setDeliverables(e.target.value)} rows={2} maxLength={4000} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
        <label className="text-[11px] font-semibold sm:col-span-2">Terms<textarea value={terms} onChange={(e) => setTerms(e.target.value)} rows={2} maxLength={4000} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
        <label className="text-[11px] font-semibold sm:col-span-2">Private admin notes<textarea value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} rows={2} maxLength={4000} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setOpen(false)} className="btn btn-secondary btn-sm">Cancel</button><button type="submit" disabled={saving || !amount || !service.trim()} className="btn btn-primary btn-sm"><Save className="h-3.5 w-3.5" />{saving ? "Saving…" : "Save rate"}</button></div>
      </form>}
    </div>
  );
}

function RateThreadMessage({ message, canReply, onUpdated }: { message: InboxMetadata; canReply: boolean; onUpdated: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const detail = useQuery({ queryKey: ["admin", "inbox-message", message.id], queryFn: () => adminRequest(`/admin/v1/inbox/${message.id}`, inboxDetailSchema), enabled: open });
  async function sendReply(e: React.FormEvent) {
    e.preventDefault(); const parsed = inboxReplyInputSchema.safeParse({ message: text });
    if (!parsed.success) { toast.error("Write a reply first"); return; }
    setSending(true);
    try { await adminRequest(`/admin/v1/inbox/${message.id}/reply`, z.object({ sent: z.literal(true) }), { method: "POST", body: parsed.data }); setText(""); toast.success("Reply sent"); onUpdated(); }
    catch (err) { toast.error("Couldn't send the reply", errText(err)); }
    finally { setSending(false); }
  }
  const content = detail.data?.message;
  return <div className="rounded-lg border border-slate-200 p-2.5"><div className="flex items-center justify-between gap-2 text-[11px]"><span className="font-semibold">{message.direction === "in" ? "Creator" : "MUSHIN"} · {fmtWhen(message.receivedAt)} · {message.kind.replace(/_/g, " ")}</span><button type="button" onClick={() => setOpen((v) => !v)} className="font-semibold text-cyan-800 underline">{open ? "Close" : "View message"}</button></div>
    {open && (detail.isLoading ? <p className="mt-2 text-xs text-slate-500">Loading thread…</p> : detail.isError ? <p className="mt-2 text-xs text-rose-700">{errText(detail.error)}</p> : content && <><p className="mt-2 text-xs font-semibold">{content.subject}</p><p className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-700">{content.body}</p>{content.direction === "in" && canReply && <form onSubmit={(e) => void sendReply(e)} className="mt-2 space-y-2"><textarea aria-label="Reply to creator" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={5000} className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs" placeholder="Write a direct email reply…" /><div className="text-right"><button type="submit" disabled={sending || !text.trim()} className="btn btn-primary btn-sm">{sending ? "Sending…" : "Send reply"}</button></div></form>}</>)}
  </div>;
}

function RateReplyThread({ q, canReadContent, canReply }: { q: RateInquiry; canReadContent: boolean; canReply: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const inbox = useQuery({ queryKey: ["admin", "inbox"], queryFn: () => adminRequest("/admin/v1/inbox", inboxListSchema), enabled: open && canReadContent, refetchInterval: 60_000 });
  const messages = (inbox.data?.messages ?? []).filter((m) => m.creatorId === q.creatorId && m.kind !== "other");
  return <div className="space-y-2"><button type="button" disabled={!canReadContent} onClick={() => setOpen((v) => !v)} className="text-xs font-semibold text-cyan-800 underline disabled:text-slate-400">{!canReadContent ? "CEO inbox access required" : open ? "Close email thread" : "Reply / view email thread"}</button>
    {open && (inbox.isLoading ? <p className="text-xs text-slate-500">Loading messages…</p> : inbox.isError ? <p role="alert" className="text-xs text-rose-700">{errText(inbox.error)}</p> : messages.length ? messages.map((m) => <RateThreadMessage key={m.id} message={m} canReply={canReply} onUpdated={() => { void qc.invalidateQueries({ queryKey: ["admin", "inbox"] }); void qc.invalidateQueries({ queryKey: ["admin", "rate-questions"] }); }} />) : <p className="text-xs text-slate-500">No email thread messages are available for this creator.</p>)}
  </div>;
}

/** A price read from the creator's reply, published as their one-video rate (it then shows in search). */
const publishReplyPrice = (q: RateInquiry, pkr: number) => adminRequest(`/admin/v1/catalogue/creators/${q.creatorId}/rates`, z.object({ saved: z.literal(true) }), { method: "PUT", body: creatorRateInputV2Schema.parse({
  origin: "creator", service: "Video", amount: pkr, amountLabel: null, currency: "PKR", deliverables: "", terms: "", internalNotes: null, publicationStatus: "published", inquiryId: q.inquiryId,
}) });
/** Replies still waiting for a price that hold exactly one clear price (owner, 30 Dec). */
const clearReplyPrice = (q: RateInquiry) => (q.status === "replied" && q.reply && q.inquiryId && q.publishedRateCount === 0 ? readRatePrices(q.reply).pkr : null);

function ReplyPrice({ q }: { q: RateInquiry }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (q.status !== "replied" || !q.reply || !q.inquiryId || q.publishedRateCount > 0) return null;
  const { amounts, pkr } = readRatePrices(q.reply);
  if (!amounts.length) return <p className="text-[11px] text-slate-500">No price found in this reply. Add it with Add rate.</p>;
  if (pkr === null) return <p className="text-[11px] text-amber-800">Several prices in this reply ({amounts.map((a) => `Rs ${a.toLocaleString("en-PK")}`).join(", ")}). Add the right one with Add rate.</p>;
  async function publish(amount: number) {
    setBusy(true);
    try { await publishReplyPrice(q, amount); toast.success(`Published Rs ${amount.toLocaleString("en-PK")} for ${q.name}`); await qc.invalidateQueries({ queryKey: ["admin"] }); }
    catch (err) { toast.error("Couldn't publish the price", errText(err)); }
    finally { setBusy(false); }
  }
  return <div className="flex flex-wrap items-center gap-2 rounded-lg bg-cyan-50 px-2 py-1.5"><span className="text-[11px] font-semibold text-cyan-900 tabular-nums">Price in reply: Rs {pkr.toLocaleString("en-PK")} per video</span>
    <button type="button" disabled={busy} onClick={() => void publish(pkr)} className="btn btn-primary btn-sm">{busy ? "Publishing…" : "Publish to search"}</button></div>;
}

function RateRow({ q, canReadReplies, canReadContent, canReply, selected, onSelect }: { q: RateInquiry; canReadReplies: boolean; canReadContent: boolean; canReply: boolean; selected: boolean; onSelect: (checked: boolean) => void }) {
  return <tr className="align-top border-t border-slate-100"><td className="px-3 py-3"><input aria-label={`Select ${q.name}`} type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} /></td><td className="px-3 py-3"><div className="font-semibold text-slate-900">{q.name}</div><div className="text-[11px] text-slate-500">{q.handle ? `@${q.handle.replace(/^@/, "")}` : ""}{q.platform ? ` · ${q.platform}` : ""}</div></td>
    <td className="px-3 py-3"><Badge tone={STATUS[q.status].tone}>{STATUS[q.status].label}</Badge>{q.sentAt && <div className="mt-1 text-[10px] text-slate-500">{fmtWhen(q.sentAt)}</div>}{q.lastRateEmailSent && <div className="mt-1 text-[10px] text-slate-500">Last emailed {fmtWhen(q.lastRateEmailSent)}</div>}</td>
    <td className="max-w-[26rem] space-y-2 px-3 py-3 text-xs text-slate-700">{q.reply ? <p className="whitespace-pre-wrap break-words">{q.reply}</p> : q.hasReply ? <span className="text-slate-500">Reply received · content restricted to the designated CEO account</span> : <span className="text-slate-400">{q.status === "not_sent" ? "No inquiry sent yet" : "Waiting for a reply"}</span>}<ReplyPrice q={q} /><RateReplyThread q={q} canReadContent={canReadContent} canReply={canReply} /></td>
    <td className="min-w-[20rem] px-3 py-3"><p className="mb-2 text-[10px] text-slate-500">{q.publishedRateCount ? `${q.publishedRateCount} published rate${q.publishedRateCount === 1 ? "" : "s"}` : "No published price"}{q.draftRateCount ? ` · ${q.draftRateCount} draft` : ""}</p><RateComposer creatorId={q.creatorId} />{!canReadReplies && q.hasReply && <p className="mt-1 text-[10px] text-slate-500">Creator-submitted rates require CEO access.</p>}</td></tr>;
}

/**
 * Rate Questions (owner, 10 Dec): MUSHIN asks every creator with an email, once, their price for one video. Replies
 * arrive here (read from the reply mailbox); staff type the price, which shows on the creator's profile.
 */
export function RateQuestionsPage({ canReply }: { canReply: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("not_sent");
  const [selected, setSelected] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [questionModal, setQuestionModal] = useState(false);
  const [subject, setSubject] = useState(DEFAULT_RATE_SUBJECT);
  const [messageTemplate, setMessageTemplate] = useState(DEFAULT_RATE_MESSAGE);
  const [includeRecent, setIncludeRecent] = useState(false);
  const [includeAlreadyAsked, setIncludeAlreadyAsked] = useState(false);
  const [questionPreview, setQuestionPreview] = useState<z.infer<typeof rateQuestionPreviewSchema> | null>(null);
  const [cataloguePreview, setCataloguePreview] = useState<CataloguePreview | null>(null);
  const [bulk, setBulk] = useState<{ q: RateInquiry; pkr: number }[] | null>(null);
  const list = useQuery({ queryKey: ["admin", "rate-questions"], queryFn: () => adminRequest("/admin/v1/catalogue/rate-questions", rateInquiryListSchema), refetchInterval: 60_000 });
  const all = list.data?.inquiries ?? [];
  const byId = new Map(all.map((q) => [q.creatorId, q]));
  const selectedUnpriced = selected.filter((id) => (byId.get(id)?.publishedRateCount ?? 0) === 0);
  const selectedWithRates = selected.filter((id) => (byId.get(id)?.publishedRateCount ?? 0) > 0);
  const askInput = () => rateQuestionSendInputSchema.parse({ creatorIds: selectedUnpriced, subject, messageTemplate, includeRecentlyEmailed: includeRecent, includeAlreadyAsked });

  async function previewQuestions() {
    setRunning(true);
    try {
      setQuestionPreview(await adminRequest("/admin/v1/catalogue/rate-questions/preview-selected", rateQuestionPreviewSchema, { method: "POST", body: askInput() }));
    } catch (err) { toast.error("Couldn't prepare the rate inquiry preview", errText(err)); }
    finally { setRunning(false); }
  }
  async function sendSelectedQuestions() {
    if (!questionPreview?.recipients.length || !window.confirm(`Send the previewed rate inquiry to ${questionPreview.recipients.length} selected creator${questionPreview.recipients.length === 1 ? "" : "s"}?`)) return;
    setRunning(true);
    try {
      const result = await adminRequest("/admin/v1/catalogue/rate-questions/send-selected", z.object({ sent: z.number().int(), failed: z.number().int(), skippedRecentlyEmailed: z.number().int(), skippedIneligible: z.number().int() }), { method: "POST", body: askInput() });
      toast.success(`Sent ${fmtNum(result.sent)} rate questions`, result.failed || result.skippedRecentlyEmailed || result.skippedIneligible ? `${result.failed} failed; ${result.skippedRecentlyEmailed} recent emails skipped; ${result.skippedIneligible} no longer eligible.` : undefined);
      setQuestionModal(false); setQuestionPreview(null); setSelected([]);
    } catch (err) { toast.error("Sending stopped", errText(err)); }
    finally { setRunning(false); await qc.invalidateQueries({ queryKey: ["admin", "rate-questions"] }); }
  }
  async function previewCatalogue() {
    setRunning(true);
    try {
      const result = await adminRequest("/admin/v1/catalogue/rates/preview", rateCataloguePreviewSchema, { method: "POST", body: { creatorIds: selectedWithRates } });
      setCataloguePreview(result.previews);
      if (result.previews.length < selectedWithRates.length) toast.error("Some selections are no longer eligible", "Only currently searchable creators with published rates can receive a catalogue update.");
    } catch (err) { toast.error("Couldn't prepare the catalogue preview", errText(err)); }
    finally { setRunning(false); }
  }
  async function sendCatalogue() {
    if (!cataloguePreview?.length || !window.confirm(`Send the exact catalogue preview to ${cataloguePreview.length} selected creators?`)) return;
    setRunning(true);
    try {
      const body = rateCatalogueSendInputSchema.parse({ selections: cataloguePreview.map((p) => ({ creatorId: p.creatorId, snapshotHash: p.snapshotHash })) });
      const result = await adminRequest("/admin/v1/catalogue/rates/send", rateCatalogueSendResultSchema, { method: "POST", body });
      toast.success(`Sent ${fmtNum(result.sent)} catalogue updates`, result.failed || result.stale.length ? `${result.failed} failed or uncertain; ${result.stale.length} became ineligible or changed.` : undefined);
      setCataloguePreview(null); setSelected([]); await qc.invalidateQueries({ queryKey: ["admin", "rate-questions"] });
    } catch (err) { toast.error("Catalogue updates stopped", errText(err)); }
    finally { setRunning(false); }
  }
  async function retryFailed() {
    try {
      const r = await adminRequest("/admin/v1/catalogue/rate-questions/retry-failed", z.object({ reset: z.number().int() }), { method: "POST" });
      toast.success(`${fmtNum(r.reset)} creators will be asked again on the next send`);
      await qc.invalidateQueries({ queryKey: ["admin", "rate-questions"] });
    } catch (err) { toast.error("Couldn't reset", errText(err)); }
  }

  // Staff confirm the exact list (name, price, reply) before anything is published (owner, 30 Dec).
  async function publishClearPrices(items: { q: RateInquiry; pkr: number }[]) {
    setRunning(true);
    let ok = 0;
    let failed = 0;
    for (const { q, pkr } of items) {
      try { await publishReplyPrice(q, pkr); ok += 1; } catch { failed += 1; }
    }
    await qc.invalidateQueries({ queryKey: ["admin"] });
    setRunning(false);
    setBulk(null);
    if (failed) toast.error(`Published ${ok}; ${failed} could not be saved`); else toast.success(`Published ${ok} price${ok === 1 ? "" : "s"} from replies`);
  }

  if (list.isLoading) return <LoadingBlock />;
  if (list.isError) return <ErrorState title="Couldn't load rate questions" body={errText(list.error) ?? ""} onRetry={() => void list.refetch()} />;
  const count = (s: RateInquiry["status"]) => all.filter((q) => q.status === s).length;
  const shown = all.filter((q) => filter === "all" || (filter === "sent" ? q.status === "sent" || q.status === "sending" : q.status === filter));
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Creators" title="Rate Questions" sub="One row per currently searchable creator. Nothing is emailed until you review a preview and confirm Send."
        actions={<div className="flex gap-2">{all.some((q) => clearReplyPrice(q) !== null) && <button type="button" disabled={running} onClick={() => setBulk(all.flatMap((q) => { const pkr = clearReplyPrice(q); return pkr === null ? [] : [{ q, pkr }]; }))} className="btn btn-secondary btn-sm">Review {fmtNum(all.filter((q) => clearReplyPrice(q) !== null).length)} prices from replies</button>}{count("failed") > 0 && <button type="button" onClick={() => void retryFailed()} className="btn btn-secondary btn-sm">Try failed again</button>}
          <button type="button" onClick={() => { setQuestionModal(true); setQuestionPreview(null); }} disabled={running || !selectedUnpriced.length} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />Email {fmtNum(selectedUnpriced.length)} selected</button></div>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="All searchable" value={fmtNum(all.length)} /><Kpi label="Not Sent" value={fmtNum(count("not_sent"))} tone="amber" />
        <Kpi label="Waiting for price" value={fmtNum(count("sent") + count("sending"))} /><Kpi label="Replied" value={fmtNum(count("replied"))} tone="cyan" />
        <Kpi label="Price set" value={fmtNum(count("priced"))} tone="emerald" /><Kpi label="Failed to send" value={fmtNum(count("failed"))} tone="rose" />
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => { setSelected(all.filter((q) => q.publishedRateCount === 0).map((q) => q.creatorId)); setCataloguePreview(null); }} className="btn btn-secondary btn-sm">Select all without prices</button>
          <button type="button" onClick={() => { setSelected(all.filter((q) => q.status === "not_sent").map((q) => q.creatorId)); setCataloguePreview(null); }} className="btn btn-secondary btn-sm">Select all Not Sent</button>
          <button type="button" onClick={() => { setSelected(all.filter((q) => q.publishedRateCount > 0).map((q) => q.creatorId)); setCataloguePreview(null); }} className="btn btn-secondary btn-sm">Select with rates</button>
          <button type="button" onClick={() => { setSelected([]); setCataloguePreview(null); }} disabled={!selected.length} className="btn btn-secondary btn-sm">Clear selection · {fmtNum(selected.length)}</button>
          <button type="button" onClick={() => void previewCatalogue()} disabled={running || !selectedWithRates.length} className="btn btn-secondary btn-sm">{running ? "Working…" : `Preview Catalogue Update · ${fmtNum(selectedWithRates.length)}`}</button>
        </div>
        {bulk && <div className="mb-4 space-y-3 rounded-xl border border-cyan-200 bg-cyan-50/40 p-3" role="region" aria-label="Prices from replies">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-bold">Prices from replies · {bulk.length} creators. Check each one, then publish.</h3>
            <div className="flex gap-2"><button type="button" onClick={() => setBulk(null)} disabled={running} className="btn btn-secondary btn-sm">Cancel</button>
              <button type="button" onClick={() => void publishClearPrices(bulk)} disabled={running || !bulk.length} className="btn btn-primary btn-sm">{running ? "Publishing…" : `Confirm and publish ${fmtNum(bulk.length)}`}</button></div></div>
          <ul className="space-y-2">{bulk.map(({ q, pkr }) => <li key={q.creatorId} className="rounded-lg bg-white p-2 text-xs"><div className="flex items-center justify-between gap-2"><span className="font-semibold">{q.name}</span>
            <span className="flex items-center gap-2 tabular-nums">Rs {pkr.toLocaleString("en-PK")} per video<button type="button" onClick={() => setBulk(bulk.filter((x) => x.q.creatorId !== q.creatorId))} className="text-[11px] font-semibold text-rose-700 underline">Leave out</button></span></div>
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-slate-600">{q.reply}</p></li>)}</ul>
        </div>}
        {cataloguePreview && <div className="mb-4 space-y-3 rounded-xl border border-cyan-200 bg-cyan-50/40 p-3"><div className="flex items-center justify-between"><h3 className="text-xs font-bold">Catalogue email preview · {cataloguePreview.length} creators</h3><button type="button" onClick={() => void sendCatalogue()} disabled={running || !cataloguePreview.length} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />Send exact preview</button></div>{cataloguePreview.map((p) => <details key={p.creatorId} className="rounded-lg bg-white p-3"><summary className="cursor-pointer text-xs font-semibold">{p.name} · {p.subject}</summary><pre className="mt-2 whitespace-pre-wrap text-xs">{p.body}</pre></details>)}</div>}
        <div className="mb-3"><Pills<Filter> value={filter} onChange={setFilter} label="Show creators" options={[{ id: "not_sent", label: `Not Sent (${fmtNum(count("not_sent"))})` }, { id: "sent", label: `Waiting for a price (${fmtNum(count("sent") + count("sending"))})` }, { id: "replied", label: `Replied (${fmtNum(count("replied"))})` }, { id: "priced", label: `Price set (${fmtNum(count("priced"))})` }, { id: "failed", label: `Failed to send (${fmtNum(count("failed"))})` }, { id: "all", label: `All searchable (${fmtNum(all.length)})` }]} /></div>
        {shown.length === 0 ? <Empty title={filter === "replied" ? "No replies waiting" : "Nothing here yet"} body="Replies are read from the reply mailbox each time this page loads, and every minute while it is open." /> :
          <DataTable head={["Select", "Creator", "Status / last emailed", "Email thread / reply", "Rates plus details"]} minWidth={1200}>
            {shown.map((q) => <RateRow key={q.creatorId} q={q} selected={selected.includes(q.creatorId)} onSelect={(checked) => { setSelected((old) => checked ? [...new Set([...old, q.creatorId])] : old.filter((id) => id !== q.creatorId)); setCataloguePreview(null); }} canReadReplies={list.data?.canReadReplies ?? false} canReadContent={list.data?.canReadReplies ?? false} canReply={canReply} />)}
          </DataTable>}
      </Card>
      {questionModal && <div role="dialog" aria-modal="true" aria-labelledby="rate-question-dialog-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"><div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4"><div><h2 id="rate-question-dialog-title" className="text-lg font-bold">Ask selected creators for rates</h2><p className="mt-1 text-xs text-slate-600">{selectedUnpriced.length} selected without published prices. Review a preview before sending.</p></div><button type="button" onClick={() => { setQuestionModal(false); setQuestionPreview(null); }} className="btn btn-secondary btn-sm">Close</button></div>
        <label className="mt-4 block text-xs font-semibold">Subject<input value={subject} onChange={(e) => { setSubject(e.target.value); setQuestionPreview(null); }} maxLength={200} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" /></label>
        <label className="mt-3 block text-xs font-semibold">Message template <span className="font-normal text-slate-500">Use {"{{name}}"}, {"{{platform}}"}, {"{{handle}}"}</span><textarea value={messageTemplate} onChange={(e) => { setMessageTemplate(e.target.value); setQuestionPreview(null); }} rows={7} maxLength={5000} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /></label>
        <label className="mt-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={includeAlreadyAsked} onChange={(e) => { setIncludeAlreadyAsked(e.target.checked); setQuestionPreview(null); }} />Include creators already sent a rate inquiry (send follow-up)</label>
        <label className="mt-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={includeRecent} onChange={(e) => { setIncludeRecent(e.target.checked); setQuestionPreview(null); }} />Include creators emailed within the last 7 days (normally skipped)</label>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => void previewQuestions()} disabled={running || !selectedUnpriced.length || subject.trim().length < 3 || messageTemplate.trim().length < 10} className="btn btn-secondary btn-sm">{running ? "Preparing…" : "Preview selected recipients"}</button>{questionPreview && <button type="button" onClick={() => void sendSelectedQuestions()} disabled={running || !questionPreview.recipients.length} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />{running ? "Sending…" : `Send to ${questionPreview.recipients.length}`}</button>}</div>
        {questionPreview && <div className="mt-4 space-y-3"><p className="text-xs text-slate-700">Preview recipients: {questionPreview.recipients.length} · skipped recent: {questionPreview.skippedRecentlyEmailed} · ineligible/already asked: {questionPreview.skippedIneligible}</p>{questionPreview.recipients.map((p) => <article key={p.creatorId} className="rounded-xl border border-slate-200 p-3"><h3 className="text-sm font-semibold">{p.name}{p.lastEmailedAt ? <span className="ml-2 text-[11px] font-normal text-slate-500">Last emailed {fmtWhen(p.lastEmailedAt)}{p.recentlyEmailed ? " · recent" : ""}</span> : null}</h3><p className="mt-1 text-xs"><strong>Subject:</strong> {p.subject}</p><pre className="mt-2 whitespace-pre-wrap text-xs text-slate-700">{p.message}</pre></article>)}</div>}
      </div></div>}
    </div>
  );
}
