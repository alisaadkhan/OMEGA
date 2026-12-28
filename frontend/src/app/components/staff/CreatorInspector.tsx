import { Avatar } from "./AccountDrawer";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { BadgeCheck, Ban, EyeOff, ExternalLink, MapPin, RotateCcw, Save, Send, ShieldOff, Trash2, UserCheck } from "lucide-react";
import { adminRequest } from "../../admin/adminApi";
import { useConfirm, useToast } from "../../lib/toast";
import { withNote } from "../admin/staff-ui";
import { Badge, errText, fmtNum } from "./kit";
import { CreatorContacts } from "./CreatorContacts";
import { AiReviewRun } from "./AiReviewCard";
import { bioLinksFrom, creatorRateHistorySchema, creatorRateInputV2Schema, creatorRateListSchema, rateInquiryListSchema, type CreatorRate } from "@mushin/contracts";
import { CreatorLinkIcons } from "../dashboard/CreatorLinkIcons";
import { ACCOUNT_TYPES, HIDDEN, NICHES, REPORT_REASON, TRASH_DAYS, trashDaysLeft, type StaffCreator } from "./creatorTypes";

const field = "w-full rounded-xl border border-slate-200 bg-[#f7f9fb] px-3.5 py-2.5 text-[13px] font-semibold text-slate-900 focus:border-cyan-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600/20";
const label = "mb-1.5 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500";
const okSchema = z.looseObject({});

/**
 * One creator, editable (owner design, 22 Nov): name, niche, city and account type; country only from evidence; clear a
 * minor flag or an organisation mark with a reason; hide from customers or remove for good. Every change needs a reason,
 * is audited, and updates customer search at once.
 */
