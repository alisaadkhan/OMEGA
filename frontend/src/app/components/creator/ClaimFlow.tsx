import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Link2Off, Upload } from "lucide-react";
import { PROOF_MAX_BYTES, type CreatorClaim, type VerificationMethodView } from "@mushin/contracts";
import { readImageFile, useClaimActions, useClaimLinkPreview, useCompleteOAuth, useStartClaim } from "../../api/creator";
import { ApiError } from "../../api/http";
import { PlatformIcon } from "../dashboard/PlatformIcon";
import { Avatar } from "../../ui/kit";
import { BTN_PRIMARY, BTN_QUIET, INPUT, LINK, Note, Section, StateChip, errorText, ErrorNote, useRetryWait } from "./parts";
import { CLAIM_STATE_COPY, METHOD_COPY, REASON_COPY } from "./copy";
import { clearClaimToken } from "./views";

type Relationship = "owner" | "authorized_manager";

function RelationshipChoice({ value, onChange }: { value: Relationship; onChange: (v: Relationship) => void }) {
  const opts = [
    ["owner", "Owner", "It is my own account: I run its brand deals and receive its payouts."],
    ["authorized_manager", "Authorized manager", "I manage brand deals for the creator (agency or manager). MUSHIN confirms with the creator first."],
  ] as const;
  return (
    <fieldset className="space-y-2.5">
      <legend className="mb-1 text-[14px] font-semibold text-[#0A0F24]">Whose account is it?</legend>
      {opts.map(([id, title, text]) => (
        <label key={id} className={`press flex cursor-pointer items-start gap-3.5 rounded-xl border p-4 ${value === id ? "border-[#0A0F24] bg-[#F8FAFC]" : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1]"}`}>
          <input type="radio" name="relationship" checked={value === id} onChange={() => onChange(id)} className="mt-0.5 h-4 w-4 accent-[#0A0F24]" aria-label={id === "owner" ? "It is my own account" : "I manage it for the creator (agency or manager)"} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2"><span className="text-[14px] font-semibold text-[#0A0F24]">{title}</span>{id === "owner" && <span className="rounded-full bg-[#ECFEFF] px-2 py-0.5 text-[11px] font-semibold text-[#0E7490]">Recommended</span>}</span>
            <span className="mt-1 block text-[13px] text-[#475569]">{text}</span>
          </span>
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
  const wait = useRetryWait(start.error);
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
        {start.error && <ErrorNote error={start.error} />}
        {blocked && verified && relationship === "owner" && (
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={relist} onChange={(e) => setRelist(e.target.checked)} className="mt-0.5" />
            <span>This is my own account. I asked MUSHIN to remove it, and I now want it listed again. It stays hidden from brands until I verify it.</span>
          </label>
        )}
        {start.data && <Note tone={start.data.outcome === "verified" || start.data.outcome === "auto_verified" ? "ok" : "info"}>{start.data.message}</Note>}
        <button type="submit" disabled={start.isPending || wait > 0 || url.trim().length < 5} className={BTN_PRIMARY}>{start.isPending ? "Adding…" : "Add account"}</button>
      </form>
    </Section>
  );
}

function CodeBox({ code, expiresAt, instructions }: { code: string; expiresAt: string; instructions: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={`pop-in rounded-xl border p-4 transition-colors ${copied ? "border-[#06B6D4] bg-[#ECFEFF]" : "border-[#E2E8F0] bg-[#F1F5F9]"}`}>
      <p className="text-[13px] text-[#475569]">{instructions}</p>
      <div className="mt-3 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <code className="select-all font-mono text-[16px] font-semibold tracking-wider text-[#0A0F24] tabular-nums">{code}</code>
        <button type="button" onClick={() => void navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })} className={BTN_QUIET}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}{copied ? "Copied!" : "Copy code"}
        </button>
      </div>
      <p className="mt-2 text-[12px] text-slate-600">Shown once. It works until {new Date(expiresAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.</p>
    </div>
  );
}

export function Method({ claim, method, note, option }: { claim: CreatorClaim; method: VerificationMethodView; note: string | null; option?: { letter: string; recommended: boolean } }) {
  const a = useClaimActions(claim.id);
  const file = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const copy = METHOD_COPY[method];
  const result = a.anchorCheck.data ?? a.bioCheck.data ?? a.screenshot.data;
  const error = a.anchorCheck.error ?? a.code.error ?? a.bioCheck.error ?? a.screenshot.error ?? a.oauthStart.error;
  // A 429 keeps every check button off until its countdown ends (no blind repeats).
  const wait = useRetryWait(error);
  const pending = a.anchorCheck.isPending || a.code.isPending || a.bioCheck.isPending || a.screenshot.isPending || a.oauthStart.isPending || wait > 0;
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
    <li className={option ? "list-none" : "rounded-xl border border-[#E2E8F0] p-4"}>
      <div className="flex flex-wrap items-center gap-2.5">
        <h4 className={option ? "text-[16px] font-semibold text-[#0A0F24]" : "text-sm font-bold text-slate-900"}>{option ? `Option ${option.letter}: ` : ""}{copy.title}</h4>
        {option?.recommended && <span className="rounded-full bg-[#ECFEFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#0E7490]">Recommended</span>}
      </div>
      <p className="mt-1 text-[14px] text-[#475569]">{copy.how}</p>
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
        {method === "tier3c_bio_code" && (openCode || a.code.data) && <button type="button" disabled={pending} onClick={() => a.bioCheck.mutate()} className={BTN_PRIMARY}>{a.bioCheck.isPending ? "Checking bio…" : "I've added it — check now →"}</button>}
        {method === "tier3d_screenshot" && (
          <>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose a screenshot" onChange={(e) => void pick(e.target.files?.[0])} />
            <button type="button" disabled={pending} onClick={() => file.current?.click()} className={BTN_PRIMARY}><Upload className="h-4 w-4" aria-hidden />Send a screenshot</button>
          </>
        )}
      </div>
      {a.code.data && a.code.variables === method && <div className="mt-3"><CodeBox {...a.code.data} /></div>}
      {openCode && !a.code.data && <p className="mt-2 text-[12px] text-slate-500">You have a code waiting until {new Date(openCode.expiresAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.</p>}
      {(error || fileError) && <div className="mt-3">{fileError ? <Note tone="error">{fileError}</Note> : <ErrorNote error={error} />}</div>}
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

const CARD = "pop-in rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm sm:p-8";

/** /creator/claim?t=…: the link from MUSHIN's email. Valid, different email, or expired / already used (owner's mockup, 30 Dec). */
export function ClaimLinkPage({ token, onDone }: { token: string | null; onDone: () => void }) {
  const preview = useClaimLinkPreview(token);
  const start = useStartClaim();
  const wait = useRetryWait(start.error);
  const [relationship, setRelationship] = useState<Relationship>("owner");
  const p = preview.data;
  // Once claimed, the link is used up and its preview reloads as an error: the success view must stay (e2e, 31 Dec).
  const expired = !start.data && (!token || (preview.error instanceof ApiError && [400, 404, 409, 410, 422].includes(preview.error.status)));
  if (expired) {
    return (
      <section className={`${CARD} text-center`} aria-labelledby="claim-h">
        <span className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"><Link2Off className="h-7 w-7" aria-hidden /></span>
        <h1 id="claim-h" className="text-[20px] font-semibold text-[#0A0F24]">{token ? "This claim link has expired" : "Claim link"}</h1>
        <p className="mx-auto mt-2 max-w-[380px] text-[14px] text-[#475569]">{token ? errorText(preview.error) ?? "For your security, claim links stop working once used or after a while." : "This page needs the link from MUSHIN's email."} You can still confirm your account by its profile link.</p>
        <button type="button" onClick={onDone} className={`${BTN_PRIMARY} mt-6 w-full`}>Go to my portal →</button>
      </section>
    );
  }
  return (
    <section className={CARD} aria-labelledby="claim-h">
      {preview.isPending && <div className="space-y-4" role="status" aria-label="Checking the link"><div className="skeleton h-6 w-40 rounded-lg" /><div className="skeleton h-8 w-3/4 rounded-lg" /><div className="skeleton h-20 rounded-xl" /></div>}
      {preview.error && !start.data && <ErrorNote error={preview.error} />}
      {start.data && !p && (
        <div className="space-y-3">
          <Note tone={start.data.outcome === "verified" ? "ok" : "info"}>{start.data.message}</Note>
          <button type="button" onClick={onDone} className={`${BTN_PRIMARY} w-full`}>Open my portal</button>
        </div>
      )}
      {p && (
        <div className="space-y-6">
          <div className="space-y-2">
            {p.emailMatch === "match" ? <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFEFF] px-2.5 py-1 text-[11px] font-semibold text-[#0E7490]"><Check className="h-3.5 w-3.5" aria-hidden />Valid claim invite</span>
              : <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFBEB] px-2.5 py-1 text-[11px] font-semibold text-[#92400E]">Different email signed in</span>}
            <h1 id="claim-h" className="text-[20px] font-semibold text-[#0A0F24] sm:text-[24px]">Claim your MUSHIN profile</h1>
            <p className="text-[14px] text-[#475569]">Brands found you on MUSHIN. Claim the profile to add your rates, audience and past work, and receive protected payouts.</p>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <Avatar name={p.displayName} src={p.avatarUrl} size={44} />
              <div className="min-w-0">
                <p className="flex items-center gap-2 truncate text-[16px] font-semibold text-[#0A0F24]"><PlatformIcon platform={p.platform} />{p.displayName}</p>
                <p className="truncate text-[13px] text-[#475569] tabular-nums">@{p.handle}{p.followerBand ? ` · ${p.followerBand} followers` : ""}</p>
              </div>
            </div>
            {p.maskedEmail && <div className="shrink-0 text-right"><span className="block text-[11px] font-semibold text-[#475569]">Invite email</span><span className="font-mono text-[12px] font-semibold text-[#0A0F24]">{p.maskedEmail}</span></div>}
          </div>
          {p.alreadyClaimed && <Note tone="warn">Someone has already verified this profile. If it is yours, continue: MUSHIN will review both claims.</Note>}
          {p.emailMatch === "match" ? (
            <Note tone="ok">You are signed in with the address MUSHIN wrote to, so this verifies at once.</Note>
          ) : (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFBEB] p-4 text-[13px] text-[#92400E]">
              <p className="text-[14px] font-semibold">Why it is not confirmed at once</p>
              <p className="mt-1">MUSHIN wrote to {p.maskedEmail ?? "another address"}, and you are signed in with a different or unconfirmed address. You can still claim it; you then confirm it another way (a bio code or a screenshot), which protects the payouts.</p>
            </div>
          )}
          <RelationshipChoice value={relationship} onChange={setRelationship} />
          {start.error && <ErrorNote error={start.error} />}
          {start.data ? (
            <div className="space-y-3">
              <Note tone={start.data.outcome === "verified" ? "ok" : "info"}>{start.data.message}</Note>
              <button type="button" onClick={onDone} className={`${BTN_PRIMARY} w-full`}>Open my portal</button>
            </div>
          ) : (
            <button type="button" disabled={start.isPending || wait > 0} onClick={() => start.mutate({ token, relationship }, { onSuccess: clearClaimToken })} className={`${BTN_PRIMARY} w-full`}>
              {start.isPending ? "Claiming…" : "Claim this profile"}
            </button>
          )}
          <p className="text-center text-[13px] text-[#475569]">Nothing is posted to your account.</p>
        </div>
      )}
    </section>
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
        : complete.error ? <ErrorNote error={complete.error} />
        : complete.data ? <Note tone={DONE.has(complete.data.claim.state) ? "ok" : "info"}>{complete.data.message}</Note>
        : <Note tone="warn">This page is opened by the platform after you sign in there.</Note>}
      <div className="mt-4"><button type="button" onClick={onDone} className={BTN_PRIMARY}>Back to my portal</button></div>
    </Section>
  );
}
