import { useEffect, useRef, useState } from "react";
import { Lock, Plus, Star, Trash2, Upload } from "lucide-react";
import { PROOF_MAX_BYTES, type CreatorPortalData, type CreatorRateTier, type DemographicsBreakdown } from "@mushin/contracts";
import { readImageFile, useCreatorOwnReviews, usePortalSaves } from "../../api/creator";
import { RatingBadge } from "../orders/Reviews";
import { PlatformIcon } from "../dashboard/PlatformIcon";
import { BTN_PRIMARY, BTN_QUIET, ChipList, INPUT, Note, Section, errorText, ErrorNote, useRetryWait } from "./parts";

/** Saved as a draft until an account is verified; then it is published (contact details hidden from brands). */
function DraftNote({ staged, verified }: { staged: boolean; verified: boolean }) {
  if (!verified) return <Note tone="info">Saved as a draft. It is published when you verify one account.</Note>;
  return staged ? <Note tone="warn">A draft is waiting to publish.</Note> : null;
}
const Locked = () => (
  <p className="flex items-start gap-2 text-[12.5px] text-slate-600"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />Followers, engagement, badges and age checks are measured by MUSHIN and cannot be edited here.</p>
);
const label = "mb-1 block text-[13px] font-semibold text-slate-800";

export function ProfileEditor({ data, verified, readOnly }: { data: CreatorPortalData; verified: boolean; readOnly: boolean }) {
  const f = data.profile.fields;
  const save = usePortalSaves().profile;
  const wait = useRetryWait(save.error);
  const [bio, setBio] = useState(f.bio ?? "");
  const [languages, setLanguages] = useState(f.languages ?? []);
  const [city, setCity] = useState(f.city ?? "");
  const [country, setCountry] = useState(f.country ?? "PK");
  const [niches, setNiches] = useState(f.niches ?? []);
  const [brandSafety, setBrandSafety] = useState(f.brandSafety ?? []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate({ bio: bio.trim() || null, languages, city: city.trim() || null, country: /^[A-Z]{2}$/.test(country) ? country : null, niches, brandSafety });
  };
  return (
    <Section title="Profile details" sub="Shown at the top of your media kit, in your own words.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Locked />
        <label className="block">
          <span className={label}>Bio</span>
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={1000} rows={4} disabled={readOnly} className={INPUT} placeholder="What you make, for whom, and what brands get" />
          <span className="mt-1 block text-right text-[11px] text-slate-500 tabular-nums">{bio.length}/1000</span>
        </label>
        <p className="text-[12.5px] text-slate-600">Phone numbers, emails and payment links are hidden from brands. Keep talking through MUSHIN.</p>
        <ChipList label="Languages" values={languages} onChange={setLanguages} max={6} placeholder="Urdu, English…" />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className={label}>City</span><input value={city} onChange={(e) => setCity(e.target.value)} maxLength={60} disabled={readOnly} className={INPUT} placeholder="Lahore" /></label>
          <label className="block"><span className={label}>Country code</span><input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} disabled={readOnly} className={`${INPUT} uppercase`} placeholder="PK" /></label>
        </div>
        <ChipList label="Niches" values={niches} onChange={setNiches} max={3} placeholder="Beauty, Food…" />
        <ChipList label="Brand safety: topics you will not promote" values={brandSafety} onChange={setBrandSafety} max={12} placeholder="Gambling, alcohol…" />
        <DraftNote staged={data.profile.staged} verified={verified} />
        {save.error && <ErrorNote error={save.error} />}
        {save.isSuccess && <Note tone="ok">{verified ? "Saved and published." : "Saved as a draft."}</Note>}
        <button type="submit" disabled={save.isPending || wait > 0 || readOnly} className={BTN_PRIMARY}>{save.isPending ? "Saving…" : "Save profile"}</button>
      </form>
    </Section>
  );
}

const blankTier = (): CreatorRateTier => ({ service: "", amount: 0, amountLabel: null, currency: "PKR", turnaroundDays: 5, revisions: 1, usageRights: "", exclusivityFee: null, terms: "" });
const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.round(Number(v))));

