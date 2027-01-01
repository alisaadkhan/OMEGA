import { z } from "zod";
import { creatorCardSchema } from "./search";

/**
 * Upload creators from Search (owner, 29 Nov): a small file of profile links or usernames. Each creator MUSHIN finds costs
 * the "upload_creator" price (200 credits), is checked like any new creator, joins the catalogue, and is always shown to
 * the account that uploaded it. Lines that point to no creator cost nothing.
 */
export const UPLOAD_MAX_LINES = 50;
export const UPLOAD_MAX_BYTES = 64 * 1024;
const platform = z.enum(["instagram", "tiktok", "youtube"]);
const lines = z.array(z.string().trim().min(1).max(300)).min(1).max(UPLOAD_MAX_LINES, `Upload up to ${UPLOAD_MAX_LINES} creators at a time`);

/** Bare usernames are read on `platform`; full links say their own platform. */
export const creatorUploadPreviewRequestSchema = z.object({ lines, platform: platform.default("instagram") });
export const creatorUploadRequestSchema = creatorUploadPreviewRequestSchema.extend({ confirmedCostEach: z.number().int().min(0) });

export const uploadLineSchema = z.object({
  input: z.string(),
  platform: platform.nullable(),
  handle: z.string().nullable(),
  /**
   * Preview: ready (will be charged), invalid (not a profile link or username), repeat (same creator twice in the file),
   * blocked (this creator can't be added). After upload: added (charged, creator shown), fetching (charged once found),
   * unavailable (not fetched now, nothing charged), plus invalid / repeat / blocked.
   */
  status: z.enum(["ready", "invalid", "repeat", "blocked", "added", "fetching", "unavailable"]),
  creatorId: z.string().nullable(),
});
export type UploadLine = z.infer<typeof uploadLineSchema>;
export const creatorUploadPreviewSchema = z.object({ rows: z.array(uploadLineSchema), costEach: z.number().int(), ready: z.number().int() });
export const creatorUploadResultSchema = z.object({ rows: z.array(uploadLineSchema), creditsCharged: z.number().int(), creditsHeld: z.number().int() });

/** "My uploads" in Search: every creator this account uploaded, whatever the catalogue rules say. */
export const myUploadsSchema = z.object({
  creators: z.array(z.object({
    id: z.string(), displayName: z.string(), handle: z.string(), platform: platform, avatarUrl: z.string().nullable(), addedAt: z.string(),
    /** In general search for every brand (1 Jan): the same gate as search (platform.creator_is_search_eligible). */
    inSearch: z.boolean().optional(),
    /** What still keeps it out of general search, as plain codes the UI words; empty when in search. Never a contact value. */
    notInSearch: z.array(z.enum(["email", "niche", "location", "account_type", "followers"])).optional(),
  })),
  fetching: z.array(z.object({ input: z.string(), platform, status: z.enum(["fetching", "failed"]) })),
  // Owner, 7 Dec: "Your creators" opens as a page with the same cards as Search.
  cards: z.array(creatorCardSchema),
});
export type MyUploads = z.infer<typeof myUploadsSchema>;

/** "Was this contact right?" after reaching out (owner, 29 Nov). */
export const contactFeedbackSchema = z.object({ correct: z.boolean() });
export const contactFeedbackResultSchema = z.object({ correct: z.boolean(), confirmed: z.number().int() });
