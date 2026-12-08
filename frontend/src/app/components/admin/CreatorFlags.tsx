import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Check, EyeOff, Globe, MapPin, Pencil, Search, ShieldCheck, X } from "lucide-react";
import { CREATOR_REVIEW_REASON_LABEL, STAFF_EXCLUDE_TYPES, creatorFlagListSchema, type CreatorFlag } from "@mushin/contracts";
import { adminRequest } from "../../admin/adminApi";
import { useToast } from "../../lib/toast";
import { CreatorInspector } from "../staff/CreatorInspector";
import { fmtFollowers, staffCreatorListSchema } from "../staff/creatorTypes";
import { initials } from "../staff/kit";
import { withNote } from "./staff-ui";

type Status = "pending" | "resolved" | "dismissed";
type ExcludeType = (typeof STAFF_EXCLUDE_TYPES)[number];
const TYPE_LABEL: Record<ExcludeType, string> = {
  CELEBRITY_PUBLIC_FIGURE: "Celebrity / public figure",
  BRAND_ACCOUNT: "Brand",
  BUSINESS_STORE: "Shop / business",
  MEDIA_PUBLICATION: "Media outlet",
  FAN_PAGE_AGGREGATOR: "Fan page",
  COMPANY_CORPORATE: "Company",
};
const REASON_TONE: Record<string, string> = {
  wrong_location: "bg-cyan-50 text-cyan-800 ring-cyan-200",
  not_individual_creator: "bg-rose-50 text-rose-700 ring-rose-200",
};
const PLATFORM: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" };

/**
 * Reported Profiles (owner design, 25 Nov; 30 Nov: "I can't update its info"). Profiles customers reported from search or
 * Live Discovery, with who reported them kept private. Each report can be fixed in place: Edit creator opens the same
 * editor as Creator Checks inside the card, then Mark fixed closes the report; or hide it as a brand or celebrity, or
 * dismiss it. A note is optional; the Activity Log records the action either way.
 */
