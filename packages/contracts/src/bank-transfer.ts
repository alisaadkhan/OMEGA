import { z } from "zod";
import { billingIntervalSchema, planIdSchema } from "./billing";

/**
 * Pay by bank transfer (owner, 8 Dec): the customer pays MUSHIN's bank account, then sends a photo of the transfer
 * receipt. Staff review it; approving gives the plan or the top-up credits. The amount is set by the server's prices.
 */
export const BANK_PROOF_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** At most 2.5 MB after the browser shrinks the photo. */
export const BANK_PROOF_MAX_BYTES = 2_621_440;

export const bankTransferSubmitSchema = z
  .object({
    kind: z.enum(["subscription", "topup"]),
    planId: planIdSchema.optional(),
    interval: billingIntervalSchema.optional(),
    packId: z.string().min(1).max(60).optional(),
    payerReference: z.string().trim().min(1).max(100).optional(),
    note: z.string().trim().min(1).max(500).optional(),
    imageType: z.enum(BANK_PROOF_IMAGE_TYPES),
    /** The receipt photo, base64 (no data: prefix). */
    imageBase64: z.string().min(16).max(Math.ceil((BANK_PROOF_MAX_BYTES * 4) / 3) + 4),
  })
  .refine((v) => (v.kind === "subscription" ? !!v.planId && !!v.interval && !v.packId : !!v.packId && !v.planId && !v.interval), {
    message: "Choose a plan and billing period, or a credit pack",
  });
export type BankTransferSubmit = z.infer<typeof bankTransferSubmitSchema>;

export const bankProofStatusSchema = z.enum(["pending", "approved", "rejected"]);
export const bankProofSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["subscription", "topup"]),
  planId: z.string().nullable(),
  planName: z.string().nullable(),
  interval: billingIntervalSchema.nullable(),
  packId: z.string().nullable(),
  packCredits: z.number().int().nullable(),
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
  payerReference: z.string().nullable(),
  note: z.string().nullable(),
  status: bankProofStatusSchema,
  decisionNote: z.string().nullable(),
  decidedAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type BankProof = z.infer<typeof bankProofSchema>;
export const bankProofListSchema = z.object({ proofs: z.array(bankProofSchema) });

/** Staff view of a receipt: the customer's account and who sent it, plus who decided. */
export const staffBankProofSchema = bankProofSchema.extend({
  workspaceId: z.uuid(),
  workspaceName: z.string(),
  submittedByName: z.string().nullable(),
  submittedByEmail: z.string().nullable(),
  imageType: z.enum(BANK_PROOF_IMAGE_TYPES),
  imageBytes: z.number().int(),
  decidedByName: z.string().nullable(),
});
export type StaffBankProof = z.infer<typeof staffBankProofSchema>;
export const staffBankProofListSchema = z.object({ proofs: z.array(staffBankProofSchema) });
export const staffBankProofDecisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), note: z.string().trim().max(500).optional() }),
  z.object({ decision: z.literal("reject"), note: z.string().trim().min(5).max(500) }),
]);
export type StaffBankProofDecision = z.infer<typeof staffBankProofDecisionSchema>;

/** Outreach log (owner, 8 Dec): every customer conversation with a creator and every staff email to a creator. */
export const staffOutreachItemSchema = z.object({
  id: z.string(),
  source: z.enum(["customer", "staff"]),
  workspaceId: z.uuid().nullable(),
  workspaceName: z.string().nullable(),
  senderName: z.string().nullable(),
  senderEmail: z.string().nullable(),
  creatorId: z.uuid().nullable(),
  creatorName: z.string().nullable(),
  creatorHandle: z.string().nullable(),
  creatorPlatform: z.string().nullable(),
  campaignName: z.string().nullable(),
  subject: z.string().nullable(),
  status: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  lastAt: z.iso.datetime({ offset: true }),
  sent: z.number().int(),
  failed: z.number().int(),
  replies: z.number().int(),
  firstMessage: z.string().nullable(),
});
export type StaffOutreachItem = z.infer<typeof staffOutreachItemSchema>;
export const staffOutreachListSchema = z.object({ items: z.array(staffOutreachItemSchema), canReadContent: z.boolean().default(false) });
export const staffOutreachThreadSchema = z.object({
  messages: z.array(
    z.object({
      id: z.uuid(),
      direction: z.enum(["out", "in"]),
      status: z.string(),
      body: z.string(),
      failureReason: z.string().nullable(),
      createdAt: z.iso.datetime({ offset: true }),
      senderName: z.string().nullable(),
    }),
  ),
});
export type StaffOutreachThread = z.infer<typeof staffOutreachThreadSchema>;
