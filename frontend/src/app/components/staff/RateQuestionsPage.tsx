import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Archive, Pencil, Plus, Save, Send } from "lucide-react";
import { creatorRateInputV2Schema, creatorRateListSchema, inboxDetailSchema, inboxListSchema, inboxReplyInputSchema, rateCataloguePreviewSchema, rateCatalogueSendInputSchema, rateCatalogueSendResultSchema, rateInquiryListSchema, rateSendResultSchema, rateTargetsSchema, type CreatorRate, type InboxMetadata, type RateInquiry } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Badge, Card, DataTable, Empty, Kpi, PageHeader, Pills, errText, fmtNum, fmtWhen } from "./kit";

type Filter = "not_sent" | "sent" | "replied" | "priced" | "failed" | "all";
type CataloguePreview = z.infer<typeof rateCataloguePreviewSchema>["previews"];

function CatalogueUpdates() {
  const qc = useQueryClient();
  const toast = useToast();
  const [selected, setSelected] = useState<string[]>([]);
  const [previews, setPreviews] = useState<CataloguePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const targets = useQuery({ queryKey: ["admin", "rate-targets"], queryFn: () => adminRequest("/admin/v1/catalogue/rate-targets", rateTargetsSchema), refetchInterval: 60_000 });

  const rows = (targets.data?.targets ?? []).filter((t) => `${t.name} ${t.handle ?? ""} ${t.platform ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const canSelect = rows.filter((t) => t.publishedRateCount > 0);
  const selectedWithRates = selected.filter((id) => (targets.data?.targets ?? []).some((t) => t.creatorId === id && t.publishedRateCount > 0));
  const queueCounts = {
    needs: rows.filter((t) => t.inquiryStatus === null).length,
    sent: rows.filter((t) => t.inquiryStatus === "sent" || t.inquiryStatus === "sending").length,
    received: rows.filter((t) => t.inquiryStatus === "replied").length,
    published: rows.filter((t) => t.publishedRateCount > 0).length,
    update: rows.filter((t) => t.lastCatalogueChange && t.lastRateEmailSent && t.lastCatalogueChange > t.lastRateEmailSent).length,
    failed: rows.filter((t) => t.inquiryStatus === "failed" || t.lastCatalogueEmailStatus === "failed").length,
  };

  async function prepare() {
    if (!selectedWithRates.length) return;
    setBusy(true);
    try {
      const result = await adminRequest("/admin/v1/catalogue/rates/preview", rateCataloguePreviewSchema, { method: "POST", body: { creatorIds: selectedWithRates } });
      setPreviews(result.previews);
      if (result.previews.length < selectedWithRates.length) toast.error("Some selections are no longer eligible", "Only eligible creators with published rates can receive an update.");
    } catch (err) { toast.error("Couldn't prepare the preview", errText(err)); }
    finally { setBusy(false); }
  }

  async function send() {
    if (!previews?.length) return;
    if (!window.confirm(`Send these exact rate catalogue emails to ${previews.length} selected creator${previews.length === 1 ? "" : "s"}?`)) return;
    setBusy(true);
    try {
      const input = rateCatalogueSendInputSchema.parse({ selections: previews.map((p) => ({ creatorId: p.creatorId, snapshotHash: p.snapshotHash })) });
      const result = await adminRequest("/admin/v1/catalogue/rates/send", rateCatalogueSendResultSchema, { method: "POST", body: input });
      toast.success(`Accepted by email provider: ${fmtNum(result.sent)}`, result.failed || result.stale.length ? `${result.failed} failed or uncertain; ${result.stale.length} changed or became ineligible.` : undefined);
      setSelected([]); setPreviews(null);
      await qc.invalidateQueries({ queryKey: ["admin", "rate-targets"] });
    } catch (err) { toast.error("Catalogue updates stopped", errText(err)); }
    finally { setBusy(false); }
  }

  if (targets.isLoading) return <LoadingBlock />;
  if (targets.isError) return <ErrorState title="Couldn't load rate outreach eligibility" body={errText(targets.error) ?? ""} onRetry={() => void targets.refetch()} />;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-sm font-bold text-slate-900">Reach Out · completed creators</h2><p className="mt-1 text-xs text-slate-500">Every searchable creator is listed here, including people with no rates yet. Email is sent only after you choose a send action.</p></div>
        <div className="flex gap-2">
          <button type="button" disabled={busy || !selectedWithRates.length} onClick={() => void prepare()} className="btn btn-secondary btn-sm">{busy ? "Working…" : `Preview ${selectedWithRates.length} selected`}</button>
          {previews?.length ? <button type="button" disabled={busy} onClick={() => void send()} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />Send exact preview</button> : null}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Completed creator rate statuses">
        <Badge tone="amber">Needs Rate Inquiry · {fmtNum(queueCounts.needs)}</Badge>
        <Badge tone="slate">Rate Inquiry Sent · {fmtNum(queueCounts.sent)}</Badge>
        <Badge tone="cyan">Rates Received · {fmtNum(queueCounts.received)}</Badge>
        <Badge tone="emerald">Rates Published · {fmtNum(queueCounts.published)}</Badge>
        <Badge tone="amber">Rate Update Needed · {fmtNum(queueCounts.update)}</Badge>
        <Badge tone="rose">Outreach Failed · {fmtNum(queueCounts.failed)}</Badge>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input aria-label="Search eligible creators" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, handle or platform" className="min-w-[220px] flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs" />
        <button type="button" onClick={() => { setSelected(canSelect.map((t) => t.creatorId)); setPreviews(null); }} className="btn btn-secondary btn-sm">Select visible with rates</button>
        <button type="button" onClick={() => { setSelected([]); setPreviews(null); }} className="btn btn-secondary btn-sm">Clear</button>
      </div>
      <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="p-2">Select</th><th className="p-2">Creator</th><th className="p-2">Rate / outreach status</th><th className="p-2">Last rate update</th></tr></thead>
          <tbody>{rows.map((t) => {
            const state = t.inquiryStatus === "failed" || t.lastCatalogueEmailStatus === "failed" ? "Outreach Failed" : t.inquiryStatus === "replied" ? "Rates Received" : t.inquiryStatus === "sending" || t.inquiryStatus === "sent" ? "Rate Inquiry Sent" : t.lastCatalogueChange && t.lastRateEmailSent && t.lastCatalogueChange > t.lastRateEmailSent ? "Rate Update Needed" : t.publishedRateCount > 0 ? "Rates Published" : "Needs Rate Inquiry";
            return <tr key={t.creatorId} className="border-t border-slate-100"><td className="p-2"><input aria-label={`Select ${t.name}`} type="checkbox" disabled={!t.publishedRateCount} checked={selected.includes(t.creatorId)} onChange={(e) => { setSelected((old) => e.target.checked ? [...old, t.creatorId] : old.filter((id) => id !== t.creatorId)); setPreviews(null); }} /></td>
              <td className="p-2 font-medium text-slate-800">{t.name}<span className="ml-1 text-slate-400">{t.handle ? `@${t.handle.replace(/^@/, "")}` : ""} · {t.platform ?? ""}</span></td>
              <td className="p-2 text-slate-600">{state} · {t.publishedRateCount} published{t.draftRateCount ? `, ${t.draftRateCount} draft` : ""}</td><td className="p-2 text-slate-500">{t.lastCatalogueChange ? fmtWhen(t.lastCatalogueChange) : "—"}</td></tr>;
          })}</tbody>
        </table>
      </div>
      {previews && <div className="mt-4 space-y-3"><h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Exact email preview · {previews.length} recipients</h3>
        {previews.map((p) => <article key={p.creatorId} className="rounded-xl border border-cyan-200 bg-white p-4"><h4 className="text-sm font-bold text-slate-900">{p.name}</h4><p className="mt-1 text-xs"><strong>Subject:</strong> {p.subject}</p><pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">{p.body}</pre></article>)}
      </div>}
    </Card>
  );
}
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
  const rates = useQuery({ queryKey: ["admin", "creator-rates", creatorId], queryFn: () => adminRequest(`/admin/v1/catalogue/creators/${creatorId}/rates`, creatorRateListSchema), enabled: open });
  const [open, setOpen] = useState(false);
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
    setEditing(rate ?? null); setService(rate?.service ?? "Short"); setAmount(rate ? String(rate.amount) : "");
    setCurrency(rate?.currency ?? "PKR"); setDeliverables(rate?.deliverables ?? ""); setTerms(rate?.terms ?? "");
    setInternalNotes(""); setPublicationStatus(rate?.publicationStatus ?? "draft"); setOpen(true);
  };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const parsed = creatorRateInputV2Schema.safeParse({ id: editing?.id ?? null, origin: "admin", service, amount: Number(amount), currency,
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
        <div className="min-w-0"><p className="text-xs font-semibold text-slate-800">{r.service} · {r.currency} {r.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} <span className="font-normal text-slate-500">· {r.publicationStatus}</span></p>{r.deliverables && <p className="mt-1 text-[11px] text-slate-600">{r.deliverables}</p>}{r.terms && <p className="mt-1 text-[11px] text-slate-500">Terms: {r.terms}</p>}</div>
        <span className="flex gap-2"><button type="button" onClick={() => begin(r)} className="text-[11px] font-semibold text-cyan-800"><Pencil className="mr-1 inline h-3 w-3" />Edit</button><button type="button" disabled={saving} onClick={() => void archive(r)} className="text-[11px] font-semibold text-rose-700"><Archive className="mr-1 inline h-3 w-3" />Archive</button></span>
      </div>)}
      {rates.isLoading && <p className="text-xs text-slate-500">Loading rates…</p>}{rates.isError && <p role="alert" className="text-xs text-rose-700">{errText(rates.error)}</p>}
      {!open && <button type="button" onClick={() => begin()} className="btn btn-secondary btn-sm"><Plus className="h-3.5 w-3.5" />Add / Edit Rates &amp; Details</button>}
      {open && <form className="grid gap-2 rounded-lg border border-cyan-200 bg-cyan-50/40 p-3 sm:grid-cols-2" onSubmit={(e) => void save(e)}>
        <label className="text-[11px] font-semibold">Service / tier<input value={service} onChange={(e) => setService(e.target.value)} maxLength={100} placeholder="Short, Long, Dedicated…" className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
        <label className="text-[11px] font-semibold">Amount<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" /></label>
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

function RateRow({ q, canReadReplies, canReadContent, canReply }: { q: RateInquiry; canReadReplies: boolean; canReadContent: boolean; canReply: boolean }) {
  return <tr className="align-top border-t border-slate-100"><td className="px-3 py-3"><div className="font-semibold text-slate-900">{q.name}</div><div className="text-[11px] text-slate-500">{q.handle ? `@${q.handle.replace(/^@/, "")}` : ""}{q.platform ? ` · ${q.platform}` : ""}</div></td>
    <td className="px-3 py-3"><Badge tone={STATUS[q.status].tone}>{STATUS[q.status].label}</Badge>{q.sentAt && <div className="mt-1 text-[10px] text-slate-500">{fmtWhen(q.sentAt)}</div>}</td>
    <td className="max-w-[26rem] space-y-2 px-3 py-3 text-xs text-slate-700">{q.reply ? <p className="whitespace-pre-wrap break-words">{q.reply}</p> : q.hasReply ? <span className="text-slate-500">Reply received · content restricted to the designated CEO account</span> : <span className="text-slate-400">{q.status === "not_sent" ? "No inquiry sent yet" : "Waiting for a reply"}</span>}<RateReplyThread q={q} canReadContent={canReadContent} canReply={canReply} /></td>
    <td className="min-w-[20rem] px-3 py-3"><RateComposer creatorId={q.creatorId} />{!canReadReplies && q.hasReply && <p className="mt-1 text-[10px] text-slate-500">Creator-submitted rates require CEO access.</p>}</td></tr>;
}

/**
 * Rate Questions (owner, 10 Dec): MUSHIN asks every creator with an email, once, their price for one video. Replies
 * arrive here (read from the reply mailbox); staff type the price, which shows on the creator's profile.
 */
export function RateQuestionsPage({ canReply }: { canReply: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("not_sent");
  const [progress, setProgress] = useState<{ sent: number; failed: number; remaining: number } | null>(null);
  const [running, setRunning] = useState(false);
  const list = useQuery({ queryKey: ["admin", "rate-questions"], queryFn: () => adminRequest("/admin/v1/catalogue/rate-questions", rateInquiryListSchema), refetchInterval: 60_000 });

  async function sendAll() {
    if (!window.confirm("Email every creator who has not been asked yet, asking their price for one video? This can't be undone.")) return;
    setRunning(true);
    let sent = 0;
    let failed = 0;
    try {
      // Batches of 20 until none remain; a batch where nothing could be sent stops the run (e.g. the daily email limit).
      for (;;) {
        const r = await adminRequest("/admin/v1/catalogue/rate-questions/send", rateSendResultSchema, { method: "POST" });
        sent += r.sent;
        failed += r.failed;
        setProgress({ sent, failed, remaining: r.remaining });
        if (r.remaining === 0 || r.sent === 0) break;
      }
      toast.success(`Sent ${fmtNum(sent)} rate questions`, failed ? `${fmtNum(failed)} could not be sent; use "Try failed again" later.` : undefined);
    } catch (err) {
      toast.error("Sending stopped", errText(err));
    } finally {
      setRunning(false);
      await qc.invalidateQueries({ queryKey: ["admin", "rate-questions"] });
    }
  }
  async function retryFailed() {
    try {
      const r = await adminRequest("/admin/v1/catalogue/rate-questions/retry-failed", z.object({ reset: z.number().int() }), { method: "POST" });
      toast.success(`${fmtNum(r.reset)} creators will be asked again on the next send`);
      await qc.invalidateQueries({ queryKey: ["admin", "rate-questions"] });
    } catch (err) {
      toast.error("Couldn't reset", errText(err));
    }
  }

  if (list.isLoading) return <LoadingBlock />;
  if (list.isError) return <ErrorState title="Couldn't load rate questions" body={errText(list.error) ?? ""} onRetry={() => void list.refetch()} />;
  const all = list.data?.inquiries ?? [];
  const count = (s: RateInquiry["status"]) => all.filter((q) => q.status === s).length;
  const shown = all.filter((q) => filter === "all" || (filter === "sent" ? q.status === "sent" || q.status === "sending" : q.status === filter));
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Creators"
        title="Rate Questions"
        sub="Every creator currently visible in customer Search appears here. Unsent creators are never emailed until you choose a send action."
        actions={
          <div className="flex gap-2">
            {count("failed") > 0 && <button type="button" onClick={() => void retryFailed()} className="btn btn-secondary btn-sm">Try failed again</button>}
            <button type="button" onClick={() => void sendAll()} disabled={running || count("not_sent") === 0} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />{running ? "Sending…" : `Send to all Not Sent (${fmtNum(count("not_sent"))})`}</button>
          </div>
        }
      />
      {progress && <Card><p className="text-sm text-slate-700">Sent {fmtNum(progress.sent)}{progress.failed ? `, ${fmtNum(progress.failed)} not sent` : ""}. {fmtNum(progress.remaining)} creators still to ask.</p></Card>}
      <CatalogueUpdates />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Searchable creators" value={fmtNum(all.length)} />
        <Kpi label="Replied" value={fmtNum(count("replied") + count("priced"))} tone="cyan" />
        <Kpi label="Price set" value={fmtNum(count("priced"))} tone="emerald" />
        <Kpi label="Not Sent" value={fmtNum(count("not_sent"))} tone="amber" />
      </div>
      <Card>
        <div className="mb-3"><Pills<Filter> value={filter} onChange={setFilter} label="Show" options={[{ id: "not_sent", label: `Not Sent (${count("not_sent")})` }, { id: "sent", label: `Waiting for a price (${count("sent") + count("sending")})` }, { id: "replied", label: `Replied (${count("replied")})` }, { id: "priced", label: `Price set (${count("priced")})` }, { id: "failed", label: `Failed to send (${count("failed")})` }, { id: "all", label: `All searchable (${all.length})` }]} /></div>
        {shown.length === 0 ? (
          <Empty title={filter === "replied" ? "No replies waiting" : "Nothing here yet"} body="Replies are read from the reply mailbox each time this page loads, and every minute while it is open." />
        ) : (
          <DataTable head={["Creator", "Status", "Email thread / reply", "Rates plus details"]} minWidth={1120}>
            {shown.map((q) => <RateRow key={q.creatorId} q={q} canReadReplies={list.data?.canReadReplies ?? false} canReadContent={list.data?.canReadReplies ?? false} canReply={canReply} />)}
          </DataTable>
        )}
      </Card>
    </div>
  );
}
