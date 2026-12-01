import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { formatCount, formatEr, initialsAvatar } from "../../api/search-mapping";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, BadgeCheck, Check, ClipboardList, Database, LineChart, LockOpen, Mail, Megaphone, Radar, Search, Send, SlidersHorizontal, Sparkles, ThumbsUp, Users, type LucideIcon } from "lucide-react";
import { EASE, Reveal } from "../../ui/kit";
import { cn } from "../ui/utils";
import { scrollToId } from "./LandingTop";

function Eyebrow({ children }: { children: string }) {
  return <span className="rounded-full border border-cyan-200/60 bg-cyan-50 px-3.5 py-1.5 text-xs font-bold uppercase tracking-widest text-teal">{children}</span>;
}

function SectionHead({ eyebrow, title, body }: { eyebrow: string; title: string; body: string }) {
  return (
    <Reveal className="mx-auto max-w-3xl text-center">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="mt-4 font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl md:text-5xl">{title}</h2>
      <p className="mt-4 font-display text-base leading-relaxed text-slate-600 sm:text-lg">{body}</p>
    </Reveal>
  );
}

export function LandingFeatures() {
  return (
    <div id="discovery" className="w-full scroll-mt-20 border-t border-slate-200 bg-[#F8FAFC] px-6 py-24 text-slate-900 sm:px-8 sm:py-32">
      <div className="mx-auto flex max-w-6xl flex-col items-center">
        <SectionHead eyebrow="Dual-Engine Discovery" title="Two Ways to Find Your Next Creator" body="Search the Pakistani creators already in MUSHIN instantly, or run a live search against your own brief to find new ones." />
        <div className="mt-14 grid w-full grid-cols-1 gap-8 md:grid-cols-2">
          <Reveal delay={0.05}>
            <EngineCard icon={Database} title="1. Instant Catalogue Search" body="Filter Pakistan-based creators by city, platform, niche and engagement rate in seconds.">
              <div className="mb-3 flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Filter Presets Applied</span>
                <span className="flex items-center gap-1 font-semibold text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Results in about a second</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {["Karachi, Lahore", "ER > 4.5%", "100k - 500k Followers"].map((t, i) => (
                  <motion.span key={t} initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: 0.2 + i * 0.08 }} className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm">{t}</motion.span>
                ))}
                <span className="rounded-xl border border-cyan-200 bg-cyan-100/70 px-3 py-1.5 text-xs font-semibold text-teal">Instagram · TikTok · YouTube</span>
              </div>
            </EngineCard>
          </Reveal>
          <Reveal delay={0.12}>
            <EngineCard icon={Sparkles} title="2. Live Discovery" body="Can't find the perfect match? Describe the creators you need and MUSHIN searches the platforms for new profiles, quoted before you confirm.">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-sm">
                <div className="flex items-center gap-2 truncate">
                  <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-500 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-500" /></span>
                  <span className="truncate italic text-slate-600">"Gen Z skincare creators in Islamabad doing minimal routine reels..."</span>
                </div>
                <span className="shrink-0 rounded-md bg-cyan-100 px-2 py-0.5 text-[11px] font-semibold text-teal">Live Search</span>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5"><Radar className="h-4 w-4 animate-spin text-cyan-600" style={{ animationDuration: "3s" }} /> Searching platforms</span>
                <span className="font-semibold text-emerald-700">New creators added to your results</span>
              </div>
            </EngineCard>
          </Reveal>
        </div>

        <EvidenceSection />
        <WorkflowTabs />
      </div>
    </div>
  );
}

function EngineCard({ icon: Icon, title, body, children }: { icon: LucideIcon; title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-8 shadow-[0_10px_30px_-5px_rgba(0,0,0,0.04)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_20px_40px_-12px_rgba(6,182,212,0.12)] sm:p-10">
      <div>
        <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-50 text-teal shadow-sm"><Icon className="h-6 w-6" /></div>
        <h3 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">{title}</h3>
        <p className="mt-3 font-display text-sm leading-relaxed text-slate-600 sm:text-base">{body}</p>
      </div>
      <div className="mt-8 rounded-2xl border border-slate-200/60 bg-slate-50/70 p-5">{children}</div>
    </div>
  );
}

