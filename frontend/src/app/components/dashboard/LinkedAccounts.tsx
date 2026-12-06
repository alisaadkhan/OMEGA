import { useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { X } from "lucide-react";
import { z } from "zod";
import type { OtherAccount } from "@mushin/contracts";
import { apiRequest } from "../../api/client";
import { useCreatorProfile } from "../../api/search";
import { formatCount, formatEr } from "../../api/search-mapping";
import { useConfirm, useToast } from "../../lib/toast";
import { EngagementScore } from "./EngagementScore";
import { PLATFORM_LABEL, PlatformIcon } from "./PlatformIcon";

export type OpenedAccount = { creatorId: string; platform: "instagram" | "tiktok" | "youtube" };
const openResult = z.object({ status: z.enum(["opened", "reading", "unavailable"]), creatorId: z.uuid().nullable(), charged: z.number().int() });

/**
 * The creator's other accounts (owner, 6 Dec): Instagram, TikTok and YouTube only, as logo buttons. Opening one costs a
 * price by the creator's size, once; it then opens in its own card beside this one.
 */
export function OtherAccountsRow({ creatorId, accounts, onShow }: { creatorId: string; accounts: OtherAccount[]; onShow: (a: OpenedAccount) => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const open = useMutation({
    mutationFn: (a: OtherAccount) => apiRequest(`/v1/creators/${creatorId}/accounts/${a.platform}/open`, openResult, { method: "POST", body: { confirmedCost: a.price }, idempotencyKey: crypto.randomUUID() }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["creator", creatorId] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["uploads"] });
    },
  });
  if (accounts.length === 0) return null;
  const press = async (a: OtherAccount) => {
    if (a.status === "opened") return onShow({ creatorId: a.creatorId ?? creatorId, platform: a.platform });
    if (a.status === "reading") return toast.info("Still reading this account", "It opens here as soon as MUSHIN has read it.");
    const ok = await confirm({ title: `Open their ${PLATFORM_LABEL[a.platform]} account for ${a.price} credits?`, body: a.status === "not_read" ? "MUSHIN reads it now and checks it like any creator. If it cannot be read, the credits come back." : "It opens in its own card beside this one. You pay once.", confirmLabel: `Open for ${a.price} credits`, cancelLabel: "Not now" });
    if (!ok) return;
    open.mutate(a, {
      onSuccess: (r) => {
        if (r.status === "opened") onShow({ creatorId: r.creatorId ?? creatorId, platform: a.platform });
        else if (r.status === "reading") toast.success("Reading this account", "It opens here when it is ready. Credits are taken only if it can be read.");
        else toast.error("Not available right now", "Reading new accounts is paused. Nothing was charged.");
      },
      onError: (e) => toast.error("Couldn't open this account", e instanceof Error ? e.message : undefined),
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Also on</span>
      {accounts.map((a) => (
        <button key={a.platform} type="button" onClick={() => void press(a)} disabled={open.isPending}
          aria-label={a.status === "opened" ? `Show their ${PLATFORM_LABEL[a.platform]} account` : `Open their ${PLATFORM_LABEL[a.platform]} account for ${a.price} credits`}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#06B6D4]/60 hover:shadow disabled:opacity-50">
          <PlatformIcon platform={a.platform} className="h-3.5 w-3.5" />
          {a.status === "opened" ? "Show" : a.status === "reading" ? "Reading…" : `${a.price} cr`}
        </button>
      ))}
    </div>
  );
}

/** Another account of the creator, in its own card beside the profile (owner: "side by side"). */
export function AccountSideCard({ account, onClose }: { account: OpenedAccount; onClose: () => void }) {
  const q = useCreatorProfile(account.creatorId);
  const p = q.data;
  const prof = p?.profiles.find((x) => x.platform === account.platform) ?? p?.profiles[0];
  return (
    <motion.div initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.2 }} onClick={(e) => e.stopPropagation()}
      role="dialog" aria-label={`${PLATFORM_LABEL[account.platform]} account`} className="relative flex max-h-[92vh] w-full max-w-[360px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-indigo-950/20">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-900"><PlatformIcon platform={account.platform} className="h-4 w-4" />{PLATFORM_LABEL[account.platform]}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
      </div>
      {q.isPending ? <p className="p-4 text-xs text-slate-500">Loading…</p> : !prof ? <p className="p-4 text-xs text-slate-500">This account has no figures yet.</p> : (
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            {(prof.avatarUrl ?? p?.avatarUrl) && <img src={prof.avatarUrl ?? p?.avatarUrl ?? ""} alt="" className="h-12 w-12 rounded-full object-cover" />}
            <div className="min-w-0"><div className="truncate font-semibold text-slate-900">{p?.displayName}</div><div className="truncate text-xs text-slate-500">@{prof.handle}</div></div>
          </div>
          <dl className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-slate-50 px-3 py-2"><dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{account.platform === "youtube" ? "Subscribers" : "Followers"}</dt><dd className="text-lg font-bold tabular-nums text-slate-900">{formatCount(prof.followers)}</dd></div>
            <div className="rounded-xl bg-slate-50 px-3 py-2"><dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Engagement</dt><dd>{prof.engagementRate == null ? <span className="text-xs text-slate-500">Not available</span> : <EngagementScore rate={prof.engagementRate} platform={account.platform} />}</dd></div>
            {account.platform !== "instagram" && <div className="rounded-xl bg-slate-50 px-3 py-2"><dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Typical views</dt><dd className="text-lg font-bold tabular-nums text-slate-900">{prof.typicalViews == null ? "—" : formatCount(prof.typicalViews)}</dd></div>}
            {account.platform === "tiktok" && <div className="rounded-xl bg-slate-50 px-3 py-2"><dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Engagement per view</dt><dd className="text-lg font-bold tabular-nums text-slate-900">{prof.engagementPerView == null ? "—" : formatEr(prof.engagementPerView)}</dd></div>}
          </dl>
        </div>
      )}
    </motion.div>
  );
}