export function RatesEditor({ data, verified, readOnly }: { data: CreatorPortalData; verified: boolean; readOnly: boolean }) {
  const save = usePortalSaves().rates;
  const wait = useRetryWait(save.error);
  const [tiers, setTiers] = useState<CreatorRateTier[]>(data.rates.tiers.length ? data.rates.tiers : [blankTier()]);
  const set = (i: number, patch: Partial<CreatorRateTier>) => setTiers(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const ready = tiers.filter((t) => t.service.trim());
  return (
    <Section title="Packages & prices" sub="Your own prices in Pakistani rupees. Brands see them as set by you, and pay through MUSHIN." right={<button type="button" disabled={tiers.length >= 12 || readOnly} onClick={() => setTiers([...tiers, blankTier()])} className={BTN_QUIET}><Plus className="h-4 w-4" aria-hidden />Add a rate</button>}>
      <div className="space-y-4">
        {tiers.map((t, i) => (
          <fieldset key={i} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-6">
            <legend className="sr-only">Rate {i + 1}</legend>
            <label className="sm:col-span-3"><span className={label}>Service</span><input value={t.service} onChange={(e) => set(i, { service: e.target.value })} maxLength={100} disabled={readOnly} className={INPUT} placeholder="Instagram reel" /></label>
            <label className="sm:col-span-2"><span className={label}>Price (Rs.)</span><input value={t.amount || ""} onChange={(e) => set(i, { amount: num(e.target.value) ?? 0 })} inputMode="numeric" disabled={readOnly} className={`${INPUT} tabular-nums`} placeholder="40000" /></label>
            <div className="flex items-end sm:col-span-1"><button type="button" onClick={() => setTiers(tiers.filter((_, j) => j !== i))} disabled={readOnly} aria-label={`Remove rate ${i + 1}`} className={BTN_QUIET}><Trash2 className="h-4 w-4" aria-hidden /></button></div>
            <label className="sm:col-span-2"><span className={label}>Days to deliver</span><input value={t.turnaroundDays ?? ""} onChange={(e) => set(i, { turnaroundDays: num(e.target.value) })} inputMode="numeric" disabled={readOnly} className={`${INPUT} tabular-nums`} /></label>
            <label className="sm:col-span-2"><span className={label}>Revisions</span><input value={t.revisions ?? ""} onChange={(e) => set(i, { revisions: num(e.target.value) })} inputMode="numeric" disabled={readOnly} className={`${INPUT} tabular-nums`} /></label>
            <label className="sm:col-span-2"><span className={label}>Exclusivity fee (Rs.)</span><input value={t.exclusivityFee ?? ""} onChange={(e) => set(i, { exclusivityFee: num(e.target.value) })} inputMode="numeric" disabled={readOnly} className={`${INPUT} tabular-nums`} /></label>
            <label className="sm:col-span-3"><span className={label}>Usage rights</span><input value={t.usageRights} onChange={(e) => set(i, { usageRights: e.target.value })} maxLength={300} disabled={readOnly} className={INPUT} placeholder="Brand may repost for 30 days" /></label>
            <label className="sm:col-span-3"><span className={label}>Terms</span><input value={t.terms} onChange={(e) => set(i, { terms: e.target.value })} maxLength={1000} disabled={readOnly} className={INPUT} placeholder="50% before, 50% on delivery" /></label>
          </fieldset>
        ))}
        <DraftNote staged={data.rates.staged} verified={verified} />
        {save.error && <ErrorNote error={save.error} />}
        {save.isSuccess && <Note tone="ok">Rates saved.</Note>}
        <button type="button" disabled={save.isPending || wait > 0 || readOnly} onClick={() => save.mutate(ready.map((t) => ({ ...t, service: t.service.trim() })))} className={BTN_PRIMARY}>{save.isPending ? "Saving…" : "Save rates"}</button>
      </div>
    </Section>
  );
}

type Group = keyof DemographicsBreakdown;
const GROUPS: { id: Group; title: string; max: number; hint: string }[] = [
  { id: "countries", title: "Countries", max: 10, hint: "Pakistan" }, { id: "cities", title: "Cities", max: 10, hint: "Karachi" },
  { id: "ages", title: "Ages", max: 8, hint: "18-24" }, { id: "gender", title: "Gender", max: 4, hint: "Women" },
];
const EMPTY: DemographicsBreakdown = { countries: [], cities: [], ages: [], gender: [] };
const STATUS_TEXT = { self_reported: "Reported by you", pending_verification: "Waiting for MUSHIN to check", verified: "Checked by MUSHIN", rejected: "Not accepted" } as const;

function AudienceCard({ item, readOnly }: { item: CreatorPortalData["demographics"][number]; readOnly: boolean }) {
  const saves = usePortalSaves();
  const [b, setB] = useState<DemographicsBreakdown>(item.breakdown ?? EMPTY);
  const file = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  useEffect(() => setB(item.breakdown ?? EMPTY), [item.breakdown]);
  const total = (g: Group) => b[g].reduce((t, x) => t + (Number.isFinite(x.pct) ? x.pct : 0), 0);
  const over = GROUPS.some((g) => total(g.id) > 100.5);
  const setRow = (g: Group, i: number, patch: Partial<{ label: string; pct: number }>) => setB({ ...b, [g]: b[g].map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const clean = (): DemographicsBreakdown => Object.fromEntries(GROUPS.map((g) => [g.id, b[g.id].filter((r) => r.label.trim()).map((r) => ({ label: r.label.trim(), pct: Math.min(100, Math.max(0, r.pct)) }))])) as DemographicsBreakdown;
  const pick = async (f: File | undefined) => {
    setFileError(null);
    if (!f) return;
    try { saves.demographicsProof.mutate({ profileId: item.profileId, image: await readImageFile(f, PROOF_MAX_BYTES) }); } catch (e) { setFileError(errorText(e)); }
  };
  const error = saves.demographics.error ?? saves.demographicsProof.error;
  const wait = useRetryWait(error);
  return (
    <article className="space-y-4 rounded-2xl border border-slate-200 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><PlatformIcon platform={item.platform} />@{item.handle}</h3>
        <span className="text-[12px] font-semibold text-slate-600">{item.status ? STATUS_TEXT[item.status] : "Not added yet"}</span>
      </div>
      {item.reviewNote && <Note tone={item.status === "rejected" ? "warn" : "info"}>MUSHIN: {item.reviewNote}</Note>}
      <div className="grid gap-4 md:grid-cols-2">
        {GROUPS.map((g) => (
          <fieldset key={g.id} className="space-y-2">
            <legend className="flex w-full justify-between text-[13px] font-semibold text-slate-800">{g.title}<span className={`tabular-nums ${total(g.id) > 100.5 ? "text-rose-700" : "text-slate-500"}`}>{Math.round(total(g.id))}%</span></legend>
            {b[g.id].map((r, i) => (
              <div key={i} className="flex gap-2">
                <input aria-label={`${g.title} ${i + 1} name`} value={r.label} onChange={(e) => setRow(g.id, i, { label: e.target.value })} maxLength={60} disabled={readOnly} placeholder={g.hint} className={INPUT} />
                <input aria-label={`${g.title} ${i + 1} percent`} value={Number.isFinite(r.pct) ? r.pct : ""} onChange={(e) => setRow(g.id, i, { pct: Number(e.target.value) })} inputMode="decimal" disabled={readOnly} className={`${INPUT} w-24 tabular-nums`} />
                <button type="button" aria-label={`Remove ${g.title} ${i + 1}`} disabled={readOnly} onClick={() => setB({ ...b, [g.id]: b[g.id].filter((_, j) => j !== i) })} className={BTN_QUIET}><Trash2 className="h-4 w-4" aria-hidden /></button>
              </div>
            ))}
            {b[g.id].length < g.max && !readOnly && <button type="button" onClick={() => setB({ ...b, [g.id]: [...b[g.id], { label: "", pct: 0 }] })} className="text-[12.5px] font-semibold text-[#0E7490] hover:underline">+ Add a row</button>}
          </fieldset>
        ))}
      </div>
      {over && <Note tone="error">Each group can add up to at most 100%.</Note>}
      {(error || fileError) && (fileError ? <Note tone="error">{fileError}</Note> : <ErrorNote error={error} />)}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={over || readOnly || wait > 0 || saves.demographics.isPending} onClick={() => saves.demographics.mutate({ profileId: item.profileId, breakdown: clean() })} className={BTN_PRIMARY}>Save audience</button>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={`Insights screenshot for @${item.handle}`} onChange={(e) => void pick(e.target.files?.[0])} />
        <button type="button" disabled={readOnly || !item.breakdown || saves.demographicsProof.isPending || item.status === "pending_verification"} onClick={() => file.current?.click()} className={BTN_QUIET}>
          <Upload className="h-4 w-4" aria-hidden />Ask MUSHIN to check (insights screenshot)
        </button>
      </div>
    </article>
  );
}

export function DemographicsEditor({ data, readOnly }: { data: CreatorPortalData; readOnly: boolean }) {
  return (
    <Section title="Audience demographics" sub="Who follows you, from your platform's insights page. Brands see whether MUSHIN checked it.">
      {data.demographics.length === 0 ? <Note tone="info">Verify an account first; its audience can then be added here.</Note> : (
        <div className="space-y-4">{data.demographics.map((d) => <AudienceCard key={d.profileId} item={d} readOnly={readOnly} />)}</div>
      )}
    </Section>
  );
}

type Item = { title: string; url: string | null; platform: "instagram" | "tiktok" | "youtube" | "facebook" | "website" | null; description: string; position: number };
export function PortfolioEditor({ data, verified, readOnly }: { data: CreatorPortalData; verified: boolean; readOnly: boolean }) {
  const save = usePortalSaves().portfolio;
  const wait = useRetryWait(save.error);
  const own = data.portfolio.items.filter((i) => i.kind === "creator_added");
  const [items, setItems] = useState<Item[]>(own.map((i) => ({ title: i.title, url: i.url, platform: i.platform, description: i.description, position: i.position })));
  const set = (i: number, patch: Partial<Item>) => setItems(items.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const badUrl = items.some((i) => i.url && !/^https:\/\/\S+$/.test(i.url));
  return (
    <Section title="Past work" sub="Links to campaigns you made. Work done through MUSHIN is added for you after delivery." right={<button type="button" disabled={items.length >= 30 || readOnly} onClick={() => setItems([...items, { title: "", url: null, platform: null, description: "", position: items.length }])} className={BTN_QUIET}><Plus className="h-4 w-4" aria-hidden />Add work</button>}>
      <div className="space-y-4">
        {items.length === 0 && <p className="text-sm text-slate-600">No past work added yet.</p>}
        {items.map((it, i) => (
          <fieldset key={i} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-6">
            <legend className="sr-only">Work {i + 1}</legend>
            <label className="sm:col-span-3"><span className={label}>Title</span><input value={it.title} onChange={(e) => set(i, { title: e.target.value })} maxLength={120} disabled={readOnly} className={INPUT} placeholder="Eid campaign for a clothing brand" /></label>
            <label className="sm:col-span-2"><span className={label}>Where</span>
              <select value={it.platform ?? ""} onChange={(e) => set(i, { platform: (e.target.value || null) as Item["platform"] })} disabled={readOnly} className={INPUT}>
                <option value="">Choose</option><option value="instagram">Instagram</option><option value="tiktok">TikTok</option><option value="youtube">YouTube</option><option value="facebook">Facebook</option><option value="website">Website</option>
              </select>
            </label>
            <div className="flex items-end"><button type="button" aria-label={`Remove work ${i + 1}`} disabled={readOnly} onClick={() => setItems(items.filter((_, j) => j !== i))} className={BTN_QUIET}><Trash2 className="h-4 w-4" aria-hidden /></button></div>
            <label className="sm:col-span-6"><span className={label}>Link (https://)</span><input value={it.url ?? ""} onChange={(e) => set(i, { url: e.target.value.trim() || null })} maxLength={500} inputMode="url" disabled={readOnly} className={INPUT} /></label>
            <label className="sm:col-span-6"><span className={label}>What you did</span><textarea value={it.description} onChange={(e) => set(i, { description: e.target.value })} maxLength={1000} rows={2} disabled={readOnly} className={INPUT} /></label>
          </fieldset>
        ))}
        {badUrl && <Note tone="error">Links must start with https://</Note>}
        <DraftNote staged={data.portfolio.staged} verified={verified} />
        {save.error && <ErrorNote error={save.error} />}
        {save.isSuccess && <Note tone="ok">Past work saved.</Note>}
        <button type="button" disabled={save.isPending || wait > 0 || badUrl || readOnly} onClick={() => save.mutate(items.filter((x) => x.title.trim()).map((x, n) => ({ ...x, title: x.title.trim(), position: n })))} className={BTN_PRIMARY}>{save.isPending ? "Saving…" : "Save past work"}</button>
      </div>
    </Section>
  );
}

/** Brands' reviews from completed MUSHIN deals, as brands see them on your profile: shown only once revealed. */
export function OwnReviews() {
  const q = useCreatorOwnReviews(true);
  if (q.isPending) return <div className="h-24 animate-pulse rounded-2xl bg-slate-100 motion-reduce:animate-none" aria-label="Loading reviews" />;
  if (q.error) return <ErrorNote error={q.error} fallback="Could not load your reviews." onRetry={() => void q.refetch()} />;
  const { count, average, reviews } = q.data;
  return (
    <Section title="Reviews from brands" sub="Brands see these on your profile. A review shows once you have both reviewed the deal, or 14 days after it was completed." right={<RatingBadge average={average} count={count} />}>
      {reviews.length === 0 ? <p className="text-[13px] text-slate-600">No reviews yet. They appear here after completed deals.</p> : (
        <ul className="space-y-3">
          {reviews.map((r) => (
            <li key={r.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-0.5" aria-label={`${r.rating} out of 5`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`h-3.5 w-3.5 ${i <= r.rating ? "fill-[#06B6D4] text-[#06B6D4]" : "text-slate-300"}`} aria-hidden />)}</span>
                <time className="text-[12px] text-slate-500 tabular-nums" dateTime={r.at}>{new Date(r.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</time>
              </div>
              {r.text && <p className="mt-2 whitespace-pre-wrap break-words text-[13px] text-slate-800">{r.text}</p>}
              {r.reply && <p className="mt-2 rounded-lg bg-[#ECFEFF] px-3 py-2 text-[12.5px] text-[#0E7490]"><span className="font-semibold">Your reply: </span>{r.reply}</p>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