export function CreatorInspector({ c, canEdit, canManageRates = canEdit }: { c: StaffCreator; canEdit: boolean; canManageRates?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const top = c.profiles[0];
  const [name, setName] = useState(c.displayName);
  const [niche, setNiche] = useState(c.nicheMain ?? "");
  const [city, setCity] = useState(c.city ?? "");
  const [type, setType] = useState(c.accountType ?? "UNKNOWN");
  const [country, setCountry] = useState(c.publicCountry ?? "PK");
  const [evidence, setEvidence] = useState(top?.url ?? "");
  const [linkedSourceUrl, setLinkedSourceUrl] = useState(top?.url ?? "");
  const [linkedProfileUrl, setLinkedProfileUrl] = useState("");
  const [linkedPlatform, setLinkedPlatform] = useState<"auto" | "instagram" | "tiktok" | "youtube" | "facebook">("auto");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const why = withNote(reason, "Creator Checks");
  const needWhy = false;

  const run = async (fn: () => Promise<unknown>, done: string): Promise<boolean> => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      setReason("");
      void qc.invalidateQueries({ queryKey: ["admin", "creators"] });
      void qc.invalidateQueries({ queryKey: ["admin", "nav"] });
      return true;
    } catch (err) {
      toast.error("Not saved", errText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const post = (path: string, body: object, method = "POST") => adminRequest(`/admin/v1/catalogue/creators/${c.id}${path}`, okSchema, { method, body });
  const changes = {
    ...(name.trim() !== c.displayName ? { displayName: name.trim() } : {}),
    ...(city.trim() !== (c.city ?? "") ? { city: city.trim() || null } : {}),
    ...(niche !== (c.nicheMain ?? "") ? { nicheMain: niche || null } : {}),
    ...(type !== (c.accountType ?? "UNKNOWN") ? { accountType: type } : {}),
  };
  const dirty = Object.keys(changes).length > 0;

  const social = bioLinksFrom([...c.profiles.map((x) => x.url), ...c.links]);
  const notIn = c.status === "hidden" ? `Hidden by staff${c.hiddenReason ? `: ${c.hiddenReason}` : ""}` : !c.eligible && c.hiddenBecause.length ? `Not in search: ${c.hiddenBecause.map((r) => HIDDEN[r] ?? r.replace(/_/g, " ")).join(", ")}` : null;
  const card = "rounded-xl border border-slate-200/80 p-4 sm:p-5";
  const h3 = "mb-3 text-[12px] font-bold uppercase tracking-wider text-slate-500";

  return (
    <section aria-label={`Creator ${c.displayName}`} className="min-w-0 flex-1 space-y-4">
      {/* Identity bar */}
      <div className={`${card} bg-white shadow-[0_1px_8px_rgba(0,0,0,0.03)]`}>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar src={c.avatarUrl} name={c.displayName} size="h-[52px] w-[52px] text-[15px]" className="ring-2 ring-cyan-300/50" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[19px] font-bold leading-tight text-slate-900">{c.displayName}</h2>
              {top?.verified && <BadgeCheck className="h-4 w-4 text-sky-500" aria-label="Verified" />}
              {c.status === "hidden" ? <Badge tone="rose" dot>Hidden by staff</Badge> : c.eligible ? <Badge tone="emerald" dot>In customer search</Badge> : <Badge tone="amber" dot>Not in search</Badge>}
            </div>
            {notIn && <p className="mt-0.5 text-[12px] text-amber-800">{notIn}</p>}
            <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[12.5px] text-slate-600">
              <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-cyan-700" />{[c.city, c.publicCountry ?? top?.country].filter(Boolean).join(", ") || "Location unknown"}</span>
            </div>
          </div>
          {social.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500">Linked accounts:</span>
              <CreatorLinkIcons links={social} size="md" />
            </div>
          )}
        </div>
        {c.reports > 0 && <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"><strong>{c.reports} open customer report{c.reports === 1 ? "" : "s"}:</strong> {c.reportReasons.map((r) => REPORT_REASON[r] ?? r).join(", ") || "no reason given"}. Decide them under Reported Profiles.</p>}
      </div>

      {/* Connected profiles */}
      <div className={`${card} bg-white`}>
        <h3 className={h3}>Connected profiles</h3>
        <div className="grid gap-3 xl:grid-cols-2">
          {c.profiles.map((p) => (
            <div key={`${p.platform}:${p.handle}`} className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold capitalize text-slate-900">{p.platform} · <span className="normal-case">@{p.handle}</span></div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-slate-600">{p.followers === null ? "—" : fmtNum(p.followers)} {p.platform === "youtube" ? "subscribers" : "followers"}</span>
                    {p.countryStatus && <Badge tone={p.countryStatus === "pakistan" ? "emerald" : p.countryStatus === "foreign" ? "rose" : "amber"}>{p.countryStatus === "unknown" ? "Location unproven" : p.countryStatus}{p.country ? ` · ${p.country}` : ""}</Badge>}
                  </div>
                </div>
                <a href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex shrink-0 items-center gap-1 font-semibold text-cyan-700 hover:underline">Open <ExternalLink className="h-3 w-3" /></a>
              </div>
              {p.bio && <p className="mt-2 whitespace-pre-line italic text-slate-600">“{p.bio}”</p>}
            </div>
          ))}
        </div>
        {c.links.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500">Bio links:</span>
            {/* Staff review every link a creator lists (customers only ever see Instagram, TikTok and YouTube). */}
            <CreatorLinkIcons links={bioLinksFrom(c.links)} size="sm" all />
          </div>
        )}
        {/* Spec §20.5: every reviewer may ask for an advisory AI second opinion (ai_review.request, all staff roles). */}
        {c.status !== "trashed" && <div className="mt-4"><AiReviewRun key={c.id} creatorId={c.id} /></div>}
        {canEdit && c.status !== "trashed" && (
          <form className="mt-4 rounded-xl border border-cyan-100 bg-cyan-50/40 p-3.5" onSubmit={(e) => {
            e.preventDefault();
            void run(() => post("/social-links", { sourceUrl: linkedSourceUrl, profileUrl: linkedProfileUrl.trim(), ...(linkedPlatform !== "auto" ? { platform: linkedPlatform } : {}), reason: reason.trim() }), linkedPlatform === "facebook" || /facebook\.com|fb\.com/i.test(linkedProfileUrl) ? `Facebook page recorded for ${c.displayName}; MUSHIN does not collect Facebook data` : `Linked profile for ${c.displayName}; enrichment queued`)
              .then((ok) => { if (ok) { setLinkedProfileUrl(""); setLinkedPlatform("auto"); void qc.invalidateQueries({ queryKey: ["admin", "creators"] }); } });
          }}>
            <p className="text-xs font-bold text-slate-800">Add Other Socials</p>
            <p className="mt-1 text-[11px] text-slate-600">Use a public profile already in this creator’s record as evidence. URLs are detected automatically. For a bare @handle, select its platform. MUSHIN enriches only this submitted profile (a Facebook page is recorded but never collected); conflicting identities are blocked.</p>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              <select aria-label="Evidence profile" value={linkedSourceUrl} onChange={(e) => setLinkedSourceUrl(e.target.value)} className={field}>
                {c.profiles.map((p) => <option key={p.url} value={p.url}>{p.platform} · @{p.handle}</option>)}
              </select>
              <input aria-label="Linked social profile URL or handle" value={linkedProfileUrl} onChange={(e) => setLinkedProfileUrl(e.target.value)} placeholder="instagram.com/creator or @handle" className={field} />
              <select aria-label="Linked profile platform" value={linkedPlatform} onChange={(e) => setLinkedPlatform(e.target.value as typeof linkedPlatform)} className={field}>
                <option value="auto">Detect from URL</option>
                <option value="instagram">Instagram handle</option>
                <option value="tiktok">TikTok handle</option>
                <option value="youtube">YouTube handle</option>
                <option value="facebook">Facebook page name</option>
              </select>
            </div>
            <div className="mt-2 flex gap-2">
              <input aria-label="Reason this profile is linked" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Where the profile link was found (required)" className={`${field} font-normal`} />
              <button type="submit" disabled={busy || !c.profiles.length || linkedProfileUrl.trim().length < 1 || reason.trim().length < 12} className="shrink-0 rounded-xl bg-[#131b2e] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50">Add & enrich</button>
            </div>
          </form>
        )}
      </div>

      {/* Edit creator details */}
      <div className={`${card} bg-white`}>
        <h3 className={h3}>Edit creator details</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label className="block"><span className={label}>Creator name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={field} disabled={!canEdit} /></label>
          <label className="block"><span className={label}>City</span><input value={city} onChange={(e) => setCity(e.target.value)} maxLength={100} placeholder="e.g. Lahore" className={field} disabled={!canEdit} /></label>
          <label className="block"><span className={label}>Country code</span><input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} className={`${field} uppercase`} disabled={!canEdit} /></label>
          <label className="block"><span className={label}>Main niche</span>
            <select value={niche} onChange={(e) => setNiche(e.target.value)} className={field} disabled={!canEdit}>
              <option value="">Not decided</option>
              {NICHES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <label className="mt-4 block"><span className={label}>Proof for the country (link or note)</span>
          <div className="flex gap-2">
            <input value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={500} placeholder="e.g. YouTube About tab lists Pakistan, or +92 WhatsApp in bio" className={`${field} font-mono text-[12px] font-normal`} disabled={!canEdit} />
            {/^https?:\/\//.test(evidence) && <a href={evidence} target="_blank" rel="noreferrer noopener" className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50">Open <ExternalLink className="h-3.5 w-3.5" /></a>}
          </div>
        </label>
        <p className="mt-1.5 text-[11px] text-slate-500">Never from a name, a face or a language: only from a source you can point to.</p>
        <label className="mt-4 block"><span className={label}>Account type</span>
          <select value={type} onChange={(e) => setType(e.target.value)} className={field} disabled={!canEdit}>
            {ACCOUNT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        {canEdit && c.status !== "trashed" && (
          <>
            <label className="mt-4 block"><span className={label}>Activity log note (optional)</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Reason for edit…" className={`${field} font-normal`} />
            </label>
            <div className="mt-4 flex flex-wrap gap-3">
              <button type="button" disabled={busy || !dirty || needWhy} onClick={() => void run(() => post("", { ...changes, reason: why }, "PATCH"), `Saved ${c.displayName}`)} className="inline-flex items-center gap-2 rounded-xl bg-[#131b2e] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-black disabled:opacity-50"><Save className="h-4 w-4" />Save Profile Changes</button>
              <button type="button" disabled={busy || !/^[A-Z]{2}$/.test(country) || evidence.trim().length < 12} onClick={() => void run(() => post("/country", { country, evidence: evidence.trim() }), `Country set for ${c.displayName}`)} className="inline-flex items-center gap-2 rounded-xl bg-[#57dffe] px-4 py-2.5 text-[13px] font-bold text-[#001f26] hover:bg-[#4cd7f6] disabled:opacity-50"><UserCheck className="h-4 w-4" />{country === "PK" ? "Confirm Pakistan" : `Set country ${country}`}</button>
            </div>
          </>
        )}
        {!canEdit && <p className="mt-4 text-xs text-slate-500">Support staff can look; Admins make changes.</p>}
      </div>

      <CreatorContacts c={c} canEdit={canEdit} busy={busy} run={run} />
      <CreatorRate id={c.id} pkr={c.ratePerVideoPkr} canEdit={canManageRates} />
      {canEdit && <ApproachCreator id={c.id} name={c.displayName} hasEmail={c.contacts.some((k) => k.kind === "email" && k.status !== "invalid")} />}

      {/* Moderation actions */}
      {canEdit && c.status === "trashed" ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-[13px] text-rose-900">
          <div className="font-bold">{c.trashBanned ? "Banned and in Trash" : "In Trash"}{trashDaysLeft(c.trashedAt) !== null && ` · erased in ${trashDaysLeft(c.trashedAt)} day${trashDaysLeft(c.trashedAt) === 1 ? "" : "s"}`}</div>
          {c.trashReason && <p className="mt-1 text-xs">Reason: {c.trashReason}</p>}
          {c.trashBanned && <p className="mt-1 text-xs">Its profile links are blocked, so no search or import adds it again. Restoring lifts the block.</p>}
          <label className="mt-3 block"><span className={label}>Reason for restoring</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. Reached 10k followers" className={`${field} font-normal`} />
          </label>
          <button type="button" disabled={busy || needWhy} onClick={() => void run(() => post("/restore", { reason: why }), `${c.displayName} restored`)} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#131b2e] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-black disabled:opacity-50"><RotateCcw className="h-4 w-4" />Restore</button>
        </div>
      ) : canEdit ? (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-[0_-4px_16px_rgba(0,0,0,0.05)] backdrop-blur">
          {c.status === "hidden" ? (
            <button type="button" disabled={busy || needWhy} onClick={() => void run(() => post("/unhide", { reason: why }), "Back in customer view")} className="btn btn-outline">Unhide</button>
          ) : (
            <button type="button" disabled={busy || needWhy} onClick={() => void run(() => post("/hide", { reason: why }), "Hidden from customers")} className="btn btn-outline"><EyeOff className="h-4 w-4" />Hide from customers</button>
          )}
          {c.organisationCategory && <button type="button" disabled={busy || needWhy} onClick={() => void run(() => post("/organisation-override", { reason: why }), `${c.displayName} is back in search`)} className="btn btn-soft">Mark as Person</button>}
          {c.isMinor && <button type="button" disabled={busy || needWhy} onClick={() => void run(() => post("/minor-override", { reason: why }), "Age flag cleared")} className="btn btn-soft"><ShieldOff className="h-4 w-4" />Clear Age Flag</button>}
          <span className="flex-1" />
          {/* Trash and Ban (owner, 23 Nov): restorable for 45 days, then erased. Ban also stops it ever being added again. */}
          <button
            type="button"
            disabled={busy || needWhy}
            onClick={async () => {
              if (await confirm({ title: `Move ${c.displayName} to Trash?`, body: `They leave every customer view now. You can restore them from Trash for ${TRASH_DAYS} days; after that they are erased for good.`, confirmLabel: "Move to Trash", destructive: true }))
                void run(() => post("/trash", { reason: why, ban: false }), `${c.displayName} moved to Trash`);
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />Move to Trash
          </button>
          <button
            type="button"
            disabled={busy || needWhy}
            onClick={async () => {
              if (await confirm({ title: `Trash and ban ${c.displayName}?`, body: `They go to Trash and their profile links are blocked: no search or import will ever add them again. You can restore them for ${TRASH_DAYS} days; after that they are erased and stay blocked.`, confirmLabel: "Trash and Ban", destructive: true }))
                void run(() => post("/trash", { reason: why, ban: true }), `${c.displayName} banned`);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            <Ban className="h-4 w-4" />Trash and Ban
          </button>
          <button
            type="button"
            disabled={busy || needWhy}
            onClick={async () => {
              if (await confirm({ title: `Erase ${c.displayName} now?`, body: "For data-removal requests: their profiles, contacts and history are erased at once, with no Trash period. This cannot be undone.", confirmLabel: "Erase now", destructive: true }))
                void run(() => post("/remove", { reason: why }), `${c.displayName} erased`);
            }}
            className="basis-full text-right text-[12px] font-semibold text-rose-700 underline-offset-2 hover:underline disabled:opacity-50"
          >
            Erase now (data removal)
          </button>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Approach from Creator Checks (owner, 6 Dec): staff email the creator from the MUSHIN mailbox; replies arrive in that
 * mailbox's inbox. The address itself is never shown here either.
 */
function ApproachCreator({ id, name, hasEmail }: { id: string; name: string; hasEmail: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await adminRequest(`/admin/v1/catalogue/creators/${id}/email`, z.object({ sent: z.literal(true) }), { method: "POST", body: { subject: subject.trim(), message: message.trim() } });
      toast.success(`Email sent to ${name}`, "Their reply arrives in the MUSHIN mailbox.");
      setOpen(false); setSubject(""); setMessage("");
    } catch (e) {
      toast.error("Couldn't send", errText(e));
    } finally {
      setBusy(false);
    }
  };
  const input = "w-full rounded-xl border border-slate-200 bg-[#f7f9fb] px-3.5 py-2.5 text-[13px] text-slate-900 focus:border-cyan-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-600/20";
  return (
    <section aria-label="Creator outreach" className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[12px] font-bold uppercase tracking-wider text-slate-500">Creator outreach</h3>
          <p className="mt-0.5 text-[12px] text-slate-600">Send an official email from MUSHIN. Replies arrive in the MUSHIN mailbox.</p>
        </div>
        {!open && <button type="button" disabled={!hasEmail} title={hasEmail ? undefined : "Add a working email under Contacts first"} onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-[#131b2e] px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-black disabled:opacity-50"><Send className="h-3.5 w-3.5" />Approach Creator</button>}
      </div>
      {open && (
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="block"><span className={label}>To</span><input value={`${name} (email on file)`} readOnly className={`${input} text-slate-600`} /></label>
            <label className="block"><span className={label}>From</span><input value="MUSHIN" readOnly className={`${input} text-slate-600`} /></label>
            {/* "On behalf of a customer workspace" is not built yet: staff send as MUSHIN only. */}
            <label className="block"><span className={label}>On behalf of</span><select disabled className={`${input} text-slate-600`}><option>None (MUSHIN direct)</option></select></label>
          </div>
          <label className="block"><span className={label}>Subject</span><input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="Campaign collaboration inquiry via MUSHIN" className={input} /></label>
          <label className="block"><span className={label}>Message</span><textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={5000} className={input} /></label>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-xl px-3.5 py-2 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
            <button type="submit" disabled={busy || subject.trim().length < 3 || message.trim().length < 10} className="inline-flex items-center gap-1.5 rounded-xl bg-[#131b2e] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-black disabled:opacity-50"><Send className="h-3.5 w-3.5" />{busy ? "Sending…" : "Send"}</button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Multi-service catalogue with source separation, publication control and immutable audit history. */
function CreatorRate({ id, pkr, canEdit }: { id: string; pkr: number | null; canEdit: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<CreatorRate | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [origin, setOrigin] = useState<"admin" | "creator">("admin");
  const [service, setService] = useState("Video");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("PKR");
  const [deliverables, setDeliverables] = useState("");
  const [terms, setTerms] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [publicationStatus, setPublicationStatus] = useState<"draft" | "published" | "archived">("draft");
  const [inquiryId, setInquiryId] = useState("");
  const [busy, setBusy] = useState(false);
  const rates = useQuery({ queryKey: ["admin", "creator-rates", id], queryFn: () => adminRequest(`/admin/v1/catalogue/creators/${id}/rates`, creatorRateListSchema) });
  const history = useQuery({ queryKey: ["admin", "creator-rate-history", id], queryFn: () => adminRequest(`/admin/v1/catalogue/creators/${id}/rate-history`, creatorRateHistorySchema), enabled: showHistory });
  const inquiries = useQuery({ queryKey: ["admin", "rate-questions"], queryFn: () => adminRequest("/admin/v1/catalogue/rate-questions", rateInquiryListSchema), enabled: origin === "creator" });

  const startNew = () => {
    setEditing(null); setOrigin("admin"); setService("Video"); setAmount(""); setCurrency("PKR"); setDeliverables(""); setTerms("");
    setInternalNotes(""); setPublicationStatus("draft"); setInquiryId(""); setShowForm(true);
  };
  const startEdit = (rate: CreatorRate) => {
    setEditing(rate); setOrigin(rate.origin === "creator" ? "creator" : "admin"); setService(rate.service); setAmount(rate.amountLabel ?? String(rate.amount));
    setCurrency(rate.currency); setDeliverables(rate.deliverables); setTerms(rate.terms); setInternalNotes("");
    setPublicationStatus(rate.publicationStatus); setInquiryId(rate.inquiryId ?? ""); setShowForm(true);
  };
  const save = async () => {
    const displayAmount = amount.trim();
    const firstNumber = displayAmount.match(/\d+(?:[,.]\d+)?/)?.[0]?.replace(/,/g, "") ?? "0";
    const shorthand = displayAmount.match(/\d+(?:[,.]\d+)?\s*([kKmM])\b/)?.[1]?.toLowerCase();
    const numericAmount = Number(firstNumber) * (shorthand === "k" ? 1000 : shorthand === "m" ? 1_000_000 : 1);
    const parsed = creatorRateInputV2Schema.safeParse({ id: editing?.id ?? null, origin, service, amount: numericAmount, amountLabel: displayAmount, currency,
      deliverables, terms, internalNotes: origin === "admin" ? internalNotes || null : null, publicationStatus, inquiryId: origin === "creator" ? inquiryId || null : null });
    if (!parsed.success) { toast.error("Check the rate details", parsed.error.issues[0]?.message); return; }
    setBusy(true);
    try {
      await adminRequest(`/admin/v1/catalogue/creators/${id}/rates`, z.object({ saved: z.literal(true) }), { method: "PUT", body: parsed.data });
      toast.success(`${service} rate saved as ${publicationStatus}`);
      setShowForm(false); setEditing(null);
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e) {
      toast.error("Rate not saved", errText(e));
    } finally {
      setBusy(false);
    }
  };
  const archive = async (rate: CreatorRate) => {
    if (!window.confirm(`Archive “${rate.service}” for this creator? The rate will stop appearing in the catalogue and its history will be retained.`)) return;
    setBusy(true);
    try {
      const input = creatorRateInputV2Schema.parse({ id: rate.id, origin: rate.origin === "legacy" ? "admin" : rate.origin,
        service: rate.service, amount: rate.amount, amountLabel: rate.amountLabel, currency: rate.currency, deliverables: rate.deliverables, terms: rate.terms,
        internalNotes: null, publicationStatus: "archived", inquiryId: rate.inquiryId });
      await adminRequest(`/admin/v1/catalogue/creators/${id}/rates`, z.object({ saved: z.literal(true) }), { method: "PUT", body: input });
      toast.success(`${rate.service} rate archived; its history was kept`);
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e) {
      toast.error("Rate not archived", errText(e));
    } finally { setBusy(false); }
  };
  return (
    <section aria-label="Creator rate catalogue" className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className={label}>Rate catalogue</span><div className="flex gap-2">
        <button type="button" onClick={() => setShowHistory((v) => !v)} className="btn btn-secondary btn-sm">{showHistory ? "Hide history" : "Rate history"}</button>
        {canEdit && <button type="button" onClick={startNew} className="btn btn-primary btn-sm">Add rate</button>}
      </div></div>
      {rates.isLoading ? <p className="text-xs text-slate-500">Loading rates…</p> : rates.isError ? <p role="alert" className="text-xs text-amber-800">Rates are available to Admin and the designated CEO account. {errText(rates.error)}</p> : rates.data?.rates.length ? <div className="space-y-2">
        {rates.data.rates.map((rate) => <div key={rate.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><div className="text-xs font-bold text-slate-800">{rate.service} · {rate.currency} {rate.amountLabel ?? rate.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}</div><div className="mt-1 flex gap-2 text-[10px] text-slate-500"><span>{rate.origin === "creator" ? "Creator-submitted" : rate.origin === "legacy" ? "Legacy · origin unknown" : "Administrator"}</span><span>· {rate.publicationStatus}</span></div></div>{canEdit && rate.origin !== "legacy" && <div className="flex gap-3"><button type="button" onClick={() => startEdit(rate)} className="text-xs font-semibold text-cyan-800 underline">Edit</button>{rate.publicationStatus !== "archived" && <button type="button" disabled={busy} onClick={() => void archive(rate)} className="text-xs font-semibold text-rose-700 underline disabled:opacity-50">Archive</button>}</div>}</div>
          {rate.deliverables && <p className="mt-1 text-[11px] text-slate-600">Deliverables: {rate.deliverables}</p>}{rate.terms && <p className="mt-1 text-[11px] text-slate-600">Terms: {rate.terms}</p>}
        </div>)}
      </div> : <p className="text-xs text-slate-500">No rate entries. {pkr === null ? "No legacy price recorded." : `Legacy display price: Rs ${fmtNum(pkr)} (authorship unknown).`}</p>}
      {showForm && <div className="mt-4 rounded-xl border border-cyan-200 bg-cyan-50/30 p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs">Source<select value={origin} onChange={(e) => { const next = e.target.value as "admin" | "creator"; setOrigin(next); if (next === "creator") setInternalNotes(""); }} className={`${field} mt-1`}><option value="admin">Administrator managed</option><option value="creator" disabled={!inquiries.data?.canReadReplies}>Creator submitted from outreach · CEO access</option></select></label>
          <label className="text-xs">Service<input value={service} onChange={(e) => setService(e.target.value)} maxLength={100} className={`${field} mt-1`} /></label>
          <label className="text-xs">Amount<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className={`${field} mt-1`} /></label>
          <label className="text-xs">Currency<input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0, 3))} maxLength={3} className={`${field} mt-1 uppercase`} /></label>
          <label className="text-xs">Publication<select value={publicationStatus} onChange={(e) => setPublicationStatus(e.target.value as typeof publicationStatus)} className={`${field} mt-1`}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
          {origin === "creator" && <label className="text-xs">Reply that contains this price<select value={inquiryId} onChange={(e) => setInquiryId(e.target.value)} className={`${field} mt-1`}><option value="">Select a replied rate inquiry</option>{(inquiries.data?.inquiries ?? []).filter((q) => q.creatorId === id && (q.status === "replied" || q.status === "priced")).map((q) => <option key={q.inquiryId} value={q.inquiryId}>{q.status} · {q.repliedAt ? new Date(q.repliedAt).toLocaleDateString() : q.name}</option>)}</select></label>}
          <label className="text-xs sm:col-span-2">Deliverables<textarea value={deliverables} onChange={(e) => setDeliverables(e.target.value)} maxLength={4000} rows={2} className={`${field} mt-1`} /></label>
          <label className="text-xs sm:col-span-2">Terms<textarea value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={4000} rows={2} className={`${field} mt-1`} /></label>
          {origin === "admin" && <label className="text-xs sm:col-span-2">Internal notes<textarea value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} maxLength={4000} rows={2} className={`${field} mt-1`} /></label>}
        </div>
        <div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setShowForm(false)} className="btn btn-secondary btn-sm">Cancel</button><button type="button" disabled={busy || !amount || (origin === "creator" && !inquiries.data?.canReadReplies)} onClick={() => void save()} className="btn btn-primary btn-sm"><Save className="h-3.5 w-3.5" />{busy ? "Saving…" : "Save rate"}</button></div>
      </div>}
      {showHistory && <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">{history.isLoading ? <p className="text-xs text-slate-500">Loading history…</p> : history.isError ? <p className="text-xs text-rose-700">{errText(history.error)}</p> : history.data?.history.length ? history.data.history.slice(0, 20).map((h, i) => <div key={`${h.rateId}:${h.recordedAt}:${i}`} className="rounded bg-slate-50 p-2 text-[10px] text-slate-600">{h.action} · {new Date(h.recordedAt).toLocaleString()} · {h.actorStaffId ?? "legacy/system"}<pre className="mt-1 whitespace-pre-wrap break-all">{JSON.stringify(h.snapshot, null, 2)}</pre></div>) : <p className="text-xs text-slate-500">No rate changes recorded yet.</p>}</div>}
    </section>
  );
}