function EvidenceSection() {
  const C = 2 * Math.PI * 50;
  return (
    <div className="mt-28 w-full border-t border-slate-200 pt-20">
      <SectionHead eyebrow="Evidence First" title="Know exactly who you're paying." body="Every creator in your results gets an IQ score: a score for how well they fit your search and how well their content performs." />
      <div className="mt-14 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
        <Reveal className="lg:col-span-5">
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/90 bg-white p-8 text-center shadow-[0_10px_30px_-5px_rgba(0,0,0,0.04)] sm:p-10">
            <span className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-400">IQ score</span>
            <div className="relative flex h-52 w-52 items-center justify-center">
              <svg className="h-full w-full -rotate-90" viewBox="0 0 120 120" aria-hidden>
                <circle cx="60" cy="60" r="50" fill="transparent" stroke="#E2E8F0" strokeWidth="10" />
                <motion.circle cx="60" cy="60" r="50" fill="transparent" stroke="#00687A" strokeWidth="10" strokeLinecap="round" strokeDasharray={C} initial={{ strokeDashoffset: C }} whileInView={{ strokeDashoffset: C * 0.06 }} viewport={{ once: true }} transition={{ duration: 1.6, ease: EASE }} />
              </svg>
              <div className="absolute flex flex-col items-center">
                <span className="font-display text-5xl font-extrabold tracking-tight text-slate-900">94</span>
                <span className="mt-0.5 text-xs font-medium text-slate-500">out of 100</span>
              </div>
            </div>
            <p className="mt-3 max-w-xs text-xs text-slate-500">Our score for each creator in your search. It weighs how closely their niche and content match what you typed, how close they are to your filters, and how well their content performs: their engagement rate across recent posts. Location, data age and audience checks are not part of the score.</p>
          </div>
        </Reveal>
        <div className="flex flex-col gap-4 lg:col-span-7">
          {[
            { i: LineChart, t: "Scored on performance", b: "The IQ rewards creators whose recent posts get strong engagement for their size, so the creators people actually engage with rise to the top." },
            { i: Search, t: "Matched to your search", b: "Niche, content and your filters (platform, city, followers) decide which creators appear; performance decides their order." },
            { i: ClipboardList, t: "Real numbers, plainly shown", b: "Followers, engagement rate and typical views come from each creator's public profile, with the date they were last checked." },
          ].map((x, k) => (
            <Reveal key={x.t} delay={0.08 * k}>
              <div className="flex items-start gap-4 rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-teal"><x.i className="h-5 w-5" /></div>
                <div>
                  <h4 className="font-display text-base font-bold text-slate-900">{x.t}</h4>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">{x.b}</p>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </div>
  );
}

type TabId = "search" | "lists" | "campaigns" | "outreach";
const TABS: { id: TabId; label: string; icon: LucideIcon; tag: string; title: string; body: string }[] = [
  { id: "search", label: "Search", icon: Search, tag: "Discovery", title: "Find Pakistan-based creators across Instagram, TikTok & YouTube.", body: "Search in English or Roman Urdu, filter by platform, city, niche and followers, and see each creator's real followers and engagement rate." },
  { id: "lists", label: "Shortlists", icon: ClipboardList, tag: "Shortlists", title: "Save the creators you like into shortlists.", body: "Keep a shortlist per brief or brand, compare creators side by side and come back to them any time." },
  { id: "campaigns", label: "Campaigns", icon: Megaphone, tag: "Campaigns", title: "Move creators through your campaign in one place.", body: "Track each creator from shortlisted to confirmed, so the whole team sees where every collaboration stands." },
  // Owner, 1 Dec: Outreach is back, showing what the app really does today (reveal, contact, confirm).
  { id: "outreach", label: "Outreach", icon: Send, tag: "Outreach", title: "Reach creators directly.", body: "Every creator in search has an email you can use. Unlock their contact details, write to them from your own inbox, and tell us whether the contact was right so the data keeps improving." },
];

/** Real creators from the catalogue (the landing showcase), shared by the workflow previews: no invented names or numbers. */
const showcaseSchema = z.object({
  creators: z.array(
    z.object({
      displayName: z.string(),
      handle: z.string(),
      platform: z.enum(["instagram", "tiktok", "youtube"]),
      avatarUrl: z.string().nullable(),
      city: z.string().nullable(),
      niches: z.array(z.string()),
      followers: z.number().nullable(),
      engagementRate: z.number().nullable(),
      verified: z.boolean(),
    }),
  ),
});
type Real = z.infer<typeof showcaseSchema>["creators"][number];
function useRealCreators(): Real[] {
  const q = useQuery({ queryKey: ["public", "showcase-workflow"], queryFn: () => apiRequest("/v1/public/creators/showcase", showcaseSchema), staleTime: 10 * 60_000 });
  return q.data?.creators ?? [];
}

function WorkflowTabs() {
  const [tab, setTab] = useState<TabId>("search");
  const t = TABS.find((x) => x.id === tab)!;
  const creators = useRealCreators();
  return (
    <div id="capabilities" className="mt-28 w-full border-t border-slate-200 pt-20">
      <SectionHead eyebrow="Core Workflow" title="From search to signed, in one place." body="Find creators, shortlist them and run the campaign without leaving MUSHIN. The creators below are real profiles from the catalogue." />
      <div role="tablist" className="no-scrollbar mx-auto mt-10 flex w-full max-w-xl items-center gap-1.5 overflow-x-auto rounded-full border border-slate-300/60 bg-slate-200 p-1.5 shadow-inner sm:gap-2">
        {TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)} className={cn("relative flex shrink-0 items-center justify-center gap-1.5 rounded-full px-3 py-2.5 sm:flex-1 text-xs font-semibold transition-colors sm:px-4 sm:text-sm", tab === x.id ? "text-white" : "text-slate-600 hover:text-slate-900")}>
            {tab === x.id && <motion.span layoutId="wf-tab" className="absolute inset-0 rounded-full bg-navy shadow-md" transition={{ type: "spring", stiffness: 400, damping: 34 }} />}
            <x.icon className="relative h-[17px] w-[17px]" />
            <span className="relative">{x.label}</span>
          </button>
        ))}
      </div>
      <div className="mx-auto mt-12 w-full max-w-6xl">
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.35, ease: EASE }} className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="flex flex-col items-start lg:col-span-5 lg:pr-4">
              <span className="mb-3 rounded-full border border-cyan-200/80 bg-cyan-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-teal">{t.tag}</span>
              <h3 className="font-display text-2xl font-extrabold leading-tight text-slate-900 sm:text-3xl">{t.title}</h3>
              <p className="mt-4 text-sm leading-relaxed text-slate-600 sm:text-base">{t.body}</p>
              <button onClick={() => scrollToId("pricing")} className="group mt-6 inline-flex items-center gap-2 text-sm font-bold text-teal hover:text-teal-deep">
                See plans <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </button>
            </div>
            <div className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-[0_10px_30px_-5px_rgba(0,0,0,0.04)] sm:p-6 lg:col-span-7">
              {creators.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">Loading creators from the catalogue…</p>
              ) : tab === "search" ? (
                <SearchPreview creators={creators} />
              ) : tab === "lists" ? (
                <ListPreview creators={creators} />
              ) : tab === "outreach" ? (
                <OutreachPreview creators={creators} />
              ) : (
                <CampaignPreview creators={creators} />
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

const rowIn = (i: number) => ({ initial: { opacity: 0, x: 12 }, animate: { opacity: 1, x: 0 }, transition: { delay: 0.1 + i * 0.07, ease: EASE } });
const PLATFORM_NAME: Record<Real["platform"], string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" };

function CreatorRow({ c, i, right }: { c: Real; i: number; right?: React.ReactNode }) {
  return (
    <motion.div {...rowIn(i)} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-slate-50/60 p-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <img
          src={c.avatarUrl ?? initialsAvatar(c.displayName)}
          onError={(e) => { e.currentTarget.src = initialsAvatar(c.displayName); }}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-8 w-8 shrink-0 rounded-full border border-slate-200 object-cover"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1 text-xs font-bold text-slate-900"><span className="truncate">{c.displayName}</span>{c.verified && <BadgeCheck className="h-3 w-3 shrink-0 text-cyan-600" />}</div>
          <span className="block truncate text-[11px] text-slate-500">{[c.city, PLATFORM_NAME[c.platform], `${formatCount(c.followers)} followers`].filter(Boolean).join(" • ")}</span>
        </div>
      </div>
      {right}
    </motion.div>
  );
}

function SearchPreview({ creators }: { creators: Real[] }) {
  const shown = creators.slice(0, 4);
  const niches = [...new Set(shown.flatMap((c) => c.niches))].slice(0, 2);
  const filters: [string, string][] = [["Country", "Pakistan"], ["Platform", "Instagram · TikTok · YouTube"], ...(niches.length ? [["Niche", niches.join(", ")] as [string, string]] : [])];
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
      <div className="flex flex-col rounded-2xl border border-slate-200/70 bg-slate-50/90 p-3.5 sm:col-span-4">
        <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2.5 text-slate-500"><span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">Filters</span><SlidersHorizontal className="h-3.5 w-3.5" /></div>
        {filters.map(([k, v], i) => (
          <motion.div key={k} {...rowIn(i)} className="mb-2">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">{k}</span>
            <div className="flex items-center justify-between gap-1 rounded-lg border border-cyan-200/70 bg-cyan-50 px-2.5 py-1.5 text-xs font-semibold text-teal"><span className="truncate">{v}</span><Check className="h-3 w-3 shrink-0" /></div>
          </motion.div>
        ))}
      </div>
      <div className="flex flex-col gap-2.5 sm:col-span-8">
        {shown.map((c, i) => (
          <CreatorRow
            key={c.handle + c.platform}
            c={c}
            i={i}
            right={c.engagementRate === null ? null : <span className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-extrabold text-emerald-700">ER {formatEr(c.engagementRate)}</span>}
          />
        ))}
      </div>
    </div>
  );
}

function ListPreview({ creators }: { creators: Real[] }) {
  const shown = creators.length > 4 ? creators.slice(4, 8) : creators.slice(0, 4);
  return (
    <>
      <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3 text-xs">
        <div className="flex items-center gap-2 font-bold text-slate-900"><ClipboardList className="h-4 w-4 text-teal" /> My shortlist</div>
        <span className="text-[11px] font-medium text-slate-500"><Users className="mr-1 inline h-3 w-3" />{shown.length} creators</span>
      </div>
      <div className="flex flex-col gap-2.5">
        {shown.map((c, i) => (
          <CreatorRow key={c.handle + c.platform} c={c} i={i} right={<span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{c.niches[0] ?? "Creator"}</span>} />
        ))}
      </div>
    </>
  );
}

const STAGES = [["Shortlisted", "bg-slate-200 text-slate-700"], ["Contacted", "bg-cyan-100 text-cyan-800"], ["Confirmed", "bg-emerald-100 text-emerald-800"]] as const;

function CampaignPreview({ creators }: { creators: Real[] }) {
  const pool = creators.slice(0, 6);
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      {STAGES.map(([name, badge], si) => {
        const cards = pool.filter((_, i) => i % 3 === si);
        return (
          <div key={name} className="flex flex-col gap-2 rounded-2xl border border-slate-200/70 bg-slate-50/90 p-2.5">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-600"><span>{name}</span><span className={cn("rounded-full px-1.5 py-0.5", badge)}>{cards.length}</span></div>
            {cards.map((c, i) => (
              <motion.div key={c.handle + c.platform} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + si * 0.1 + i * 0.06 }} className="rounded-xl border border-slate-200/80 bg-white p-2">
                <p className="truncate text-[11px] font-bold text-slate-800">{c.displayName}</p>
                <p className="mt-0.5 truncate text-[10px] text-slate-500">{PLATFORM_NAME[c.platform]} · {formatCount(c.followers)}</p>
              </motion.div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** The three real steps of reaching a creator; the address stays hidden here, as it is in the app before unlocking. */
function OutreachPreview({ creators }: { creators: Real[] }) {
  const c = creators[0];
  if (!c) return null;
  const steps: [LucideIcon, string, string][] = [
    [LockOpen, "Unlock the contact", "Their email (and phone, when they list one) appears on the profile."],
    [Mail, "Write from your own inbox", "Copy their email from the profile, and track the creator in a campaign from shortlisted to confirmed."],
    [ThumbsUp, "Was this contact right?", "Yes marks it checked for everyone; No sends it to the MUSHIN team to fix."],
  ];
  return (
    <div className="flex flex-col gap-3">
      <CreatorRow c={c} i={0} right={<span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-[11px] font-bold text-teal"><Mail className="h-3 w-3" />Email available</span>} />
      {steps.map(([Icon, title, body], i) => (
        <motion.div key={title} {...rowIn(i + 1)} className="flex items-start gap-3 rounded-xl border border-slate-200/70 bg-white p-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy text-white"><Icon className="h-4 w-4" /></span>
          <div><p className="text-xs font-bold text-slate-900">{i + 1}. {title}</p><p className="mt-0.5 text-[11.5px] text-slate-600">{body}</p></div>
        </motion.div>
      ))}
    </div>
  );
}
