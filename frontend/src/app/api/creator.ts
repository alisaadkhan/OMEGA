import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  CREATOR_AGREEMENT_VERSION, claimLinkPreviewSchema, codeResponseSchema, creatorClaimSchema, creatorMarketplaceSchema, creatorOwnReviewsSchema, creatorPortalDataSchema,
  creatorStudioSchema, creatorThreadsSchema, startClaimResponseSchema, verificationResultSchema,
  type CreatorProfileFields, type CreatorRateTier, type DemographicsBreakdown,
} from "@mushin/contracts";
import { apiRequest } from "./client";

/** Creator portal (Stage 2). Every write sends a fresh idempotency key; the server checks every rule again. */
const write = (method: string, body?: unknown) => ({ method, ...(body === undefined ? {} : { body }), idempotencyKey: crypto.randomUUID() });
const STUDIO = ["creator", "studio"] as const;
const PORTAL = ["creator", "portal"] as const;

export function useCreatorStudio(enabled = true) {
  return useQuery({ queryKey: STUDIO, queryFn: () => apiRequest("/v1/creator/studio", creatorStudioSchema), enabled });
}
export function useCreatorPortalData(enabled: boolean) {
  return useQuery({ queryKey: PORTAL, queryFn: () => apiRequest("/v1/creator/portal", creatorPortalDataSchema), enabled });
}

/** The creator's own revealed brand reviews, as brands see them on the profile (0165). */
export function useCreatorOwnReviews(enabled: boolean) {
  return useQuery({ queryKey: ["creator", "reviews"], queryFn: () => apiRequest("/v1/creator/reviews", creatorOwnReviewsSchema), enabled });
}

/** Refreshes what a creator action can change: the studio (claims, completeness) and the portal data. */
function useRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["creator"] });
  };
}

export function useAcceptAgreement() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: () => apiRequest("/v1/creator/account", creatorStudioSchema, write("POST", { agreementVersion: CREATOR_AGREEMENT_VERSION })), onSuccess: refresh });
}
export function useUpdateCreatorAccount() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (v: { availability?: "available" | "busy" | "paused"; notifyClaimAttempts?: boolean; notifyMessages?: boolean }) => apiRequest("/v1/creator/account", creatorStudioSchema, write("PATCH", v)),
    onSuccess: refresh,
  });
}
export function useRequestDeletion() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: () => apiRequest("/v1/creator/account/deletion-request", creatorStudioSchema, write("POST")), onSuccess: refresh });
}

export function useClaimLinkPreview(token: string | null) {
  return useQuery({
    queryKey: ["creator", "claim-link", token],
    queryFn: () => apiRequest("/v1/creator/claim-links/preview", claimLinkPreviewSchema, { method: "POST", body: { token } }),
    enabled: Boolean(token),
    retry: false,
  });
}
export function useStartClaim() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (v: { token: string; relationship: "owner" | "authorized_manager" } | { url: string; relationship: "owner" | "authorized_manager"; relist?: true }) =>
      apiRequest("/v1/creator/claims", startClaimResponseSchema, write("POST", v)),
    onSuccess: refresh,
  });
}
export function useClaim(id: string | null) {
  return useQuery({ queryKey: ["creator", "claim", id], queryFn: () => apiRequest(`/v1/creator/claims/${id}`, creatorClaimSchema), enabled: Boolean(id) });
}

/** The verification methods on one claim. */
export function useClaimActions(claimId: string) {
  const refresh = useRefresh();
  const base = `/v1/creator/claims/${claimId}`;
  return {
    anchorCheck: useMutation({ mutationFn: () => apiRequest(`${base}/anchor-check`, verificationResultSchema, write("POST")), onSuccess: refresh }),
    code: useMutation({ mutationFn: (method: "tier3b_dm" | "tier3c_bio_code") => apiRequest(`${base}/codes`, codeResponseSchema, write("POST", { method })), onSuccess: refresh }),
    bioCheck: useMutation({ mutationFn: () => apiRequest(`${base}/bio-check`, verificationResultSchema, write("POST")), onSuccess: refresh }),
    screenshot: useMutation({ mutationFn: (image: string) => apiRequest(`${base}/screenshot`, verificationResultSchema, write("POST", { image })), onSuccess: refresh }),
    oauthStart: useMutation({ mutationFn: () => apiRequest(`${base}/oauth/start`, z.object({ url: z.url() }), write("POST")) }),
  };
}
export function useCompleteOAuth() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (v: { code: string; state: string }) => apiRequest("/v1/creator/oauth/complete", verificationResultSchema, write("POST", v)), onSuccess: refresh });
}

export function usePortalSaves() {
  const qc = useQueryClient();
  const done = (data: z.output<typeof creatorPortalDataSchema>) => {
    qc.setQueryData(PORTAL, data);
    void qc.invalidateQueries({ queryKey: STUDIO });
  };
  return {
    profile: useMutation({ mutationFn: (f: CreatorProfileFields) => apiRequest("/v1/creator/profile", creatorPortalDataSchema, write("PUT", f)), onSuccess: done }),
    rates: useMutation({ mutationFn: (tiers: CreatorRateTier[]) => apiRequest("/v1/creator/rates", creatorPortalDataSchema, write("PUT", { tiers })), onSuccess: done }),
    demographics: useMutation({
      mutationFn: (v: { profileId: string; breakdown: DemographicsBreakdown }) => apiRequest(`/v1/creator/demographics/${v.profileId}`, creatorPortalDataSchema, write("PUT", v.breakdown)),
      onSuccess: done,
    }),
    demographicsProof: useMutation({
      mutationFn: (v: { profileId: string; image: string }) => apiRequest(`/v1/creator/demographics/${v.profileId}/proof`, creatorPortalDataSchema, write("POST", { image: v.image })),
      onSuccess: done,
    }),
    portfolio: useMutation({
      mutationFn: (items: { title: string; url: string | null; platform: "instagram" | "tiktok" | "youtube" | "facebook" | "website" | null; description: string; position: number }[]) =>
        apiRequest("/v1/creator/portfolio", creatorPortalDataSchema, write("PUT", { items })),
      onSuccess: done,
    }),
  };
}

export function useCreatorThreads(enabled: boolean) {
  return useQuery({ queryKey: ["creator", "messages"], queryFn: () => apiRequest("/v1/creator/messages", creatorThreadsSchema), enabled, refetchInterval: 60_000 });
}
export function useCreatorReply(approachId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => apiRequest(`/v1/creator/messages/${approachId}`, creatorThreadsSchema, write("POST", { body })),
    onSuccess: (data) => {
      qc.setQueryData(["creator", "messages"], data);
      void qc.invalidateQueries({ queryKey: STUDIO });
    },
  });
}

/** Brand side: what a creator published on MUSHIN (Creator Profile panel). */
export function useCreatorMarketplace(creatorId: string | null) {
  return useQuery({ queryKey: ["creators", "marketplace", creatorId], queryFn: () => apiRequest(`/v1/creators/${creatorId}/marketplace`, creatorMarketplaceSchema), enabled: Boolean(creatorId), staleTime: 60_000, retry: false });
}

/** A chosen image file as a data URL, refused before upload when it is not PNG/JPEG/WebP or too large. */
export function readImageFile(file: File, maxBytes: number): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return Promise.reject(new Error("Choose a PNG, JPEG or WebP image."));
  if (file.size > maxBytes) return Promise.reject(new Error(`The image is larger than ${Math.round(maxBytes / 1_000_000)} MB.`));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not read the image."));
    r.readAsDataURL(file);
  });
}
