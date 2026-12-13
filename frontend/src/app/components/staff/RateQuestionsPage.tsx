import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Send } from "lucide-react";
import { rateCataloguePreviewSchema, rateCatalogueSendInputSchema, rateCatalogueSendResultSchema, rateInquiryListSchema, rateSendResultSchema, rateTargetsSchema, type RateInquiry } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Badge, Card, DataTable, Empty, Kpi, PageHeader, Pills, errText, fmtNum, fmtWhen } from "./kit";

type Filter = "replied" | "priced" | "failed" | "all";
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
  sending: { label: "Sending", tone: "amber" },
  sent: { label: "Asked", tone: "slate" },
  failed: { label: "Not sent", tone: "rose" },
  replied: { label: "Replied", tone: "cyan" },
  priced: { label: "Price set", tone: "emerald" },
};

/** One creator's reply and the price box (PKR for one video). Empty saves "no price". */
function RateRow({ q, canReadReplies }: { q: RateInquiry; canReadReplies: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [value, setValue] = useState(q.ratePerVideoPkr == null ? "" : String(q.ratePerVideoPkr));
  const [saving, setSaving] = useState(false);
  async function save() {
    const digits = value.replace(/[^0-9]/g, "");
    if (!digits) { toast.error("Enter the rate the creator gave you"); return; }
    setSaving(true);
    try {
      await adminRequest(`/admin/v1/catalogue/creators/${q.creatorId}/rates`, z.object({ saved: z.literal(true) }), { method: "PUT", body: {
        origin: "creator", service: "Video", amount: Number(digits), currency: "PKR", deliverables: "", terms: "", internalNotes: null,
        publicationStatus: "draft", inquiryId: q.inquiryId,
      } });
      toast.success(`Saved creator-submitted draft for ${q.name}`);
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (err) {
      toast.error("Couldn't save the price", errText(err));
    } finally {
      setSaving(false);
    }
  }
  return (
    <tr className="align-top">
      <td className="px-3 py-3">
        <div className="font-semibold text-slate-900">{q.name}</div>
        <div className="text-[11px] text-slate-500">{q.handle ? `@${q.handle.replace(/^@/, "")}` : ""}{q.platform ? ` · ${q.platform}` : ""}</div>
      </td>
      <td className="px-3 py-3"><Badge tone={STATUS[q.status].tone}>{STATUS[q.status].label}</Badge></td>
      <td className="max-w-[28rem] px-3 py-3 text-[12.5px] text-slate-700">
        {q.reply ? <p className="whitespace-pre-wrap break-words">{q.reply}</p> : q.hasReply ? <span className="text-slate-500">Reply received · content restricted to the designated CEO account</span> : <span className="text-slate-400">No reply yet · asked {fmtWhen(q.sentAt)}</span>}
      </td>
      <td className="px-3 py-3">
        {canReadReplies && q.hasReply ? <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <span className="text-[12px] text-slate-500">Rs</span>
          <input aria-label={`Price per video for ${q.name}`} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 25000" className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 text-[13px] focus:border-cyan-400 focus:outline-none" />
          <button type="submit" disabled={saving} className="btn btn-primary btn-sm">{saving ? "Saving…" : "Save"}</button>
        </form> : <span className="text-[11px] text-slate-400">{q.hasReply ? "CEO access required" : "Waiting for reply"}</span>}
      </td>
    </tr>
  );
}

/**
 * Rate Questions (owner, 10 Dec): MUSHIN asks every creator with an email, once, their price for one video. Replies
 * arrive here (read from the reply mailbox); staff type the price, which shows on the creator's profile.
 */
export function RateQuestionsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("replied");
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
  const shown = all.filter((q) => (filter === "all" ? true : filter === "priced" ? q.status === "priced" : filter === "failed" ? q.status === "failed" : q.status === "replied"));
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Creators"
        title="Rate Questions"
        sub="Ask every creator their price for one video. Replies appear here; type the price and it shows on their profile."
        actions={
          <div className="flex gap-2">
            {count("failed") > 0 && <button type="button" onClick={() => void retryFailed()} className="btn btn-secondary btn-sm">Try failed again</button>}
            <button type="button" onClick={() => void sendAll()} disabled={running} className="btn btn-primary btn-sm"><Send className="h-3.5 w-3.5" />{running ? "Sending…" : "Send to all not yet asked"}</button>
          </div>
        }
      />
      {progress && <Card><p className="text-sm text-slate-700">Sent {fmtNum(progress.sent)}{progress.failed ? `, ${fmtNum(progress.failed)} not sent` : ""}. {fmtNum(progress.remaining)} creators still to ask.</p></Card>}
      <CatalogueUpdates />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Asked" value={fmtNum(all.length - count("failed"))} />
        <Kpi label="Replied" value={fmtNum(count("replied") + count("priced"))} tone="cyan" />
        <Kpi label="Price set" value={fmtNum(count("priced"))} tone="emerald" />
        <Kpi label="Not sent" value={fmtNum(count("failed"))} tone="rose" />
      </div>
      <Card>
        <div className="mb-3"><Pills<Filter> value={filter} onChange={setFilter} label="Show" options={[{ id: "replied", label: `Waiting for a price (${count("replied")})` }, { id: "priced", label: `Price set (${count("priced")})` }, { id: "failed", label: `Failed to send (${count("failed")})` }, { id: "all", label: `All (${all.length})` }]} /></div>
        {shown.length === 0 ? (
          <Empty title={filter === "replied" ? "No replies waiting" : "Nothing here yet"} body="Replies are read from the reply mailbox each time this page loads, and every minute while it is open." />
        ) : (
          <DataTable head={["Creator", "Status", "Their reply", "Price per video"]} minWidth={860}>
            {shown.map((q) => <RateRow key={q.creatorId} q={q} canReadReplies={list.data?.canReadReplies ?? false} />)}
          </DataTable>
        )}
      </Card>
    </div>
  );
}