export function CreatorFlags({ canDecide, canEdit = canDecide }: { canDecide: boolean; canEdit?: boolean }) {
  const [status, setStatus] = useState<Status>("pending");
  const list = useQuery({ queryKey: ["admin", "creator-flags", status], queryFn: () => adminRequest(`/admin/v1/catalogue/flags?status=${status}`, creatorFlagListSchema) });
  const counts = list.data?.counts;
  const items = list.data?.items ?? [];
  const byReason = items.reduce<Record<string, number>>((acc, f) => ((acc[f.reason] = (acc[f.reason] ?? 0) + 1), acc), {});
  return (
    <section className="space-y-5">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-cyan-700">Creators &gt; Moderation queue</p>
          <h1 className="mt-1 text-[28px] font-extrabold tracking-tight text-slate-900">Reported Profiles</h1>
          <p className="mt-1 text-[13.5px] text-slate-600">Creators brands said are wrong while searching. Fix the profile here, hide it, or dismiss the report.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm" aria-label="Report counts">
          <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-[12px] font-extrabold uppercase tracking-wide text-slate-900">{counts ? counts.pending + counts.resolved + counts.dismissed : "—"} total</span>
          {Object.entries(byReason).map(([r, n]) => (
            <span key={r} className="flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-bold uppercase tracking-wide text-slate-700"><span className="h-1.5 w-1.5 rounded-full bg-cyan-500" />{n} {CREATOR_REVIEW_REASON_LABEL[r as CreatorFlag["reason"]] ?? r}</span>
          ))}
        </div>
      </div>

      <div className="flex items-start gap-4 rounded-2xl bg-[#0A0F24] p-5 text-white shadow-lg">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/40 bg-cyan-400/10 text-cyan-300"><ShieldCheck className="h-5 w-5" /></span>
        <div>
          <p className="flex flex-wrap items-center gap-2 text-[14px] font-bold">Privacy protected review desk <span className="rounded-md border border-cyan-400/50 bg-cyan-400/10 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-cyan-300">Blind desk</span></p>
          <p className="mt-1 text-[12.5px] text-slate-300">Who reported a creator is never shown. You see the public profile, where the report came from and what the customer wrote.</p>
        </div>
      </div>

      <div role="tablist" aria-label="Report status" className="flex flex-wrap gap-2">
        {(["pending", "resolved", "dismissed"] as const).map((s) => (
          <button key={s} role="tab" aria-selected={status === s} onClick={() => setStatus(s)} className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${status === s ? "bg-[#131b2e] text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
            {s === "pending" ? "Waiting for a decision" : s === "resolved" ? "Fixed" : "Dismissed"} ({counts ? counts[s] : "—"})
          </button>
        ))}
      </div>

      {list.isPending && <p className="text-xs text-slate-500" role="status">Loading…</p>}
      {list.isError && <p className="text-xs text-rose-700">Could not load the reports.</p>}
      {list.data && items.length === 0 && <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-[13px] text-slate-500">No {status === "pending" ? "open" : status === "resolved" ? "fixed" : "dismissed"} reports.</p>}
      <ul className="space-y-4">
        {items.map((f) => <FlagCard key={f.id} flag={f} canDecide={canDecide && status === "pending"} canEdit={canEdit} />)}
      </ul>
      {list.data && items.length > 0 && (
        <p className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-[12.5px] text-slate-600"><span className="h-2 w-2 rounded-full bg-cyan-500" />Showing {items.length} of {list.data.total} {status === "pending" ? "open" : status} report{list.data.total === 1 ? "" : "s"}</p>
      )}
    </section>
  );
}

function FlagCard({ flag, canDecide, canEdit }: { flag: CreatorFlag; canDecide: boolean; canEdit: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [excludeAs, setExcludeAs] = useState<ExcludeType>(flag.reason === "not_individual_creator" ? "CELEBRITY_PUBLIC_FIGURE" : "BRAND_ACCOUNT");
  // The creator's own details (photo, followers, niche, city) and the editor's data, from the Creator Checks list.
  const creator = useQuery({
    queryKey: ["admin", "creators", "by-id", flag.creatorId],
    queryFn: () => adminRequest(`/admin/v1/catalogue/all?filter=all&q=&offset=0&id=${flag.creatorId}`, staffCreatorListSchema),
    staleTime: 30_000,
  });
  const c = creator.data?.items[0];
  const p = c?.profiles[0];
  const decide = useMutation({
    mutationFn: (action: "resolve" | "dismiss" | "exclude") =>
      adminRequest(`/admin/v1/catalogue/flags/${flag.id}/decision`, z.object({ status: z.string(), creatorId: z.string() }), {
        method: "POST",
        body: { action, note: withNote(note, action === "resolve" ? "Marked the report fixed" : action === "dismiss" ? "Dismissed the report" : `Hid the creator as ${TYPE_LABEL[excludeAs]}`), ...(action === "exclude" ? { excludeAs } : {}) },
      }),
    onSuccess: (_, action) => {
      toast.success(action === "dismiss" ? "Report dismissed" : action === "exclude" ? `${flag.displayName} hidden from search` : "Report marked fixed");
      void qc.invalidateQueries({ queryKey: ["admin", "creator-flags"] });
      void qc.invalidateQueries({ queryKey: ["admin", "nav"] });
    },
    onError: (err) => toast.error("Not saved", err instanceof Error ? err.message : undefined),
  });
  const busy = decide.isPending;
  const reasonLabel = CREATOR_REVIEW_REASON_LABEL[flag.reason];
  return (
    <li className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6" aria-label={`Report on ${flag.displayName}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          {c?.avatarUrl ? (
            <img src={c.avatarUrl} alt="" className="h-12 w-12 shrink-0 rounded-full bg-slate-100 object-cover" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
          ) : (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[13px] font-bold text-slate-700">{initials(flag.displayName)}</span>
          )}
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-[15.5px] font-bold text-slate-900">{flag.displayName}</span>
              {flag.handle && <span className="text-[12.5px] text-slate-500">@{flag.handle}</span>}
              {(c?.nicheMain || flag.accountType) && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{c?.nicheMain ?? flag.accountType}</span>}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-slate-600">
              <span><span className="font-bold text-slate-900">{fmtFollowers(p?.followers ?? null)}</span> followers</span>
              <span aria-hidden>•</span>
              <span>{PLATFORM[flag.primaryPlatform] ?? flag.primaryPlatform}</span>
              {c?.city && (<><span aria-hidden>•</span><span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{c.city}</span></>)}
              {flag.creatorStatus === "hidden" && (<><span aria-hidden>•</span><span className="font-semibold text-amber-700">Hidden from customers</span></>)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-semibold ring-1 ${REASON_TONE[flag.reason] ?? "bg-violet-50 text-violet-700 ring-violet-200"}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{reasonLabel}</span>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-[11.5px] font-semibold text-slate-700">{flag.openFlags + flag.confirmations} report{flag.openFlags + flag.confirmations === 1 ? "" : "s"}</span>
        </div>
      </div>

      <div className="mt-4 grid gap-4 rounded-xl border border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-2">
        <div>
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Flag origin</p>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-slate-800">
            {flag.sourceMode === "live_discovery" ? <Globe className="h-3.5 w-3.5" /> : <Search className="h-3.5 w-3.5" />}
            <span className="font-semibold">{flag.sourceMode === "live_discovery" ? "Live Discovery" : "Search"}</span>
            <span className="text-slate-500">({flag.platform ? `${PLATFORM[flag.platform] ?? flag.platform}, ` : ""}{new Date(flag.createdAt).toLocaleDateString()})</span>
          </p>
        </div>
        <div>
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">What the customer wrote</p>
          <p className="mt-1 text-[13px] text-slate-800">{flag.note ? `“${flag.note}”` : <span className="text-slate-500">No note.</span>}</p>
        </div>
      </div>
      {flag.resolution && <p className="mt-3 text-[12px] text-slate-600">Decision: {flag.resolution}</p>}
      {!canDecide && <a href={`/_omega_/checks?id=${flag.creatorId}`} className="btn btn-outline btn-sm mt-3">Open in Creator Checks</a>}

      {canDecide && (
        <div className="mt-4 flex flex-col gap-2 lg:flex-row lg:items-center">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note (optional), e.g. Checked recent posts; Dubai geotags verified" aria-label={`Note for ${flag.displayName}`} className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] focus:border-cyan-600 focus:bg-white focus:outline-none" />
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <button type="button" onClick={() => setEditing((v) => !v)} aria-expanded={editing} className="btn btn-outline btn-sm"><Pencil className="h-3.5 w-3.5" />{editing ? "Close editor" : "Edit creator"}</button>}
            <a href={`/_omega_/checks?id=${flag.creatorId}`} className="btn btn-outline btn-sm">Open in Creator Checks</a>
            <button type="button" disabled={busy} onClick={() => decide.mutate("resolve")} className="btn btn-outline btn-sm"><Check className="h-3.5 w-3.5" />Mark fixed</button>
            <span className="inline-flex items-center overflow-hidden rounded-xl bg-[#131b2e]">
              <label htmlFor={`exclude-${flag.id}`} className="sr-only">Hide as</label>
              <select id={`exclude-${flag.id}`} value={excludeAs} onChange={(e) => setExcludeAs(e.target.value as ExcludeType)} className="border-0 bg-transparent py-1.5 pl-3 pr-1 text-[12px] font-semibold text-white focus:outline-none">
                {STAFF_EXCLUDE_TYPES.map((t) => <option key={t} value={t} className="text-slate-900">{TYPE_LABEL[t]}</option>)}
              </select>
              <button type="button" disabled={busy} onClick={() => decide.mutate("exclude")} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-black disabled:opacity-50"><EyeOff className="h-3.5 w-3.5" />Hide</button>
            </span>
            <button type="button" disabled={busy} onClick={() => decide.mutate("dismiss")} className="btn btn-outline btn-sm"><X className="h-3.5 w-3.5" />Dismiss</button>
          </div>
        </div>
      )}
      {editing && (
        <div className="mt-4">
          {c ? <CreatorInspector c={c} canEdit={canEdit} /> : creator.isPending ? <p className="text-xs text-slate-500" role="status">Loading the creator…</p> : <p className="text-xs text-rose-700">This creator can no longer be edited (erased or merged).</p>}
        </div>
      )}
    </li>
  );
}
