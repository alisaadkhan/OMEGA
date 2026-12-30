import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "@mushin/core";
import {
  claimLinkPreviewSchema, codeRequestSchema, codeResponseSchema, createCreatorAccountSchema, creatorClaimSchema, creatorMarketplaceSchema, creatorOwnReviewsSchema, creatorPortalDataSchema,
  creatorProfileFieldsSchema, creatorRatesSchema, creatorReplySchema, creatorStudioSchema, creatorThreadsSchema, demographicsBreakdownSchema, portfolioItemInputSchema,
  proofImageSchema, startClaimResponseSchema, startClaimSchema, updateCreatorAccountSchema, verificationResultSchema,
} from "@mushin/contracts";
import { sql } from "drizzle-orm";
import type { SystemTx } from "@mushin/db";
import { tenantOf } from "../../auth/customer-guard";
import type { AppModule, PreHandler } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { isVisibleCreator, lockedForWorkspace } from "../creators/index";
import type { StaffAction } from "../staff/index";
import { createClaimCore, createClaimService, type ClaimDeps, type Identity } from "./claims";
import { createMessages } from "./messages";
import { createMethods } from "./methods";
import * as data from "./portal-data";
import * as repo from "./repository";
import { registerCreatorStaffRoutes } from "./staff-routes";

export { logBrandLeak } from "./messages";
export { maskOrderLinks, maskOrderText, ownReviews } from "./portal-data";
export { youtubeOAuth, pendingReviewAdapter } from "./verification";

const idParams = z.object({ id: z.uuid() });
const OUTCOME_TEXT: Record<string, string> = {
  verified: "Verified. Your profile is now yours to manage.",
  auto_verified: "Linked from your verified account: this account is verified.",
  linked_pending: "Added. Link it from your verified account's bio, then press \"Check link\".",
  unverified: "Claim started. Choose how to prove the account is yours.",
  disputed: "Another person has already verified this account. MUSHIN staff will review both claims.",
  email_mismatch: "Your sign-in email is not the address MUSHIN contacted, so the link alone cannot verify you. Choose another method.",
};

/**
 * Creator portal (Stage 2, CP-4): /v1/creator/* for the creator side of an account, the brand-side read of a creator's
 * published data, and the /_omega_ claim, demographics and contact-sharing queues. Payouts are Stage 3.
 */
