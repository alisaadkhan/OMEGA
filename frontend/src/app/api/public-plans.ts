import { useQuery } from "@tanstack/react-query";
import { billingPlansSchema } from "@mushin/contracts";
import { apiRequest } from "./client";

/** The server's plan catalogue (platform.plans, billing_settings): every price, allowance and trial term comes from it. */
export function usePublicPlans() {
  return useQuery({ queryKey: ["public-plans"], queryFn: () => apiRequest("/v1/public/plans", billingPlansSchema), staleTime: 5 * 60_000 });
}

/** What a catalogue search costs, in words ("50 to 200 credits"), from the server; never a number typed into a page. */
export function useSearchPrice(): string {
  const d = usePublicPlans().data;
  const max = d?.actionCosts.search_existing;
  if (max === undefined) return "a set number of credits";
  const min = d?.searchMinCredits ?? max;
  const f = new Intl.NumberFormat("en-US");
  return min < max ? `${f.format(min)} to ${f.format(max)} credits` : `${f.format(max)} credits`;
}

/** The trial length and credits from the catalogue's trial; empty while loading, so wording never shows stale numbers. */
export function useTrialTerms(): { days: string; credits: string } {
  const t = usePublicPlans().data?.trial;
  return { days: t ? `${t.days}-day` : "", credits: t ? `${new Intl.NumberFormat("en-US").format(t.credits)} credits` : "credits" };
}
