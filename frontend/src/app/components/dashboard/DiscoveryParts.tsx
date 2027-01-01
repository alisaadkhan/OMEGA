import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Loader2, Sparkles, Star, X } from "lucide-react";
import type { MyUploads } from "@mushin/contracts";
import type { Creator } from "./CreatorProfilePanel";
import { PlatformIcon } from "./PlatformIcon";
import { useModalFocus } from "../../lib/modal-focus";

/**
 * Discovery redesign (owner's "Brand Discovery" mockup, 31 Dec). "Find with AI" opens this spotlight: the brief is sent
 * to MUSHIN's existing AI reading of a search, which comes back as editable filters the brand applies itself. Nothing
 * runs or is charged from here; the search starts only when the brand presses "Apply & search".
 */
const QUICK = ["YouTube", "Instagram", "TikTok", "Facebook"];
const IDEAS = ["Skincare Reels in Karachi", "Gaming YouTubers", "Food creators in Lahore"];

export function AiSpotlight({ initial, busy, onClose, onSend }: { initial: string; busy: boolean; onClose: () => void; onSend: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initial);
  useModalFocus(ref, onClose);
  useEffect(() => input.current?.focus(), []);
  const send = (t = text) => { if (t.trim()) onSend(t.trim()); };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-[#0A0F24]/25 px-4 pt-24 backdrop-blur-md" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Find creators with AI" className="pop-in flex w-full max-w-[680px] flex-col gap-4 rounded-2xl border-[1.5px] border-[#06B6D4] bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-1 items-start gap-2.5">
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 fill-[#06B6D4] text-[#06B6D4]" aria-hidden />
            <textarea ref={input} rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Describe the creators you want"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder="Describe the creator, city, platform, or budget…" className="w-full resize-none border-0 p-0 text-[15px] text-[#0A0F24] placeholder:text-[#475569] focus:outline-none focus:ring-0" />
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <kbd className="hidden rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-semibold text-[#475569] sm:inline-flex">Esc</kbd>
            <button type="button" onClick={onClose} aria-label="Close AI search" className="press rounded-full p-1.5 text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0A0F24]"><X className="h-5 w-5" aria-hidden /></button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-2">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[#475569]">Quick add:</span>
          {QUICK.map((q) => <button key={q} type="button" onClick={() => { setText(`${text} ${q}`.trim()); input.current?.focus(); }} className="press rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[12px] font-semibold text-[#475569] hover:text-[#0A0F24]">{q}</button>)}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {IDEAS.map((s) => <button key={s} type="button" onClick={() => { setText(s); send(s); }} className="press rounded-full bg-[#ECFEFF] px-3 py-1.5 text-[12px] font-semibold text-[#0E7490] hover:bg-[#cffafe]">{s}</button>)}
          </div>
          <button type="button" disabled={busy || !text.trim()} onClick={() => send()} className="press ml-auto inline-flex items-center gap-1.5 rounded-full bg-[#0A0F24] px-5 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{busy ? "Reading…" : "Send"}<ArrowRight className="h-4 w-4" aria-hidden /></button>
        </div>
        <p className="text-[12px] text-[#475569]">MUSHIN turns your brief into filters you can check and edit. Nothing is searched or charged until you press Apply &amp; search.</p>
      </div>
    </div>
  );
}

/** "/" focuses the search box; Ctrl or ⌘ + K opens Find with AI (not while typing in another field). */
export function useDiscoveryKeys(focusSearch: () => void, openAi: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openAi(); }
      else if (e.key === "/" && !typing) { e.preventDefault(); focusSearch(); }
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [focusSearch, openAi]);
}

/**
 * "Recently added" (owner's Discovery mockup, 31 Dec): the newest creators this workspace added by link (Upload
 * creators), with the ones still being checked. A profile MUSHIN could not find says so; nothing is invented for it.
 */
const NOT_IN_SEARCH: Record<string, string> = {
  email: "no contact email found yet",
  niche: "its niche is not worked out yet",
  location: "it is not confirmed as based in Pakistan (or Pakistani abroad) yet",
  account_type: "waiting for a check that it is a personal creator account",
  followers: "followers not measured yet",
};

/** Where an added creator stands (1 Jan): in general search, or only here for now and why. Shown to the adding brand only. */
export function AddedStatus({ inSearch, notInSearch }: { inSearch?: boolean; notInSearch?: string[] }) {
  if (inSearch === undefined) return null;
  if (inSearch) return <p data-testid="added-status" className="inline-flex w-fit items-center rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">Added to search</p>;
  const why = (notInSearch ?? []).map((k) => NOT_IN_SEARCH[k]).filter(Boolean);
  return (
    <div data-testid="added-status" className="flex flex-col gap-1">
      <span className="inline-flex w-fit items-center rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">Needs review</span>
      <p className="text-[11.5px] leading-4 text-[#475569]">Only you see it here for now. It joins general search once MUSHIN has checked it{why.length ? `: ${why.join("; ")}` : ""}.</p>
    </div>
  );
}

