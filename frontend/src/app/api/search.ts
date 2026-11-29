import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  creatorProfileSchema,
  interpretResponseSchema,
  lookupResponseSchema,
  revealRemovedSchema,
  revealResponseSchema,
  savedSearchListSchema,
  savedSearchSchema,
  searchResponseSchema,
  type SearchFilters,
  type SearchRequest,
} from "@mushin/contracts";
import { useAuth } from "../auth/AuthContext";
import { ApiError, apiRequest } from "./client";

export function useCreatorSearch(req: SearchRequest | null) {
  const { status } = useAuth();
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["search", req],
    queryFn: async () => {
      const out = await apiRequest("/v1/search", searchResponseSchema, { method: "POST", body: req }).catch((err: unknown) => {
        // A changed price is refused (409) and charges nothing: reload the prices so the next attempt shows the new one.
        if (err instanceof ApiError && err.status === 409) void qc.invalidateQueries({ queryKey: ["billing"] });
        throw err;
      });
      // A new logical search spends credits: refresh the balance shown in the app.
      if (out.charged) void qc.invalidateQueries({ queryKey: ["billing"] });
      return out;
    },
    enabled: status === "signedIn" && req !== null,
    // Results stay until reload or sign-out: coming back to Search shows them again without searching (and paying) twice.
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

export function useInterpret() {
  return useMutation({
    // `previous`: the search on screen, so a follow-up ("only YouTube") refines it instead of starting over.
    mutationFn: ({ text, previous }: { text: string; previous?: { text: string; filters: SearchFilters } }) =>
      apiRequest("/v1/search/interpret", interpretResponseSchema, { method: "POST", body: previous ? { text, previous } : { text } }),
  });
}

export function useSavedSearches() {
  const { status } = useAuth();
  return useQuery({ queryKey: ["search", "saved"], queryFn: () => apiRequest("/v1/search/saved", savedSearchListSchema), enabled: status === "signedIn" });
}

export function useCreateSavedSearch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; queryText: string; filters: SearchFilters }) => apiRequest("/v1/search/saved", savedSearchSchema, { method: "POST", body }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["search", "saved"] }),
  });
}

export function useDeleteSavedSearch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiRequest(`/v1/search/saved/${id}`, z.null(), { method: "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["search", "saved"] }),
  });
}

/** Polls every 2 s for up to 30 s while the AI summary is being written. */
export function useCreatorProfile(id: string | null) {
  const { status } = useAuth();
  return useQuery({
    queryKey: ["creator", id],
    queryFn: () => apiRequest(`/v1/creators/${id ?? ""}`, creatorProfileSchema),
    enabled: status === "signedIn" && id !== null,
    refetchInterval: (q) => (q.state.data?.summary.status === "generating" && q.state.dataUpdateCount < 15 ? 2000 : false),
  });
}

export function useRevealContact(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (confirmedCost: number) =>
      apiRequest(`/v1/creators/${id ?? ""}/reveal`, revealResponseSchema, { method: "POST", body: { confirmedCost }, idempotencyKey: crypto.randomUUID() }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["creator", id] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
    },
  });
}

export function useCreatorLookup(q: string) {
  const { status } = useAuth();
  const text = q.trim();
  return useQuery({
    queryKey: ["creator", "lookup", text],
    queryFn: () => apiRequest(`/v1/creators/lookup?q=${encodeURIComponent(text)}`, lookupResponseSchema),
    enabled: status === "signedIn" && text.length >= 2,
    staleTime: 30_000,
  });
}

/** Free reassessment from stored data (no niche needed, no discovery run); the profile refreshes when the worker is done. */
export function useReassessCreator(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest(`/v1/creators/${id ?? ""}/reassess`, z.object({ status: z.enum(["queued", "recent"]) }), { method: "POST" }),
    onSuccess: () => setTimeout(() => void qc.invalidateQueries({ queryKey: ["creator", id] }), 8000),
  });
}

export function useForgetReveal(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiRequest(`/v1/creators/${id ?? ""}/reveal`, revealRemovedSchema, { method: "DELETE" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["creator", id] }),
  });
}
