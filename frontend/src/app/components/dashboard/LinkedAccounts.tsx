import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type { OtherAccount } from "@mushin/contracts";
import { apiRequest } from "../../api/client";
import { useConfirm, useToast } from "../../lib/toast";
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
