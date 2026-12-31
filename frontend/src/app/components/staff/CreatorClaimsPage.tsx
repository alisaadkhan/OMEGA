import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  leakageListSchema, staffClaimListSchema, staffDemographicsListSchema,
  type DemographicsBreakdown, type StaffClaim,
} from "@mushin/contracts";
import { adminBlobUrl, adminRequest } from "../../admin/adminApi";
import { Badge, Card, CardTitle, DataTable, Drawer, Empty, PageHeader, Pills, errText, fmtWhen, type Tone } from "./kit";

/**
 * Creator portal queues (Stage 2): ownership claims, creator-reported audiences and contact details shared in messages.
 * Every decision is checked again by the server (permissions, two-factor sign-in) and written to the audit log.
 */
type ClaimFilter = "pending_review" | "auto_verified" | "managers" | "disputed" | "rejected";
const FILTERS: { id: ClaimFilter; label: string }[] = [
  { id: "pending_review", label: "Waiting" },
  { id: "auto_verified", label: "Linked automatically" },
  { id: "managers", label: "Managers" },
  { id: "disputed", label: "Disputed" },
  { id: "rejected", label: "Rejected" },
];
export const STATE_LABEL: Record<StaffClaim["state"], { label: string; tone: Tone }> = {
  unverified: { label: "Not verified", tone: "slate" },
  pending_review: { label: "Waiting for review", tone: "amber" },
  verified_anchor: { label: "Verified", tone: "emerald" },
  linked_pending: { label: "Linked, not verified", tone: "slate" },
  auto_verified_via_anchor: { label: "Verified through linked account", tone: "emerald" },
  disputed_claim: { label: "Disputed", tone: "rose" },
  rejected: { label: "Rejected", tone: "rose" },
  suspended: { label: "Frozen", tone: "rose" },
};
export const METHOD_LABEL: Record<string, string> = {
  tier1_email: "Email link", tier2_oauth: "Platform sign-in", tier3a_anchor_link: "Link back to a verified account",
  tier3b_dm: "Message code", tier3c_bio_code: "Bio code", tier3d_screenshot: "Screenshot", staff_decision: "Staff decision",
};
const REASON: Record<string, string> = {
  lookalike_handle: "The handle looks like another listed creator's.",
  protected_minor: "Protected minor: only staff can verify.",
  shared_link_hub: "The link page lists many creators (agency page).",
  another_verified_owner: "Another person already verified this account.",
  manager_request: "Asks to manage the account for the creator.",
  anchor_link_one_way: "Only the claimant's verified account links here; this account does not link back. Ask for a bio code or a settings screenshot.",
  anchor_link_match: "This account's bio links to the claimant's verified account. Check it reads as the same person, not a mention of someone else.",
  anchor_link_check: "Link-in-bio page not read automatically: open it and look for a link back to the verified account.",
};
const ok = z.object({ ok: z.boolean() }).passthrough();

function ProofImage({ path, alt }: { path: string; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    adminBlobUrl(path).then((u) => { url = u; setSrc(u); }, (e: unknown) => setError(errText(e) ?? "Could not load the image."));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [path]);
  if (error) return <p className="text-xs font-semibold text-rose-700">{error}</p>;
  return src ? <img src={src} alt={alt} className="max-h-[420px] w-full rounded-xl border border-slate-200 object-contain" /> : <p className="text-xs text-slate-500" role="status">Loading the image…</p>;
}

function Reason({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Reason (kept in the audit log)</span>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={500} rows={2} placeholder={placeholder}
        className="w-full rounded-xl border border-slate-200 p-3 text-sm focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-600/20" />
    </label>
  );
}

