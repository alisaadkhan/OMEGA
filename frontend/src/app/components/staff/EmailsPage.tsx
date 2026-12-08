import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { emailTemplateListSchema, emailTemplatePreviewSchema, emailTestResultSchema, type EmailTemplateSummary } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { ErrorState, LoadingBlock } from "../dashboard/states";
import { Empty, errText } from "./kit";
import { SentEmails } from "./SentEmails";

const AUDIENCE: Record<EmailTemplateSummary["audience"], string> = { customer: "Customers", creator: "Creators", staff: "Staff", visitor: "Visitors" };

/**
 * Emails (owner, 8 Dec): every email MUSHIN sends (or Supabase sends for it), each from its own file in
 * apps/api/src/email/templates/, shown with sample data. "Send me a test" sends the sample to your own staff email only.
 */
export function EmailsPage() {
  const toast = useToast();
  const list = useQuery({ queryKey: ["admin", "emails"], queryFn: () => adminRequest("/admin/v1/emails", emailTemplateListSchema), staleTime: 5 * 60_000 });
  const [picked, setPicked] = useState<string | null>(null);
  const id = picked ?? list.data?.templates[0]?.id ?? null;
  const preview = useQuery({ queryKey: ["admin", "emails", id], queryFn: () => adminRequest(`/admin/v1/emails/${id ?? ""}`, emailTemplatePreviewSchema), enabled: id !== null, staleTime: 5 * 60_000 });
  const test = useMutation({
    mutationFn: (tid: string) => adminRequest(`/admin/v1/emails/${tid}/test`, emailTestResultSchema, { method: "POST", body: {} }),
    onSuccess: (r) => toast.success("Test email sent", `Check ${r.to}.`),
    onError: (e) => toast.error("Test email not sent", errText(e)),
  });

  if (list.isLoading) return <LoadingBlock />;
  if (list.isError || !list.data) return <ErrorState onRetry={() => void list.refetch()} />;
  const templates = list.data.templates;
  const current = templates.find((t) => t.id === id) ?? null;
  const groups = (Object.keys(AUDIENCE) as EmailTemplateSummary["audience"][]).map((a) => [a, templates.filter((t) => t.audience === a)] as const).filter(([, ts]) => ts.length > 0);

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-[28px] font-bold leading-9 tracking-tight text-slate-900">Emails</h1>
        <p className="mt-1 text-sm text-slate-600">Every email MUSHIN sends, with sample details. Test emails go to your own staff address only.</p>
      </div>
      {templates.length === 0 ? (
        <Empty title="No email templates" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
          <nav aria-label="Email templates" className="space-y-4">
            {groups.map(([a, ts]) => (
              <div key={a}>
                <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{AUDIENCE[a]} ({ts.length})</h2>
                <ul className="space-y-1">
                  {ts.map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        aria-pressed={t.id === id}
                        onClick={() => setPicked(t.id)}
                        className={`w-full rounded-lg px-3 py-2 text-left text-sm ${t.id === id ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
                      >
                        {t.name}
                        {t.sentBy === "supabase" && <span className={`ml-1.5 text-[11px] ${t.id === id ? "text-slate-300" : "text-slate-500"}`}>· Supabase</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          {current && (
            <section aria-label="Email preview" className="min-w-0 rounded-2xl border border-slate-200 bg-white">
              <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="text-slate-500">Subject</p>
                  <p className="font-semibold text-slate-900">{preview.data?.subject ?? current.subject}</p>
                  <p className="mt-2 text-slate-600">{current.when}</p>
                  {current.supabase && (
                    <p className="mt-2 text-slate-600">
                      Supabase sends this one. Paste <code className="rounded bg-slate-100 px-1">docs/email-templates</code> into Supabase → Authentication → Emails, with the subject "{current.supabase.subject}".
                    </p>
                  )}
                </div>
                <button type="button" onClick={() => test.mutate(current.id)} disabled={test.isPending} className="btn btn-outline btn-sm shrink-0">
                  <Send className="h-4 w-4" /> {test.isPending ? "Sending…" : "Send me a test"}
                </button>
              </div>
              {preview.isLoading ? (
                <LoadingBlock />
              ) : preview.data ? (
                <iframe title={`Preview of ${current.name}`} sandbox="" srcDoc={preview.data.html} className="h-[720px] w-full rounded-b-2xl" />
              ) : (
                <ErrorState onRetry={() => void preview.refetch()} />
              )}
            </section>
          )}
        </div>
      )}
      <SentEmails />
    </div>
  );
}
