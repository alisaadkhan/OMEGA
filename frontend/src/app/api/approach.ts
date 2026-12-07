import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { approachListSchema, approachThreadSchema } from "@mushin/contracts";
import { apiRequest } from "./client";

/** Approach (owner, 6 Dec): the customer's conversations with creators, through MUSHIN. */
/** One campaign's conversations, or "none" for older ones filed before conversations belonged to campaigns. */
export function useApproaches(campaignId: string) {
  return useQuery({ queryKey: ["approaches", "list", campaignId], queryFn: () => apiRequest(`/v1/approaches?campaignId=${campaignId}`, approachListSchema), refetchInterval: 60_000 });
}

export function useApproachThread(id: string | null) {
  return useQuery({ queryKey: ["approaches", id], queryFn: () => apiRequest(`/v1/approaches/${id ?? ""}`, approachThreadSchema), enabled: !!id, refetchInterval: 30_000 });
}

export function useStartApproach() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { creatorId: string; campaignId: string; message: string; confirmedCost: number }) => apiRequest("/v1/approaches", approachThreadSchema, { method: "POST", body: input, idempotencyKey: crypto.randomUUID() }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["approaches"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      void qc.invalidateQueries({ queryKey: ["campaigns"] });
    },
  });
}

export function useReplyApproach(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (message: string) => apiRequest(`/v1/approaches/${id}/messages`, approachThreadSchema, { method: "POST", body: { message }, idempotencyKey: crypto.randomUUID() }),
    onSuccess: (t) => qc.setQueryData(["approaches", id], t),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["approaches"] }),
  });
}
