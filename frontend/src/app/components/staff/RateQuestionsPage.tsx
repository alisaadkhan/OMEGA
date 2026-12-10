import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Send } from "lucide-react";
import { rateInquiryListSchema, rateSendResultSchema, type RateInquiry } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Badge, Card, DataTable, Empty, Kpi, PageHeader, Pills, errText, fmtNum, fmtWhen } from "./kit";

type Filter = "replied" | "priced" | "failed" | "all";
const STATUS: Record<RateInquiry["status"], { label: string; tone: "slate" | "amber" | "rose" | "cyan" | "emerald" }> = {
  sending: { label: "Sending", tone: "amber" },
  sent: { label: "Asked", tone: "slate" },
  failed: { label: "Not sent", tone: "rose" },
  replied: { label: "Replied", tone: "cyan" },
  priced: { label: "Price set", tone: "emerald" },
};

/** One creator's reply and the price box (PKR for one video). Empty saves "no price". */
function RateRow({ q }: { q: RateInquiry }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [value, setValue] = useState(q.ratePerVideoPkr == null ? "" : String(q.ratePerVideoPkr));
  const [saving, setSaving] = useState(false);
  async function save() {
    const digits = value.replace(/[^0-9]/g, "");
    setSaving(true);
    try {
      await adminRequest(`/admin/v1/catalogue/creators/${q.creatorId}/rate`, z.object({ saved: z.literal(true) }), { method: "PUT", body: { ratePerVideoPkr: digits ? Number(digits) : null } });
      toast.success(digits ? `Saved Rs ${Number(digits).toLocaleString("en-PK")} for ${q.name}` : `Price cleared for ${q.name}`);
      await qc.invalidateQueries({ queryKey: ["admin", "rate-questions"] });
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
        {q.reply ? <p className="whitespace-pre-wrap break-words">{q.reply}</p> : <span className="text-slate-400">No reply yet · asked {fmtWhen(q.sentAt)}</span>}
      </td>
      <td className="px-3 py-3">
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <span className="text-[12px] text-slate-500">Rs</span>
          <input aria-label={`Price per video for ${q.name}`} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 25000" className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 text-[13px] focus:border-cyan-400 focus:outline-none" />
          <button type="submit" disabled={saving} className="btn btn-primary btn-sm">{saving ? "Saving…" : "Save"}</button>
        </form>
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
            {shown.map((q) => <RateRow key={q.creatorId} q={q} />)}
          </DataTable>
        )}
      </Card>
    </div>
  );
}