function ClaimDrawer({ c, onClose }: { c: StaffClaim; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [dmCode, setDmCode] = useState("");
  const shot = c.attempts.find((a) => a.hasImage);
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject" | "freeze" | "unfreeze" | "mark_impersonator") =>
      // The DM code is proof for Approve only (owner, 31 Dec): Reject, Freeze and the others never send it, so a code
      // half-typed in the box cannot block them.
      adminRequest(`/admin/v1/creator-claims/${c.id}/decision`, ok, { method: "POST", body: { decision, reason: reason.trim(), ...(decision === "approve" && code ? { dmCode: code } : {}) } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin", "creator-claims"] }); onClose(); },
  });
  const code = dmCode.trim();
  const codeBad = code !== "" && !/^MUSHIN-[A-Z0-9]{6}$/i.test(code);
  const can = reason.trim().length >= 3 && !decide.isPending;
  const s = STATE_LABEL[c.state];
  const btn = "rounded-xl px-3.5 py-2 text-sm font-bold disabled:opacity-40";
  return (
    <Drawer eyebrow="Creator claim" title={`@${c.handle} · ${c.platform}`} sub={`${c.creatorName} · started ${fmtWhen(c.createdAt)}`} onClose={onClose}>
      <dl className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
        {[
          ["Status", <Badge key="s" tone={s.tone} dot>{s.label}</Badge>],
          ["Why it is here", c.stateReason ? REASON[c.stateReason] ?? c.stateReason : "—"],
          ["Claimed by", `${c.claimant.email}${c.relationship === "authorized_manager" ? " (manager)" : ""}`],
          ["Their other claims", String(c.claimant.otherClaims)],
          ["Other people claiming it", String(c.otherClaimants)],
          ["Profile", <a key="u" href={c.url} target="_blank" rel="noreferrer noopener" className="font-semibold text-[#0E7490] underline">Open on {c.platform}</a>],
        ].map(([k, v]) => (
          <div key={String(k)} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="break-all text-right font-semibold text-slate-900">{v}</dd></div>
        ))}
      </dl>
      {c.protectedMinor && <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">This creator is a protected minor. Approve only with a guardian's documented consent; messages stay closed until then.</p>}
      <section>
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Attempts</h3>
        {c.attempts.length === 0 ? <p className="text-xs text-slate-500">No verification attempts yet.</p> : (
          <ol className="space-y-2">
            {c.attempts.map((a) => (
              <li key={a.id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex justify-between gap-2 font-semibold text-slate-900"><span>{METHOD_LABEL[a.method] ?? a.method}</span><span className="text-slate-500">{a.result.replace(/_/g, " ")}</span></div>
                <div className="mt-0.5 text-[11px] text-slate-500">{fmtWhen(a.at)}{a.reviewedBy ? ` · by ${a.reviewedBy}` : ""}</div>
                {a.detail && <p className="mt-1 text-xs text-slate-600">{a.detail}</p>}
                {a.sourceUrl && <a href={a.sourceUrl} target="_blank" rel="noreferrer noopener" className="mt-1 block break-all text-xs text-[#0E7490] underline">{a.sourceUrl}</a>}
              </li>
            ))}
          </ol>
        )}
      </section>
      {shot && <section><h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Screenshot sent</h3><ProofImage path={`/admin/v1/creator-claims/attempts/${shot.id}/image`} alt={`Screenshot sent for @${c.handle}`} /></section>}
      <section className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">Code the creator sent by message (optional, for Approve)</span>
          <input value={dmCode} onChange={(e) => setDmCode(e.target.value.toUpperCase())} placeholder="MUSHIN-XXXXXX" maxLength={13}
            aria-invalid={codeBad} aria-describedby="dm-code-help"
            className={`w-full rounded-xl border px-3 py-2 font-mono text-sm tabular-nums focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-600/20 ${codeBad ? "border-rose-300" : "border-slate-200"}`} />
          <span id="dm-code-help" className={`mt-1 block text-[11px] ${codeBad ? "font-semibold text-rose-700" : "text-slate-500"}`}>
            {codeBad ? "A message code looks like MUSHIN- and 6 letters or numbers. Fix it or clear the box to approve with other proof." : "Leave empty unless the creator proved ownership with a message code."}
          </span>
        </label>
        <Reason value={reason} onChange={setReason} placeholder="What you checked, e.g. settings page shows the same handle and email" />
        {reason.trim().length < 3 && <p className="text-[11px] text-slate-500">Type a reason (3 or more characters) to use the buttons.</p>}
        {decide.error && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(decide.error)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {c.state === "suspended" ? (
            <button type="button" disabled={!can} onClick={() => decide.mutate("unfreeze")} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>Unfreeze</button>
          ) : (
            <button type="button" disabled={!can} onClick={() => decide.mutate("freeze")} className={`${btn} border border-slate-200 text-slate-800 hover:bg-slate-50`}>Freeze</button>
          )}
          <button type="button" disabled={!can} onClick={() => decide.mutate("mark_impersonator")} className={`${btn} border border-rose-200 text-rose-700 hover:bg-rose-50`}>Impersonator</button>
          <button type="button" disabled={!can} onClick={() => decide.mutate("reject")} className={`${btn} border border-rose-200 text-rose-700 hover:bg-rose-50`}>Reject</button>
          <button type="button" disabled={!can || codeBad} onClick={() => decide.mutate("approve")} className={`${btn} bg-[#0E7490] text-white hover:bg-[#155e75]`}>Approve</button>
        </div>
      </section>
    </Drawer>
  );
}

/** Creator Claims: who says they own which social account, and the proof they sent. */
export function CreatorClaimsPage() {
  const [filter, setFilter] = useState<ClaimFilter>("pending_review");
  const [open, setOpen] = useState<StaffClaim | null>(null);
  const q = useQuery({ queryKey: ["admin", "creator-claims", filter], queryFn: () => adminRequest(`/admin/v1/creator-claims?filter=${filter}`, staffClaimListSchema), refetchInterval: 60_000 });
  const claims = q.data?.claims ?? [];
  const events = q.data?.securityEvents ?? [];
  return (
    <div>
      <PageHeader eyebrow="Creators" title="Creator Claims" sub="People who say a listed social account is theirs. Nothing is verified from a name, photo or bio alone." />
      <Card label="Creator claims">
        <CardTitle title="Claims" sub="Approve only with proof you can see: a screenshot of the account's own settings, a message code, or a bio code."
          right={<Pills<ClaimFilter> label="Claim queue" value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ id: f.id, label: <>{f.label}{q.data?.counts[f.id] ? <span className="ml-1 tabular-nums">({q.data.counts[f.id]})</span> : null}</> }))} />} />
        {q.isError ? <p className="p-4 text-sm text-rose-700">{errText(q.error)}</p> : claims.length === 0 ? (
          <Empty title="Nothing here" body="New claims that need a person appear here." />
        ) : (
          <DataTable head={["Account", "Creator", "Claimed by", "Method", "Updated", "Status"]} minWidth={820}>
            {claims.map((c) => (
              <tr key={c.id} onClick={() => setOpen(c)} onKeyDown={(e) => e.key === "Enter" && setOpen(c)} tabIndex={0} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 focus:bg-cyan-50 focus:outline-none">
                <td className="px-4 py-3 font-semibold text-slate-900">@{c.handle}<span className="block text-[11px] font-normal text-slate-500">{c.platform}</span></td>
                <td className="px-4 py-3">{c.creatorName}{c.protectedMinor && <span className="ml-1"><Badge tone="amber">Minor</Badge></span>}</td>
                <td className="px-4 py-3 text-slate-600">{c.claimant.email}{c.relationship === "authorized_manager" && <span className="block text-[11px] text-slate-500">Manager</span>}</td>
                <td className="px-4 py-3">{c.method ? METHOD_LABEL[c.method] : "—"}</td>
                <td className="px-4 py-3 text-slate-500 tabular-nums">{fmtWhen(c.updatedAt)}</td>
                <td className="px-4 py-3"><Badge tone={STATE_LABEL[c.state].tone} dot>{STATE_LABEL[c.state].label}</Badge></td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      {events.length > 0 && (
        <Card className="mt-6" label="Security notices">
          <CardTitle title="Security notices" sub="Logged only: no email is sent while outbound email is off." />
          <ul className="divide-y divide-slate-100 text-sm">
            {events.map((e) => <li key={e.id} className="flex justify-between gap-3 px-4 py-2.5"><span>{e.kind === "claim_email_mismatch" ? "A claim link was opened by a different email" : e.kind.replace(/_/g, " ")}{e.handle ? ` · @${e.handle}` : ""}</span><span className="text-slate-500 tabular-nums">{fmtWhen(e.at)}</span></li>)}
          </ul>
        </Card>
      )}
      {open && <ClaimDrawer c={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Shares({ b }: { b: DemographicsBreakdown }) {
  const groups: [string, { label: string; pct: number }[]][] = [["Countries", b.countries], ["Cities", b.cities], ["Ages", b.ages], ["Gender", b.gender]];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {groups.filter(([, g]) => g.length > 0).map(([name, g]) => (
        <div key={name} className="rounded-xl border border-slate-200 p-3">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">{name}</div>
          {g.map((x) => <div key={x.label} className="flex justify-between text-xs"><span>{x.label}</span><span className="font-semibold tabular-nums">{x.pct}%</span></div>)}
        </div>
      ))}
    </div>
  );
}

/** Demographics: creator-reported audiences with the insights screenshot, verified or rejected by staff. */
export function DemographicsQueuePage() {
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const q = useQuery({ queryKey: ["admin", "creator-demographics"], queryFn: () => adminRequest("/admin/v1/creator-demographics", staffDemographicsListSchema), refetchInterval: 60_000 });
  const items = q.data?.items ?? [];
  const open = items.find((i) => i.id === openId) ?? null;
  const decide = useMutation({
    mutationFn: (decision: "verify" | "reject") => adminRequest(`/admin/v1/creator-demographics/${openId}/decision`, ok, { method: "POST", body: { decision, note: note.trim() } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin", "creator-demographics"] }); setOpenId(null); setNote(""); },
  });
  return (
    <div>
      <PageHeader eyebrow="Creators" title="Demographics" sub="Audience breakdowns creators reported, with their insights screenshot. Verify only when the screenshot matches." />
      <Card label="Demographics waiting">
        {q.isError ? <p className="p-4 text-sm text-rose-700">{errText(q.error)}</p> : items.length === 0 ? <Empty title="Nothing waiting" body="Creators ask for a check from their portal." /> : (
          <DataTable head={["Account", "Creator", "Screenshot", "Sent"]} minWidth={620}>
            {items.map((i) => (
              <tr key={i.id} onClick={() => setOpenId(i.id)} onKeyDown={(e) => e.key === "Enter" && setOpenId(i.id)} tabIndex={0} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 focus:bg-cyan-50 focus:outline-none">
                <td className="px-4 py-3 font-semibold">@{i.handle}<span className="block text-[11px] font-normal text-slate-500">{i.platform}</span></td>
                <td className="px-4 py-3">{i.creatorName}</td>
                <td className="px-4 py-3">{i.hasProof ? <Badge tone="emerald">Attached</Badge> : <Badge tone="amber">Missing</Badge>}</td>
                <td className="px-4 py-3 text-slate-500 tabular-nums">{fmtWhen(i.updatedAt)}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      {open && (
        <Drawer eyebrow="Audience check" title={`@${open.handle} · ${open.platform}`} sub={open.creatorName} onClose={() => setOpenId(null)}>
          <Shares b={open.breakdown} />
          {open.hasProof && <ProofImage path={`/admin/v1/creator-demographics/${open.id}/proof`} alt={`Insights screenshot for @${open.handle}`} />}
          <Reason value={note} onChange={setNote} placeholder="The creator sees this note" />
          {decide.error && <p className="text-xs font-semibold text-rose-700" role="alert">{errText(decide.error)}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={note.trim().length < 3 || decide.isPending} onClick={() => decide.mutate("reject")} className="rounded-xl border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-40">Reject</button>
            <button type="button" disabled={note.trim().length < 3 || decide.isPending || !open.hasProof} onClick={() => decide.mutate("verify")} className="rounded-xl bg-[#0E7490] px-4 py-2 text-sm font-bold text-white hover:bg-[#155e75] disabled:opacity-40">Mark verified</button>
          </div>
        </Drawer>
      )}
    </div>
  );
}

const CONTEXT: Record<string, string> = { approach_message: "Brand message", creator_reply: "Creator reply", creator_bio: "Creator bio", portfolio: "Portfolio", order_message: "Order message", order_review: "Order review" };

/** Contact Sharing: contact details hidden from messages and profiles. Warnings are numbered; suspending is a separate, manual step. */
export function ContactSharingPage({ canDecide }: { canDecide: boolean }) {
  const qc = useQueryClient();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["admin", "conduct-leakage"], queryFn: () => adminRequest("/admin/v1/conduct/leakage", leakageListSchema), refetchInterval: 60_000 });
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: "warn" | "dismiss" }) =>
      adminRequest(`/admin/v1/conduct/leakage/${v.id}/decision`, z.object({ ok: z.boolean(), warnings: z.number().optional(), suspensionDue: z.boolean().optional() }), { method: "POST", body: { decision: v.decision, reason: (reasons[v.id] ?? "").trim() } }),
    onSuccess: (r) => {
      setNotice(r.suspensionDue ? `Warning ${r.warnings} recorded. This person has had more than two warnings: review the account for suspension in Users.` : r.warnings ? `Warning ${r.warnings} recorded.` : "Dismissed.");
      void qc.invalidateQueries({ queryKey: ["admin", "conduct-leakage"] });
    },
  });
  const events = q.data?.events ?? [];
  return (
    <div>
      <PageHeader eyebrow="Creators" title="Contact Sharing" sub="Phone numbers, emails and payment links were hidden before anyone saw them. Decide whether to warn the sender." />
      {notice && <p className="mb-4 rounded-xl bg-cyan-50 p-3 text-sm font-semibold text-[#0E7490]" role="status">{notice}</p>}
      <Card label="Hidden contact details">
        {q.isError ? <p className="p-4 text-sm text-rose-700">{errText(q.error)}</p> : events.length === 0 ? <Empty title="Nothing waiting" body="Hidden contact details appear here for review." /> : (
          <ul className="divide-y divide-slate-100">
            {events.map((e) => (
              <li key={e.id} className="space-y-2 px-4 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-slate-900">{e.email} <span className="font-normal text-slate-500">· {e.actor === "brand" ? "Brand" : "Creator"} · {CONTEXT[e.context] ?? e.context}</span></span>
                  <span className="flex items-center gap-2">{e.kinds.map((k) => <Badge key={k} tone="amber">{k.replace(/_/g, " ")}</Badge>)}<span className="text-xs text-slate-500 tabular-nums">{fmtWhen(e.at)}</span></span>
                </div>
                <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">{e.excerpt}</p>
                <p className="text-[11px] text-slate-500">Earlier warnings: <span className="font-semibold tabular-nums">{e.priorWarnings}</span></p>
                {canDecide ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <input aria-label={`Reason for ${e.email}`} value={reasons[e.id] ?? ""} onChange={(x) => setReasons({ ...reasons, [e.id]: x.target.value })} maxLength={500} placeholder="Reason"
                      className="min-w-[220px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-600/20" />
                    <button type="button" disabled={(reasons[e.id] ?? "").trim().length < 3 || decide.isPending} onClick={() => decide.mutate({ id: e.id, decision: "dismiss" })} className="rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-40">Dismiss</button>
                    <button type="button" disabled={(reasons[e.id] ?? "").trim().length < 3 || decide.isPending} onClick={() => decide.mutate({ id: e.id, decision: "warn" })} className="rounded-xl bg-[#0E7490] px-3.5 py-2 text-sm font-bold text-white hover:bg-[#155e75] disabled:opacity-40">Warn</button>
                  </div>
                ) : <p className="text-xs font-semibold text-slate-500">Admins decide warnings.</p>}
              </li>
            ))}
          </ul>
        )}
        {decide.error && <p className="p-4 text-xs font-semibold text-rose-700" role="alert">{errText(decide.error)}</p>}
      </Card>
    </div>
  );
}
