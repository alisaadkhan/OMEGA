import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { approachCheckSchema, approachListSchema, approachThreadSchema, messageTemplateListSchema, messageTemplateSchema } from "@mushin/contracts";
import { apiRequest } from "./client";

/** Approach (owner, 6 Dec): the customer's conversations with creators, through MUSHIN. */
/** One campaign's conversations, or "none" for older ones filed before conversations belonged to campaigns. */
export function useApproaches(campaignId: string) {
  return useQuery({ queryKey: ["approaches", "list", campaignId], queryFn: () => apiRequest(`/v1/approaches?campaignId=${campaignId}`, approachListSchema), refetchInterval: 60_000 });
}

/**
 * Asks MUSHIN to read the mailbox for creator replies when Messages opens and every minute (live, 9 Dec: the read
 * must finish within its own request on Vercel), then reloads the conversations if the mailbox was read.
 */
export function useCheckReplies() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["approach-replies-check"],
    queryFn: async () => {
      const r = await apiRequest("/v1/approaches/check-replies", approachCheckSchema, { method: "POST" });
      if (r.checked) void qc.invalidateQueries({ queryKey: ["approaches"] });
      return r;
    },
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useApproachThread(id: string | null) {
  return useQuery({ queryKey: ["approaches", id], queryFn: () => apiRequest(`/v1/approaches/${id ?? ""}`, approachThreadSchema), enabled: !!id, refetchInterval: 30_000 });
}

export function useStartApproach() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { creatorId: string; campaignId: string; message: string; confirmedCost: number; attachmentIds?: string[] }) => apiRequest("/v1/approaches", approachThreadSchema, { method: "POST", body: input, idempotencyKey: crypto.randomUUID() }),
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
    mutationFn: (input: { message: string; attachmentIds?: string[] }) => apiRequest(`/v1/approaches/${id}/messages`, approachThreadSchema, { method: "POST", body: input, idempotencyKey: crypto.randomUUID() }),
    onSuccess: (t) => qc.setQueryData(["approaches", id], t),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["approaches"] }),
  });
}

/** Outreach templates (owner, 7 Dec): the workspace's saved messages. */
export function useMessageTemplates(enabled = true) {
  return useQuery({ queryKey: ["message-templates"], queryFn: () => apiRequest("/v1/message-templates", messageTemplateListSchema), enabled, staleTime: 60_000 });
}

export function useSaveTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: { id?: string; name: string; body: string }) =>
      apiRequest(t.id ? `/v1/message-templates/${t.id}` : "/v1/message-templates", messageTemplateSchema, { method: t.id ? "PUT" : "POST", body: { name: t.name, body: t.body }, idempotencyKey: crypto.randomUUID() }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["message-templates"] }),
  });
}

export function useDeleteTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiRequest(`/v1/message-templates/${id}`, z.unknown(), { method: "DELETE", idempotencyKey: crypto.randomUUID() }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["message-templates"] }),
  });
}
