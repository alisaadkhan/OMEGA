import { sql } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { AiReviewOutcome, AiReviewProvider } from "@mushin/integrations";
import type { AppModule, PreHandler } from "../../http/types";
import { parseInput } from "../../http/validate";
import { recordStaffAudit, type StaffAction, type StaffPrincipal } from "../staff/index";

/**
 * Staff AI review (CP-3, spec §20): a status card and an advisory second opinion on one creator for Creator Checks.
 * Advisory only: nothing here changes the creator, a claim, money or an account; the reviewer decides. Possible minors,
 * hidden creators and creators reserved for one account are never sent to an outside model. Every request is audited
 * (task, outcome and model; never the evidence or the answer text).
 */
const idSchema = z.object({ id: z.uuid() });

type CreatorRow = {
  status: string; is_minor: boolean; minor_override_by_staff_id: string | null; hidden_at: string | null; reserved: boolean;
  display_name: string; primary_handle: string | null; niche_main: string | null; city: string | null; country: string | null; version: string;
};
type ProfileRow = { platform: string; handle: string; canonical_url: string | null; followers: number | null; bio: string | null };

export function createAiReviewModule(o: { db: Db; provider: AiReviewProvider; requireStaff: (action: StaffAction) => PreHandler }): AppModule {
  const staffOf = (req: FastifyRequest): StaffPrincipal => {
    if (!req.staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
    return req.staff;
  };

  return {
    name: "ai-review",
    register(app) {
      app.get("/admin/v1/ai-review/status", { preHandler: o.requireStaff("ai_review.status.read") }, async (_req, reply) => reply.send(o.provider.status()));

      app.post("/admin/v1/ai-review/creators/:id", { preHandler: o.requireStaff("ai_review.request") }, async (req, reply) => {
        const staff = staffOf(req);
        const { id } = parseInput(idSchema, req.params);
        const { creator, profiles } = await o.db.withSystem(async (tx) => {
          const [c] = await tx.execute<CreatorRow>(sql`
            select status, is_minor, minor_override_by_staff_id, hidden_at, (exclusive_workspace_id is not null and exclusive_until > now()) reserved,
              display_name, primary_handle, niche_main, city, country, floor(extract(epoch from updated_at) * 1000000)::bigint::text version
            from gcp.creators where id = ${id}`);
          const p = c ? await tx.execute<ProfileRow>(sql`
            select platform, handle, canonical_url, followers, bio from gcp.creator_profiles where creator_id = ${id} order by followers desc nulls last limit 4`) : [];
          return { creator: c, profiles: [...p] };
        });
        if (!creator) throw new AppError("NOT_FOUND", "Creator not found");

        let outcome: AiReviewOutcome;
        if ((creator.is_minor && !creator.minor_override_by_staff_id) || creator.hidden_at !== null || creator.reserved) {
          outcome = { kind: "manual", reason: "protected_case" };
        } else {
          const fields: Record<string, string> = { display_name: creator.display_name };
          if (creator.primary_handle) fields.primary_handle = creator.primary_handle;
          if (creator.niche_main) fields.niche = creator.niche_main;
          if (creator.city) fields.city = creator.city;
          if (creator.country) fields.country = creator.country;
          profiles.forEach((p, i) => {
            fields[`profile_${i + 1}`] = `${p.platform} @${p.handle}${p.followers !== null ? `, ${p.followers} followers` : ""}${p.canonical_url ? `, ${p.canonical_url}` : ""}`;
            if (p.bio) fields[`profile_${i + 1}_bio`] = p.bio;
          });
          outcome = await o.provider.review({ task: "creator_checks", caseId: id, caseVersion: creator.version, fields });
        }

        await o.db.withSystem((tx) => recordStaffAudit(tx, {
          staffId: staff.staffId, action: "ai_review.requested", targetType: "creator", targetId: id, ip: req.ip, requestId: req.id,
          metadata: {
            // The case version the advice is about, so every re-run stays in the history next to the earlier ones.
            task: "creator_checks", caseVersion: creator.version, outcome: outcome.kind, reason: outcome.kind === "manual" ? outcome.reason : null,
            recommendation: outcome.kind === "advisory" ? outcome.result.recommendation : null, model: outcome.meta?.model ?? null,
          },
        }));
        return reply.send({ outcome, advisoryOnly: true });
      });
    },
  };
}