export function createCreatorPortalModule(o: ClaimDeps & { requireStaff: (a: StaffAction) => PreHandler }): {
  module: AppModule;
  issueClaimLink: (tx: SystemTx, creatorId: string, recipientHash: string) => Promise<string | null>;
  /** Re-checks every re-listed page (0163): for callers outside the portal, such as MUSHIN account deletion. */
  undoStaleRelists: () => Promise<void>;
} {
  const core = createClaimCore(o);
  const claims = createClaimService(o, core);
  const methods = createMethods(o, core);
  const messages = createMessages({ db: o.db, core });
  const who = (req: FastifyRequest): Identity => {
    if (!req.customer) throw new AppError("UNAUTHENTICATED", "Authentication required");
    return { userId: req.customer.userId, email: req.customer.email };
  };

  const claimView = (id: Identity, claimId: string) => claims.claimView(id, claimId);
  const result = async (id: Identity, r: { claimId: string; result: string; message: string }) => ({ claim: await claimView(id, r.claimId), result: r.result, message: r.message });

  /** Portal edits: drafts until verified; read-only for a protected minor until staff review. */
  async function edit<T>(id: Identity, fn: (tx: SystemTx, ctx: data.PortalCtx) => Promise<T>): Promise<z.output<typeof creatorPortalDataSchema>> {
    const reindex = await o.db.withSystem(async (tx) => {
      const a = await core.requireAccount(tx, id.userId);
      const anchor = await repo.verifiedAnchor(tx, a.id);
      if (anchor?.protected_minor) throw new AppError("FORBIDDEN", "This profile is read-only until MUSHIN staff review it.");
      const ctx = await core.ctxFor(tx, a);
      if (!ctx.draftClaimId) throw new AppError("CONFLICT", "Claim one of your accounts first.");
      await fn(tx, ctx);
      return ctx.creatorId ? [ctx.creatorId] : [];
    });
    await o.reindex(reindex);
    return portal(id);
  }
  const portal = (id: Identity) => o.db.withSystem(async (tx) => data.readPortal(tx, await core.ctxFor(tx, await core.requireAccount(tx, id.userId))));

  const module: AppModule = {
    name: "creator-portal",
    register(app, guards) {
      // The creator portal acts as the person (roles, 29 Dec): opening it never creates a brand workspace.
      const read = { preHandler: guards.account ?? guards.customer };
      const write = { preHandler: [guards.account ?? guards.customer, guards.idempotent] };
      const brandRead = { preHandler: guards.customer };

      app.get("/v1/creator/studio", read, async (req, reply) => sendOk(reply, creatorStudioSchema, await claims.studio(who(req))));
      app.post("/v1/creator/account", write, async (req, reply) => {
        const body = parseInput(createCreatorAccountSchema, req.body);
        // One account is a brand OR a creator (owner, 30 Dec): a brand account never opens a creator account.
        // Memberships are read under the person's own RLS context, as GET /v1/account does.
        const userId = who(req).userId;
        const brand = (await o.db.withUser(userId, (tx) => tx.execute(sql`select 1 from wp.workspace_members where user_id = ${userId} limit 1`))).length > 0;
        await o.db.withSystem(async (tx) => {
          if (brand && !(await repo.accountOf(tx, userId))) {
            throw new AppError("FORBIDDEN", "This is a brand account. To join as a creator, sign up with a different email.", { reason: "one_role_per_account" });
          }
          await repo.acceptAgreement(tx, userId, body.agreementVersion);
        });
        return sendOk(reply, creatorStudioSchema, await claims.studio(who(req)), 201);
      });
      app.patch("/v1/creator/account", write, async (req, reply) => {
        const body = parseInput(updateCreatorAccountSchema, req.body);
        await o.db.withSystem(async (tx) => repo.updateAccount(tx, (await core.requireAccount(tx, who(req).userId)).id, body));
        return sendOk(reply, creatorStudioSchema, await claims.studio(who(req)));
      });
      // Deleting creator data is done by MUSHIN staff (claims, proofs and catalogue links are audited); this records the request.
      app.post("/v1/creator/account/deletion-request", write, async (req, reply) => {
        const ids = await o.db.withSystem(async (tx) => {
          await repo.updateAccount(tx, (await core.requireAccount(tx, who(req).userId)).id, { deletionRequested: true });
          // A page re-listed on this person's consent hides again and its removal goes back on the list (0163).
          return repo.undoStaleRelists(tx, null);
        });
        await o.reindex(ids);
        return sendOk(reply, creatorStudioSchema, await claims.studio(who(req)));
      });

      app.post("/v1/creator/claim-links/preview", read, async (req, reply) => {
        const { token } = parseInput(z.object({ token: z.string().trim().min(20).max(100) }), req.body);
        return sendOk(reply, claimLinkPreviewSchema, await claims.previewLink(who(req), token, req.ip));
      });
      app.post("/v1/creator/claims", write, async (req, reply) => {
        const body = parseInput(startClaimSchema, req.body);
        const id = who(req);
        const r = "token" in body ? await claims.startFromToken(id, body.token, body.relationship, req.ip) : await claims.startFromUrl(id, body.url, body.relationship, req.ip, body.relist === true);
        return sendOk(reply, startClaimResponseSchema, { claim: await claimView(id, r.claimId), outcome: r.outcome, message: OUTCOME_TEXT[r.outcome] ?? "" }, 201);
      });
      app.get("/v1/creator/claims/:id", read, async (req, reply) => sendOk(reply, creatorClaimSchema, await claimView(who(req), parseInput(idParams, req.params).id)));
      app.post("/v1/creator/claims/:id/anchor-check", write, async (req, reply) => sendOk(reply, verificationResultSchema, await result(who(req), await methods.scan(who(req), parseInput(idParams, req.params).id))));
      app.post("/v1/creator/claims/:id/codes", write, async (req, reply) => {
        const { method } = parseInput(codeRequestSchema, req.body);
        return sendOk(reply, codeResponseSchema, await methods.code(who(req), parseInput(idParams, req.params).id, method));
      });
      app.post("/v1/creator/claims/:id/bio-check", write, async (req, reply) => sendOk(reply, verificationResultSchema, await result(who(req), await methods.checkBio(who(req), parseInput(idParams, req.params).id))));
      app.post("/v1/creator/claims/:id/screenshot", { preHandler: write.preHandler, bodyLimit: 3_000_000 }, async (req, reply) => {
        const { image } = parseInput(proofImageSchema, req.body);
        return sendOk(reply, verificationResultSchema, await result(who(req), await methods.screenshot(who(req), parseInput(idParams, req.params).id, image)));
      });
      app.post("/v1/creator/claims/:id/oauth/start", write, async (req, reply) => reply.send(await methods.oauthStart(who(req), parseInput(idParams, req.params).id)));
      app.post("/v1/creator/oauth/complete", write, async (req, reply) => {
        const body = parseInput(z.object({ code: z.string().min(1).max(2000), state: z.string().min(10).max(400) }), req.body);
        return sendOk(reply, verificationResultSchema, await result(who(req), await methods.oauthComplete(who(req), body.code, body.state)));
      });

      app.get("/v1/creator/portal", read, async (req, reply) => sendOk(reply, creatorPortalDataSchema, await portal(who(req))));
      app.get("/v1/creator/reviews", read, async (req, reply) => sendOk(reply, creatorOwnReviewsSchema,
        await o.db.withSystem(async (tx) => data.ownReviews(tx, (await core.requireAccount(tx, who(req).userId)).id))));
      app.put("/v1/creator/profile", write, async (req, reply) => {
        const fields = parseInput(creatorProfileFieldsSchema, req.body);
        return sendOk(reply, creatorPortalDataSchema, await edit(who(req), (tx, ctx) => data.saveProfile(tx, ctx, fields)));
      });
      app.put("/v1/creator/rates", write, async (req, reply) => {
        const { tiers } = parseInput(creatorRatesSchema, req.body);
        return sendOk(reply, creatorPortalDataSchema, await edit(who(req), (tx, ctx) => data.saveRates(tx, ctx, tiers)));
      });
      app.put("/v1/creator/demographics/:id", write, async (req, reply) => {
        const profileId = parseInput(idParams, req.params).id;
        const breakdown = parseInput(demographicsBreakdownSchema, req.body);
        return sendOk(reply, creatorPortalDataSchema, await edit(who(req), async (tx, ctx) => {
          const p = ctx.profiles.find((x) => x.profileId === profileId);
          if (!p) throw new AppError("NOT_FOUND", "Account not found");
          if (!p.owner) throw new AppError("FORBIDDEN", "Only the account's owner can add its audience numbers.", { reason: "owner_only" });
          await data.saveDemographics(tx, ctx, profileId, breakdown);
        }));
      });
      app.post("/v1/creator/demographics/:id/proof", { preHandler: write.preHandler, bodyLimit: 3_000_000 }, async (req, reply) => {
        const profileId = parseInput(idParams, req.params).id;
        const { image } = parseInput(proofImageSchema, req.body);
        const id = who(req);
        const account = await o.db.withSystem((tx) => core.requireAccount(tx, id.userId));
        const proof = await methods.demographicsProof(account.id, image);
        return sendOk(reply, creatorPortalDataSchema, await edit(id, async (tx, ctx) => {
          const p = ctx.profiles.find((x) => x.profileId === profileId);
          if (!p || !p.verified || !ctx.creatorId) throw new AppError("CONFLICT", "Save self-reported numbers for a verified account first.");
          await data.requestDemographicsCheck(tx, ctx, profileId, proof.key, proof.contentType);
        }));
      });
      app.put("/v1/creator/portfolio", write, async (req, reply) => {
        const { items } = parseInput(z.object({ items: z.array(portfolioItemInputSchema).max(30) }), req.body);
        return sendOk(reply, creatorPortalDataSchema, await edit(who(req), (tx, ctx) => data.savePortfolio(tx, ctx, items)));
      });

      app.get("/v1/creator/messages", read, async (req, reply) => sendOk(reply, creatorThreadsSchema, await messages.threads(who(req))));
      app.post("/v1/creator/messages/:id", write, async (req, reply) => {
        const { body } = parseInput(creatorReplySchema, req.body);
        return sendOk(reply, creatorThreadsSchema, await messages.reply(who(req), parseInput(idParams, req.params).id, body));
      });

      // Brand side: what a creator published, for a creator this account may see (same rule as the profile page).
      app.get("/v1/creators/:id/marketplace", brandRead, async (req, reply) => {
        const creatorId = parseInput(idParams, req.params).id;
        const ctx = tenantOf(req);
        const visible = await o.db.withTenant({ userId: ctx.userId, workspaceId: ctx.workspaceId }, async (tx) => (await isVisibleCreator(tx, creatorId)) && !(await lockedForWorkspace(tx, creatorId, new Date())));
        if (!visible) throw new AppError("NOT_FOUND", "Creator not found");
        return sendOk(reply, creatorMarketplaceSchema, await o.db.withSystem((tx) => data.marketplaceFor(tx, creatorId)));
      });

      registerCreatorStaffRoutes(app, { db: o.db, storage: o.storage, core, methods, reindex: o.reindex, requireStaff: o.requireStaff });
    },
  };
  const undoStaleRelists = async () => {
    await o.reindex(await o.db.withSystem((tx) => repo.undoStaleRelists(tx, null)));
  };
  return { module, issueClaimLink: claims.issueClaimLink, undoStaleRelists };
}

