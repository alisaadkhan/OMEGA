import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Upload } from "lucide-react";
import { PROOF_MAX_BYTES, type CreatorClaim, type VerificationMethodView } from "@mushin/contracts";
import { readImageFile, useClaimActions, useClaimLinkPreview, useCompleteOAuth, useStartClaim } from "../../api/creator";
import { ApiError } from "../../api/http";
import { PlatformIcon } from "../dashboard/PlatformIcon";
import { Avatar } from "../../ui/kit";
import { BTN_CYAN, BTN_PRIMARY, BTN_QUIET, INPUT, LINK, Note, Section, StateChip, errorText } from "./parts";
import { CLAIM_STATE_COPY, METHOD_COPY, REASON_COPY } from "./copy";
import { clearClaimToken } from "./views";

type Relationship = "owner" | "authorized_manager";

function RelationshipChoice({ value, onChange }: { value: Relationship; onChange: (v: Relationship) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-[13px] font-semibold text-slate-800">Whose account is it?</legend>
      {([["owner", "It is my own account"], ["authorized_manager", "I manage it for the creator (agency or manager)"]] as const).map(([id, text]) => (
        <label key={id} className="flex cursor-pointer items-center gap-2 text-sm text-slate-800">
          <input type="radio" name="relationship" checked={value === id} onChange={() => onChange(id)} className="h-4 w-4 accent-[#0E7490]" />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

/** Add a social account by its link: a listed profile is claimed; a new one is added hidden until it is verified. */
export function AddAccount({ verified }: { verified: boolean }) {
  const [url, setUrl] = useState("");
  const [relationship, setRelationship] = useState<Relationship>("owner");
  const [relist, setRelist] = useState(false);
  const start = useStartClaim();
  // A link on the do-not-re-add list: its owner can ask, in so many words, to be listed again (owner, 28 Dec).
  const blocked = start.error instanceof ApiError && start.error.reason === "do_not_re_add";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (url.trim().length < 5) return;
    const again = blocked && relist && relationship === "owner";
    start.mutate({ url: url.trim(), relationship, ...(again ? { relist: true as const } : {}) }, { onSuccess: () => { setUrl(""); setRelist(false); } });
  };
  return (
    <Section title={verified ? "Add another account" : "Add your account"} sub="Paste the link to your Instagram, TikTok, YouTube or Facebook profile. Nothing is posted to it.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-slate-800">Profile link</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.instagram.com/yourname" inputMode="url" autoComplete="url" maxLength={500} className={INPUT} />
        </label>
        <RelationshipChoice value={relationship} onChange={setRelationship} />
        {start.error && <Note tone="error">{errorText(start.error)}</Note>}
        {blocked && verified && relationship === "owner" && (
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={relist} onChange={(e) => setRelist(e.target.checked)} className="mt-0.5" />
            <span>This is my own account. I asked MUSHIN to remove it, and I now want it listed again. It stays hidden from brands until I verify it.</span>
          </label>
        )}
        {start.data && <Note tone={start.data.outcome === "verified" || start.data.outcome === "auto_verified" ? "ok" : "info"}>{start.data.message}</Note>}
        <button type="submit" disabled={start.isPending || url.trim().length < 5} className={BTN_PRIMARY}>{start.isPending ? "Adding…" : "Add account"}</button>
      </form>
    </Section>
  );
}

function CodeBox({ code, expiresAt, instructions }: { code: string; expiresAt: string; instructions: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-[#06B6D4]/40 bg-[#ecfeff] p-4">
      <p className="text-[13px] text-slate-700">{instructions}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="rounded-lg bg-white px-3 py-1.5 font-mono text-lg font-bold tracking-wider text-[#0A0F24] tabular-nums">{code}</code>
        <button type="button" onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true))} className={BTN_QUIET}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-2 text-[12px] text-slate-600">Shown once. It works until {new Date(expiresAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.</p>
    </div>
  );
}

function Method({ claim, method, note }: { claim: CreatorClaim; method: VerificationMethodView; note: string | null }) {
  const a = useClaimActions(claim.id);
  const file = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const copy = METHOD_COPY[method];
  const pending = a.anchorCheck.isPending || a.code.isPending || a.bioCheck.isPending || a.screenshot.isPending || a.oauthStart.isPending;
  const result = a.anchorCheck.data ?? a.bioCheck.data ?? a.screenshot.data;
  const error = a.anchorCheck.error ?? a.code.error ?? a.bioCheck.error ?? a.screenshot.error ?? a.oauthStart.error;
  const pick = async (f: File | undefined) => {
    setFileError(null);
    if (!f) return;
    try {
      a.screenshot.mutate(await readImageFile(f, PROOF_MAX_BYTES));
    } catch (e) {
      setFileError(errorText(e));
    }
  };
  const openCode = claim.openCode?.method === method ? claim.openCode : null;
  return (
    <li className="rounded-xl border border-slate-200 p-4">
      <h4 className="text-sm font-bold text-slate-900">{copy.title}</h4>
      <p className="mt-0.5 text-[13px] text-slate-600">{copy.how}</p>
      {note && <p className="mt-1 text-[12px] text-slate-500">{note}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {method === "tier3a_anchor_link" && <button type="button" disabled={pending} onClick={() => a.anchorCheck.mutate()} className={BTN_PRIMARY}>Check the link</button>}
        {method === "tier2_oauth" && (
          <button type="button" disabled={pending} onClick={() => a.oauthStart.mutate(undefined, { onSuccess: (r) => window.location.assign(r.url) })} className={BTN_PRIMARY}>
            <ExternalLink className="h-4 w-4" aria-hidden />Sign in with {claim.platform === "youtube" ? "Google" : "the platform"}
          </button>
        )}
        {(method === "tier3b_dm" || method === "tier3c_bio_code") && (
          <button type="button" disabled={pending} onClick={() => a.code.mutate(method)} className={openCode ? BTN_QUIET : BTN_PRIMARY}>{openCode ? "Make a new code" : "Get a code"}</button>
        )}
        {method === "tier3c_bio_code" && (openCode || a.code.data) && <button type="button" disabled={pending} onClick={() => a.bioCheck.mutate()} className={BTN_CYAN}>I added it: check my bio</button>}
        {method === "tier3d_screenshot" && (
          <>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose a screenshot" onChange={(e) => void pick(e.target.files?.[0])} />
            <button type="button" disabled={pending} onClick={() => file.current?.click()} className={BTN_PRIMARY}><Upload className="h-4 w-4" aria-hidden />Send a screenshot</button>
          </>
        )}
      </div>
      {a.code.data && a.code.variables === method && <div className="mt-3"><CodeBox {...a.code.data} /></div>}
      {openCode && !a.code.data && <p className="mt-2 text-[12px] text-slate-500">You have a code waiting until {new Date(openCode.expiresAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.</p>}
      {(error || fileError) && <div className="mt-3"><Note tone="error">{fileError ?? errorText(error)}</Note></div>}
      {result && <div className="mt-3"><Note tone={result.claim.state === "verified_anchor" || result.claim.state === "auto_verified_via_anchor" ? "ok" : "info"}>{result.message}</Note></div>}
    </li>
  );
}

const DONE = new Set(["verified_anchor", "auto_verified_via_anchor"]);
const CLOSED = new Set(["disputed_claim", "rejected", "suspended"]);

/** One claimed account: its status, why, and the ways to verify it that apply right now. */
export function ClaimCard({ claim }: { claim: CreatorClaim }) {
  const [open, setOpen] = useState(!DONE.has(claim.state) && !CLOSED.has(claim.state) && claim.state !== "pending_review");
  const usable = claim.options.filter((o) => o.available);
  const unavailable = claim.options.filter((o) => !o.available && o.note);
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={claim.displayName} src={claim.avatarUrl} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <PlatformIcon platform={claim.platform} />
            <a href={claim.url} target="_blank" rel="noreferrer noopener" className={`${LINK} truncate`}>@{claim.handle}</a>
            {claim.isAnchor && <span className="rounded-full bg-[#0A0F24] px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-white">Main account</span>}
            {claim.relationship === "authorized_manager" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">You manage it</span>}
          </div>
          <p className="mt-0.5 text-[12.5px] text-slate-600">{claim.displayName}{claim.followerBand ? <> · <span className="tabular-nums">{claim.followerBand}</span> followers</> : claim.platform === "facebook" ? " · followers not measured" : ""}</p>
        </div>
        <StateChip state={claim.state} />
      </div>
      <p className="mt-3 text-[13px] text-slate-700">{CLAIM_STATE_COPY[claim.state].help}</p>
      {claim.stateReason && REASON_COPY[claim.stateReason] && <p className="mt-1 text-[12.5px] text-slate-600">{REASON_COPY[claim.stateReason]}</p>}
      {!DONE.has(claim.state) && !CLOSED.has(claim.state) && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={LINK}>{open ? "Hide ways to verify" : "Ways to verify"}</button>
          {open && (
            <>
              {usable.length === 0 ? <p className="mt-2 text-[13px] text-slate-600">No method is open for this account right now. MUSHIN staff will help: contact support.</p> : (
                <ul className="mt-3 space-y-3">{usable.map((o) => <Method key={o.method} claim={claim} method={o.method} note={o.note} />)}</ul>
              )}
              {unavailable.length > 0 && (
                <ul className="mt-3 space-y-1 text-[12px] text-slate-500">{unavailable.map((o) => <li key={o.method}>{METHOD_COPY[o.method].title}: {o.note}</li>)}</ul>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}

/** /creator/claim?t=…: the link from MUSHIN's email. Shows the profile, then claims it with that link. */
export function ClaimLinkPage({ token, onDone }: { token: string | null; onDone: () => void }) {
  const preview = useClaimLinkPreview(token);
  const start = useStartClaim();
  const [relationship, setRelationship] = useState<Relationship>("owner");
  const p = preview.data;
  if (!token) return <Section title="Claim link"><Note tone="warn">This page needs the link from MUSHIN's email. You can still add your account by its profile link.</Note><div className="mt-4"><button type="button" onClick={onDone} className={BTN_PRIMARY}>Go to my portal</button></div></Section>;
  return (
    <Section title="Claim your MUSHIN profile" sub="Brands found you on MUSHIN. Claim the profile to add your rates, audience and past work.">
      {preview.isPending && <p className="text-sm text-slate-500" role="status">Checking the link…</p>}
      {preview.error && <Note tone="error">{errorText(preview.error)}</Note>}
      {p && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-4">
            <Avatar name={p.displayName} src={p.avatarUrl} size={48} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-bold text-slate-900"><PlatformIcon platform={p.platform} />@{p.handle}</div>
              <p className="text-[13px] text-slate-600">{p.displayName}{p.followerBand ? <> · <span className="tabular-nums">{p.followerBand}</span> followers</> : null}</p>
            </div>
          </div>
          {p.alreadyClaimed && <Note tone="warn">Someone has already verified this profile. If it is yours, continue: MUSHIN will review both claims.</Note>}
          {p.emailMatch === "match" ? (
            <Note tone="ok">You are signed in with the address MUSHIN wrote to{p.maskedEmail ? ` (${p.maskedEmail})` : ""}, so this verifies at once.</Note>
          ) : (
            <Note tone="info">MUSHIN wrote to {p.maskedEmail ?? "another address"}. You are signed in with a different or unconfirmed address, so you will verify with another method after claiming.</Note>
          )}
          <RelationshipChoice value={relationship} onChange={setRelationship} />
          {start.error && <Note tone="error">{errorText(start.error)}</Note>}
          {start.data ? (
            <div className="space-y-3">
              <Note tone={start.data.outcome === "verified" ? "ok" : "info"}>{start.data.message}</Note>
              <button type="button" onClick={onDone} className={BTN_PRIMARY}>Open my portal</button>
            </div>
          ) : (
            <button type="button" disabled={start.isPending} onClick={() => start.mutate({ token, relationship }, { onSuccess: clearClaimToken })} className={BTN_PRIMARY}>
              {start.isPending ? "Claiming…" : "Claim this profile"}
            </button>
          )}
        </div>
      )}
    </Section>
  );
}

/** /creator/oauth/callback: the platform sends the person back here; the code is used once and taken out of the address. */
export function OAuthReturn({ onDone }: { onDone: () => void }) {
  const complete = useCompleteOAuth();
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const sent = useRef(false);
  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
    const code = params.get("code");
    const state = params.get("state");
    if (code && state && !sent.current) {
      sent.current = true;
      complete.mutate({ code, state });
    }
  }, [params, complete]);
  const denied = params.get("error");
  return (
    <Section title="Platform sign-in">
      {denied ? <Note tone="warn">The sign-in was cancelled. Nothing was changed; you can try again or use another method.</Note>
        : complete.isPending ? <p className="text-sm text-slate-500" role="status">Checking your account…</p>
        : complete.error ? <Note tone="error">{errorText(complete.error)}</Note>
        : complete.data ? <Note tone={DONE.has(complete.data.claim.state) ? "ok" : "info"}>{complete.data.message}</Note>
        : <Note tone="warn">This page is opened by the platform after you sign in there.</Note>}
      <div className="mt-4"><button type="button" onClick={onDone} className={BTN_PRIMARY}>Back to my portal</button></div>
    </Section>
  );
}
