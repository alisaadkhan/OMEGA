import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  brandProfileSchema, creatorDealReviewsSchema, customOfferAcceptedSchema, customOfferListSchema, escrowPolicySchema, orderListSchema, payoutsSummarySchema, workroomSchema,
  type CreateOffer, type customOfferCreateSchema,
} from "@mushin/contracts";
import { apiRequest } from "./client";

/**
 * Escrow orders (Stage 3). The brand side is /v1/deals, the creator side /v1/creator/deals; both answer with the same
 * workroom. Every write sends a fresh Idempotency-Key, so a double click or a retried request moves money once at most.
 */
export type Side = "brand" | "creator";
const base = (side: Side) => (side === "brand" ? "/v1/deals" : "/v1/creator/deals");
const write = (body?: unknown) => ({ method: "POST", ...(body === undefined ? {} : { body }), idempotencyKey: crypto.randomUUID() });

export function useDealPolicy() {
  return useQuery({ queryKey: ["deals", "policy"], queryFn: () => apiRequest("/v1/deals/policy", escrowPolicySchema), staleTime: 60_000 });
}
export function useDeals(side: Side) {
  return useQuery({ queryKey: ["deals", side, "list"], queryFn: () => apiRequest(base(side), orderListSchema), refetchInterval: 60_000 });
}
export function useDeal(side: Side, id: string | null) {
  return useQuery({ queryKey: ["deals", side, id], queryFn: () => apiRequest(`${base(side)}/${id}`, workroomSchema), enabled: Boolean(id), refetchInterval: 30_000 });
}
export function useCreatorDealReviews(creatorId: string) {
  return useQuery({ queryKey: ["deals", "reviews", creatorId], queryFn: () => apiRequest(`/v1/deals/creators/${creatorId}/reviews`, creatorDealReviewsSchema), retry: false });
}

/** A brand's public profile (0165): name, trust numbers and creators' revealed reviews only. */
export function useBrandProfile(workspaceId: string | null) {
  return useQuery({ queryKey: ["brands", workspaceId, "profile"], queryFn: () => apiRequest(`/v1/brands/${workspaceId}/profile`, brandProfileSchema), enabled: Boolean(workspaceId), retry: false });
}

/** One step on an order (accept, deliver, approve, dispute…): the answer is the updated workroom, written to the cache. */
export function useDealStep(side: Side, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { path: string; body?: unknown }) => apiRequest(`${base(side)}/${id}/${v.path}`, workroomSchema, write(v.body ?? {})),
    onSuccess: (room) => {
      qc.setQueryData(["deals", side, id], room);
      void qc.invalidateQueries({ queryKey: ["deals", side, "list"] });
    },
  });
}

export function useCreateOffer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: CreateOffer) => apiRequest("/v1/deals", workroomSchema, write(v)),
    onSuccess: (room) => {
      qc.setQueryData(["deals", "brand", room.order.id], room);
      void qc.invalidateQueries({ queryKey: ["deals", "brand", "list"] });
    },
  });
}

/** Creator custom offers (scope C.4.7): the creator proposes in a conversation; the brand declines or accepts. */
export function useCreatorOffers(enabled = true) {
  return useQuery({ queryKey: ["custom-offers", "creator"], queryFn: () => apiRequest("/v1/creator/offers", customOfferListSchema), enabled });
}
export function useCreatorOfferActions() {
  const qc = useQueryClient();
  const done = (v: z.output<typeof customOfferListSchema>) => qc.setQueryData(["custom-offers", "creator"], v);
  return {
    send: useMutation({ mutationFn: (v: z.input<typeof customOfferCreateSchema>) => apiRequest("/v1/creator/offers", customOfferListSchema, write(v)), onSuccess: done }),
    withdraw: useMutation({ mutationFn: (id: string) => apiRequest(`/v1/creator/offers/${id}/withdraw`, customOfferListSchema, write()), onSuccess: done }),
  };
}
export function useBrandOffers(approachId: string) {
  return useQuery({ queryKey: ["custom-offers", "brand", approachId], queryFn: () => apiRequest(`/v1/deals/offers?approachId=${approachId}`, customOfferListSchema) });
}
export function useBrandOfferActions(approachId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["custom-offers", "brand", approachId] });
    void qc.invalidateQueries({ queryKey: ["deals", "brand", "list"] });
  };
  return {
    decline: useMutation({ mutationFn: (id: string) => apiRequest(`/v1/deals/offers/${id}/decline`, customOfferListSchema, write()), onSuccess: refresh }),
    accept: useMutation({ mutationFn: (id: string) => apiRequest(`/v1/deals/offers/${id}/accept`, customOfferAcceptedSchema, write({ acceptTerms: true })), onSuccess: refresh }),
  };
}

export function usePayouts(enabled = true) {
  return useQuery({ queryKey: ["payouts"], queryFn: () => apiRequest("/v1/payouts", payoutsSummarySchema), enabled });
}
export function usePayoutMethod() {
  const qc = useQueryClient();
  const done = (s: z.output<typeof payoutsSummarySchema>) => qc.setQueryData(["payouts"], s);
  return {
    add: useMutation({ mutationFn: (v: { rail: string; accountIdentifier: string; accountTitle: string }) => apiRequest("/v1/payouts/methods", payoutsSummarySchema, write(v)), onSuccess: done }),
    revoke: useMutation({ mutationFn: () => apiRequest("/v1/payouts/methods/revoke", payoutsSummarySchema, write()), onSuccess: done }),
  };
}

/** A receipt photo as base64 (no data: prefix), refused in the browser above 2.5 MB; the server checks the bytes again. */
export async function fileToBase64(file: File): Promise<string> {
  if (file.size > 2_621_440) throw new Error("The photo is larger than 2.5 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
