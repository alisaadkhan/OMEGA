import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { emailLogSchema } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Empty } from "./kit";

/** Sent emails (0132, owner 8 Dec): every send attempt, newest first, with the provider's id or the reason it failed. */
export function SentEmails() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | "sent" | "failed">("");
  const params = new URLSearchParams({ limit: "200", ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}) });
  const log = useQuery({ queryKey: ["admin", "email-log", q.trim(), status], queryFn: () => adminRequest(`/admin/v1/email-log?${params.toString()}`, emailLogSchema), staleTime: 15_000 });

  return (
    <section aria-label="Sent emails" className="mt-8">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Sent emails</h2>
          <p className="text-sm text-slate-600">Every email MUSHIN sent in the last 90 days. Supabase's own sign-in emails are not listed here.</p>
        </div>
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email, subject or template" aria-label="Search sent emails" className="h-10 rounded-xl bg-slate-100 px-3 text-[13px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 w-64" />
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status" className="h-10 rounded-xl bg-slate-100 px-3 text-[13px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 w-32">
            <option value="">All</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </div>
      {log.isLoading ? (
        <LoadingBlock />
      ) : log.isError || !log.data ? (
        <ErrorState onRetry={() => void log.refetch()} />
      ) : log.data.entries.length === 0 ? (
        <Empty title="No emails found" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">To</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">From</th>
                <th className="px-3 py-2">Result</th>
              </tr>
            </thead>
            <tbody>
              {log.data.entries.map((e) => (
                <tr key={e.id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600">{new Date(e.createdAt).toLocaleString()}</td>
                  <td className="px-3 py-2 text-slate-900">{e.recipient}</td>
                  <td className="px-3 py-2">
                    <p className="text-slate-900">{e.subject}</p>
                    <p className="text-xs text-slate-500">{e.template}</p>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{e.sender}</td>
                  <td className="px-3 py-2">
                    {e.status === "sent" ? (
                      <span className="text-emerald-700" title={e.providerMessageId ?? undefined}>Sent{e.provider === "test" ? " (test mode)" : ""}</span>
                    ) : (
                      <span className="text-rose-700">Failed: {e.error}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