export function RecentlyAdded({ data, cards, renderCard, onSeeAll, onAdd }: { data: MyUploads | undefined; cards: Creator[]; renderCard: (c: Creator, i: number) => ReactNode; onSeeAll: () => void; onAdd: () => void }) {
  if (!data || (data.cards.length === 0 && data.fetching.length === 0)) return null;
  const added = new Map(data.creators.map((c) => [c.id, c.addedAt]));
  const order = data.cards.map((c, i) => ({ i, at: added.get(c.id) ?? "" })).sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.i);
  const pending = data.fetching.slice(0, 4);
  const shown = order.slice(0, Math.max(0, 4 - pending.length)).map((i) => cards[i]).filter((c): c is Creator => !!c);
  return (
    <section aria-labelledby="recent-h" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent-h" className="text-[13px] font-semibold uppercase tracking-wider text-[#475569]">Recently added</h2>
        <div className="flex items-center gap-3 text-[12px]">
          <span className="text-[#475569]">Added by link</span>
          <button type="button" onClick={onSeeAll} className="font-semibold text-[#0E7490] hover:underline">See all</button>
          <button type="button" onClick={onAdd} className="press rounded-full border border-[#E2E8F0] bg-white px-3 py-1 font-semibold text-[#0A0F24] hover:border-[#0A0F24]/40">+ Add creator</button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {pending.map((f, i) => (
          <article key={`f-${i}`} className="rise flex flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm" style={{ ["--i" as string]: i }}>
            <div className="relative flex aspect-square w-full items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900">
              <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#0A0F24] px-2.5 py-1 text-[12px] font-semibold text-white"><Star aria-hidden className="h-3.5 w-3.5 fill-[#94A3B8] text-[#94A3B8]" />IQ —</span>
              <span className="absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-[#E2E8F0]"><PlatformIcon platform={f.platform} /></span>
            </div>
            <div className="flex flex-1 flex-col gap-2.5 p-4">
              <p className="truncate text-[16px] font-bold text-[#0A0F24]">{f.input}</p>
              {f.status === "fetching"
                ? <span className="inline-flex w-fit items-center gap-1 rounded-full bg-[#ECFEFF] px-2 py-0.5 text-[11px] font-semibold text-[#0E7490]"><Loader2 aria-hidden className="h-3 w-3 animate-spin motion-reduce:animate-none" />Checking profile…</span>
                : <span className="inline-flex w-fit rounded-full bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">Not found</span>}
              <p className="mt-auto border-t border-[#E2E8F0] pt-3 text-[12px] text-[#475569]">{f.status === "fetching" ? "Reading its public numbers. It shows here first, and joins general search once MUSHIN has checked it." : "MUSHIN could not read this profile. Check the link and add it again."}</p>
            </div>
          </article>
        ))}
        {shown.map((c, i) => {
          const meta = data.creators.find((x) => x.id === c.id);
          return (
            <div key={c.id} className="flex flex-col gap-2">
              {renderCard(c, pending.length + i)}
              <AddedStatus inSearch={meta?.inSearch} notInSearch={meta?.notInSearch} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

const PLATFORMS = ["instagram", "tiktok", "youtube", "facebook"] as const;
const PLATFORM_NAME = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook" } as const;
const compact = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : n >= 1_000 ? `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K` : String(n));

/**
 * The drawer's "Performance across platforms" line (owner's mockup, 31 Dec): reach added up from the follower counts
 * MUSHIN measured (a profile not measured adds nothing and is never guessed), and which of the 4 platforms are linked.
 */
export function PlatformsSummary({ profiles, other }: { profiles: { platform: (typeof PLATFORMS)[number]; followers?: number | null }[]; other: { platform: string }[] }) {
  const linked = new Set<string>([...profiles.map((p) => p.platform), ...other.map((o) => o.platform)]);
  const reach = profiles.reduce((t, p) => t + (p.followers ?? 0), 0);
  const unknown = profiles.some((p) => p.followers == null);
  const missing = PLATFORMS.filter((p) => !linked.has(p));
  return (
    <section aria-label="Performance across platforms" className="flex flex-col gap-2 rounded-2xl border border-[#E2E8F0] p-4">
      <h3 className="text-[14px] font-semibold text-[#0A0F24]">Performance across platforms</h3>
      <p className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8FAFC] px-3.5 py-2.5 text-[12px] tabular-nums">
        <span className="font-semibold text-[#0A0F24]">Total measured reach: {reach > 0 ? compact(reach) : "—"}{unknown && reach > 0 ? "+" : ""} · Platforms linked: {linked.size} of 4</span>
        <span className="text-[#64748B]">Measured by MUSHIN</span>
      </p>
      {missing.length > 0 && <p className="text-[11px] text-[#64748B]">{missing.map((p) => `${PLATFORM_NAME[p]} · Not linked`).join("  ·  ")}</p>}
    </section>
  );
}
