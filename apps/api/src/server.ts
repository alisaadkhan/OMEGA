import { sql } from "drizzle-orm";
import { trialReceivedEmail } from "./email/templates/trial-received";
import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createLogger, loadApiConfig, loadWorkerConfig } from "@mushin/core";
import { createDatabase, createDbProviderCallSink, llmSpendSince, providerPaused, purgeExpiredRecords, recordAlertEvent, UNVERIFIED_TLS_WARNING, workerHeartbeatAgeSeconds } from "@mushin/db";
import { createAiReviewProvider, createLlm, renewGmailWatch, createObjectStorage, createProfileScraper, createPayments, createSearchIndex, MockEmailProvider, notifyEmailProvider, pausableLlm, ResendEmailProvider } from "@mushin/integrations";
import { buildApp } from "./app";
import { createSupabaseEmailVerification, createSupabaseIdentityDeletion, createSupabasePasswordSet, createSupabaseTwoStepStatus } from "./auth/auth-admin";
import { createAccountGuard, createCustomerGuard } from "./auth/customer-guard";
import { createCustomerTokenVerifier, remoteJwks } from "./auth/customer-token";
import { searchReadiness } from "./http/health";
import { createHumanCheck } from "./http/turnstile";
import type { Guards, ReadinessCheck } from "./http/types";
import { createAudienceModule, createAudienceService } from "./modules/audience";
import { createBillingModule, createBillingService, noAccessCache } from "./modules/billing";
import { createCreatorIndexer, createCreatorReviewsModule, createCreatorsModule, createCreatorsService, createEraser, createPostgresCatalogSearch, createRemovalService, expireYoutubeApiData, createEnrichmentPipeline, getEnrichmentSettings, refreshDueYoutube } from "./modules/creators";
import { createAccountOpener, createDiscoveryModule, createDiscoveryService, createUploadService } from "./modules/discovery";
import { createActivityModule, createActivityService } from "./modules/activity";
import { createOpsModule } from "./modules/ops";
import { createFeaturedModule } from "./modules/featured";
import { createNotificationMailer, createNotificationsModule } from "./modules/notifications";
import { createStaffMailer } from "./modules/staffops";
import { redirectedTo, withEmailLog } from "./email/log";
import { createGmailPushModule } from "./modules/gmail/index";
import { createCronModule } from "./modules/cron";
import { createAttachments, createSupportModule, createSupportService } from "./modules/support";
import { createAnalyticsModule, createAnalyticsService } from "./modules/analytics";
import { createCampaignsModule, createCampaignsService } from "./modules/campaigns";
import { createIdentityModule } from "./modules/identity";
import { createImportsModule, createImportsService } from "./modules/imports";
import { createListsModule, createListsService } from "./modules/lists";
import { createOutreachModule } from "./modules/outreach";
import { approachReplyInbox, createApproachFiles, createApproachModule } from "./modules/approach";
import { createPlatformModule } from "./modules/platform";
import { createStaffModule, createStaffTokens, recordStaffAudit } from "./modules/staff";
import { createAlertNotifier, createLogSender, createStaffActions, createStaffOpsModule, createWebhookSender } from "./modules/staffops";
import { createTrialService, createTrialsModule } from "./modules/trials";
import { createInsightsModule } from "./modules/insights";
import { createAiReviewModule } from "./modules/ai-review/index";
import { createCreatorPortalModule, logBrandLeak, pendingReviewAdapter, youtubeOAuth } from "./modules/creator-portal/index";
import { createEscrowModule } from "./modules/escrow/index";
import { MemoryRateLimiter } from "./rate-limit/memory";
import { ipRateLimitHook } from "./rate-limit/plugin";
import { PostgresRateLimiter } from "./rate-limit/postgres";
import { bucketsFromConfig, type RateLimiter } from "./rate-limit/types";

const config = loadApiConfig(process.env);
const logger = createLogger({ level: config.logLevel, name: "api" });
if (!config.databaseCaPem) logger.warn(UNVERIFIED_TLS_WARNING);
const db = createDatabase(config.databaseUrl, { max: config.databasePoolMax, applicationName: "mushin-api", caPem: config.databaseCaPem });
// One notification email provider for the whole API; every send is recorded in staff.email_log (0132, owner 8 Dec).
const notifyMail = withEmailLog(notifyEmailProvider(config.notifyEmail), db, logger);
// Senders (owner, 8 Dec): customers get NOTIFY_EMAIL_FROM; staff alerts and creator emails may have their own.
const notifyFrom = config.notifyEmail.mode === "off" ? "" : config.notifyEmail.from;
const staffFrom = notifyFrom && (config.emailSenders.staff ?? notifyFrom);
const creatorFrom = notifyFrom && (config.emailSenders.creators ?? notifyFrom);
// Customer notification emails (0100): sent by the API itself, as production runs no background worker.
const notificationMailer = createNotificationMailer({
  db,
  provider: notifyMail,
  from: config.notifyEmail.mode === "off" ? "" : config.notifyEmail.from,
  appUrl: config.appUrl,
  logger,
});
// Staff notification emails (0106): new users, subscriptions, trial forms, tickets and reports. Sent while staff use the
// console, at the start of write requests (at most every 20 s, without waiting, while that request keeps the function
// alive) and by the daily cron as the retry.
const staffMailer = createStaffMailer({
  db,
  provider: notifyMail,
  from: staffFrom,
  appUrl: config.appUrl,
  logger,
});
let staffMailAt = 0;
/** Writes that create a staff notification someone should hear about now. */
const STAFF_MAIL_NOW = /(?:^|\/)v1\/(?:public\/trial-requests|support\/tickets(?:\/[^/]+\/messages)?|billing\/bank-transfers)$/;
const staffMailHook = async (req: { method: string }) => {
  if (req.method === "GET" || req.method === "OPTIONS" || Date.now() - staffMailAt < 20_000) return;
  staffMailAt = Date.now();
  void staffMailer.drain(10).catch((err: unknown) => logger.warn({ err }, "staff mailer drain failed"));
};

// Discovery jobs and AI summaries run on the worker: refuse jobs (holding nothing) and report summaries unavailable when
// its heartbeat is missing or older than the staff console's critical threshold, rather than queueing work nothing will
// run. Read at most every 30 s (profiles ask on every open; the heartbeat itself only changes once a minute).
let workerSeen: { at: number; up: boolean } | null = null;
const workerAvailable = async () => {
  if (workerSeen && Date.now() - workerSeen.at < 30_000) return workerSeen.up;
  const age = await db.withSystem((tx) => workerHeartbeatAgeSeconds(tx));
  workerSeen = { at: Date.now(), up: age !== null && age < 300 };
  return workerSeen.up;
};
const buckets = bucketsFromConfig(config.rateLimit);
const readiness: ReadinessCheck[] = [{ name: "database", check: () => db.ping() }];
let limiter: RateLimiter;
if (config.rateLimit.store === "memory") {
  logger.warn("RATE_LIMIT_STORE=memory: rate limits are counted per process (development only)");
  limiter = new MemoryRateLimiter(buckets);
} else {
  // PostgreSQL counters (the Supabase target): shared by every API process; covered by the database readiness check.
  limiter = new PostgresRateLimiter(db, buckets);
}

const payments = createPayments(config.payments, { sink: createDbProviderCallSink(db), logger });
// Plan access is read from the database on each check (audit ARCH-03: no Redis cache; add an in-process one only if measured).
const accessCache = noAccessCache;
// Server-wide switches that plans cannot override (owner plan model 2026-10-16): audience details need an approved
// data source; outreach email a configured provider (test mode delivers nothing); export is built and on.
const capabilities = {
  audienceDetails: config.audienceSources.length > 0,
  outreachEmail: config.outreachEmail.mode === "off" ? ("off" as const) : config.outreachEmail.mode === "test" ? ("test" as const) : ("live" as const),
  export: true,
};
const billing = createBillingService({ db, payments, cache: accessCache, logger, capabilities, paymentsOpen: config.paymentsOpen });
// Creator outreach email; in testing (APPROACH_TEST_RECIPIENT) it goes to the owner instead of the creator.
const emailProvider = redirectedTo(
  withEmailLog(config.outreachEmail.mode === "resend" ? new ResendEmailProvider({ apiKey: config.outreachEmail.apiKey }) : config.outreachEmail.mode === "test" ? new MockEmailProvider() : null, db, logger),
  config.approachTestRecipient,
);
const outreach = createOutreachModule({
  db,
  billing,
  provider: emailProvider,
  from: config.outreachEmail.mode === "off" ? "" : config.outreachEmail.from,
  postalAddress: config.outreachEmail.mode === "off" ? null : config.outreachEmail.postalAddress,
  encryptionKey: config.dataEncryptionKey,
  unsubscribeKey: createHmac("sha256", config.dataEncryptionKey).update("mushin:outreach-unsubscribe").digest(),
  appUrl: config.appUrl,
  webhookSecret: config.outreachEmail.mode === "resend" ? config.outreachEmail.webhookSecret : null,
  logger,
});
// Approach (owner, 6 Dec): sent from the notification mailbox; with Gmail (SMTP) its replies are read back over IMAP.
// Approach attachments (owner, 9 Dec): checked files in private storage; unavailable without storage.
const approachFiles = createApproachFiles({ db, storage: createObjectStorage(config.storage, logger) });
const approach = createApproachModule({
  db,
  billing,
  provider: notifyMail,
  // With Gmail (SMTP) the sending mailbox takes the replies; with Resend (owner, 9 Dec) a separate Gmail inbox does.
  mailbox: config.notifyEmail.mode === "smtp" ? config.notifyEmail.user : (config.approachMailbox?.user ?? null),
  from: creatorFrom,
  inbox: approachReplyInbox(config),
  encryptionKey: config.dataEncryptionKey,
  // Same key as outreach, so the one unsubscribe page covers both.
  unsubscribeKey: createHmac("sha256", config.dataEncryptionKey).update("mushin:outreach-unsubscribe").digest(),
  appUrl: config.appUrl,
  logger,
  testRecipient: config.approachTestRecipient,
  files: config.storage ? approachFiles : null,
  // Creator portal (Stage 2): claim links only with CREATOR_CLAIM_LINKS=on (founder decision); the leakage log always.
  claimLink: config.creatorPortal.claimLinks ? (creatorId, hash) => db.withSystem((tx) => creatorPortal.issueClaimLink(tx, creatorId, hash)) : null,
  onBrandMessage: (o) => logBrandLeak(db, o),
});
const searchIndex = createSearchIndex(config.search, logger);
const nativeSearch = createPostgresCatalogSearch(db);
const searchCheck = searchReadiness(config.catalogSearchBackend, config.search ? () => searchIndex.ping() : null);
if (searchCheck) readiness.push(searchCheck);
// Every hosted-LLM call is checked against the monthly LLM budget (recorded Gemini + Ollama spend, plus earlier Groq).
const llmSpentSince = (since: Date) => llmSpendSince(db, since);
const llm = pausableLlm(createLlm(config.llm, { sink: createDbProviderCallSink(db), logger, budget: { budgetUsd: config.llmMonthlyBudgetUsd, spentSince: llmSpentSince } }), () => providerPaused(db, "llm"));
const creators = createCreatorsService({
  searchProfile: config.searchProfile,
  db,
  index: searchIndex,
  ...(config.catalogSearchBackend === "postgres" ? { nativeSearch } : { fallbackSearch: nativeSearch }),
  llm,
  billing,
  encryptionKey: config.dataEncryptionKey,
  logger,
  sourcePolicy: config.sourcePolicy,
  workerAvailable,
});
const identity = createIdentityModule({
  db,
  autoTrial: config.trialActivation === "automatic" ? billing.startTrial : null,
  testingAllowance: billing.startTestingAllowance,
  appUrl: config.appUrl,
  verifyEmail: config.authAdmin ? createSupabaseEmailVerification(config.authAdmin) : null,
  deleteIdentity: config.authAdmin ? createSupabaseIdentityDeletion(config.authAdmin) : null,
  twoStepStatus: config.authAdmin ? createSupabaseTwoStepStatus(config.authAdmin) : null,
  // The account is already deleted in MUSHIN; an operator removes the Auth user by this id (no email is logged).
  onIdentityDeleteFailed: (userId) => {
    logger.error({ userId, alert: "identity_delete_failed" }, "Deleted account's Supabase Auth user was not removed");
    void db
      .withSystem((tx) => recordAlertEvent(tx, { key: "identity_delete_failed", severity: "warning", message: `A deleted account's sign-in identity was not removed from Supabase Auth. See the API log entry "identity_delete_failed".` }))
      .catch(() => undefined);
  },
  onWorkspaceErased: (id) => accessCache.invalidate(id),
  // A Creator Portal page this person re-listed hides again (0163). The database rule (creator.relist_stands) already
  // counts the deleted account out, so a failure here is caught by the next staff claim decision, which re-checks all.
  onAccountDeleted: (userId) =>
    creatorPortal.undoStaleRelists().catch((err: unknown) => logger.error({ err, userId, alert: "relist_undo_failed" }, "re-listed page not re-checked after account deletion")),
});
// Cloudflare Turnstile (owner, 7 Dec) on the public trial and remove-my-data forms and the staff sign-in and forgot
// password; without the key they work as before.
const humanCheck = createHumanCheck(process.env["TURNSTILE_SECRET_KEY"]?.trim() || null, fetch, {
  hostnames: (process.env["TURNSTILE_HOSTNAMES"] ?? "").split(","),
  onRefused: (why) => logger.warn({ ...why, alert: "turnstile_refused" }, "Security check refused a form"),
});
const staff = createStaffModule({ humanCheck, db, tokens: createStaffTokens(config.staffJwtSecret), encryptionKey: config.dataEncryptionKey, logger, mail: { provider: notifyMail, from: staffFrom, appUrl: config.appUrl } });
/**
 * The YouTube refresher for the daily cron and staff "Refresh now" (owner, 6 Dec): YouTube Data API only, never Apify;
 * only with YOUTUBE_API_CALLS=on and a key (the worker's settings, read when it runs).
 */
const youtubeRefresher = process.env["YOUTUBE_API_CALLS"] === "on" && process.env["YOUTUBE_API_KEY"]
  ? async () => {
      // DIRECT_URL is only for the worker's queue; this job does not use it, so the pooled URL stands in when it is unset.
      const wc = loadWorkerConfig({ ...process.env, DIRECT_URL: process.env["DIRECT_URL"] ?? process.env["DATABASE_URL"] });
      const enrichment = await db.withSystem((tx) => getEnrichmentSettings(tx));
      const noApify = { begin: () => Promise.reject(new Error("YouTube refreshes never use Apify")) };
      const scraper = createProfileScraper({ apify: null, youtubeApiKey: wc.scraping.youtubeApiKey, tiktokVideos: enrichment.tiktokRecentVideos, youtubeVideos: enrichment.recentPosts, spendGuard: noApify, sink: createDbProviderCallSink(db), logger });
      const pipeline = createEnrichmentPipeline({ db, scraper, storage: createObjectStorage(wc.storage, logger), llm, encryptionKey: wc.dataEncryptionKey, logger, attributePolicy: wc.enrichment.attributePolicy, youtube: { contentEvidence: wc.enrichment.youtubeContentEvidence, descriptionContacts: wc.enrichment.youtubeDescriptionContacts, derivedMetrics: wc.sourcePolicy.youtubeDerivedMetrics }, semanticNiche: wc.enrichment.semanticNiche });
      return pipeline.refreshKnown;
    }
  : null;
const removals = createRemovalService({ db, encryptionKey: config.dataEncryptionKey, audit: recordStaffAudit, mail: { provider: notifyMail, from: creatorFrom, appUrl: config.appUrl, onError: (err) => logger.warn({ err }, "removal confirmation email not sent") } });
// Staff creator changes reach search at once, and a staff removal is erased at once (no worker runs in production).
// Best effort: the change is already saved and its outbox event carries it if this fails (a search index outage must not
// turn a saved staff change into an error). Postgres search documents are written before Meilisearch.
const reindexCreators = async (ids: string[]) => {
  try {
    await createCreatorIndexer({ db, index: searchIndex, logger, sourcePolicy: config.sourcePolicy }).sync(ids);
  } catch (err) {
    logger.error({ err, creatorIds: ids }, "staff creator change saved; re-projecting it into search failed");
  }
};
// Creator portal (Stage 2, CP-4). Platform sign-in, bio page reads and claim links each stay off until switched on.
const creatorPortal = createCreatorPortalModule({
  db,
  limiter,
  storage: createObjectStorage(config.storage, logger),
  encryptionKey: config.dataEncryptionKey,
  appUrl: config.appUrl,
  bioFetch: config.creatorPortal.bioFetch,
  oauth: { youtube: youtubeOAuth(config.creatorPortal.youtubeOAuth), instagram: pendingReviewAdapter("instagram"), tiktok: pendingReviewAdapter("tiktok"), facebook: pendingReviewAdapter("facebook") },
  reindex: reindexCreators,
  requireStaff: staff.requireStaff,
});
const staffCreators = {
  encryptionKey: config.dataEncryptionKey,
  reindex: reindexCreators,
  remove: async (creatorId: string, staffMember: { staffId: string }, reason: string, m: { ip: string | null; requestId: string | null }) => {
    const requestId = await removals.staffRemove(creatorId, staffMember, reason, m);
    await createEraser({ db, storage: createObjectStorage(config.storage, logger), logger }).erase(requestId);
  },
};
const platform = createPlatformModule({ db, ttlHours: config.idempotencyTtlHours });
// Audit OPS-03: alerts reach the team's webhook (logged only when none is configured, i.e. development).
// Support ticket attachments (0076): private bucket, signed URLs; unavailable (routes answer 503) without storage keys.
const supportAttachments = createAttachments({ db, storage: createObjectStorage(config.storage, logger) });
const alertNotifier = createAlertNotifier({
  db,
  current: async () => (await createStaffActions({ db }).alerts()).alerts,
  send: config.alertWebhookUrl ? createWebhookSender({ url: config.alertWebhookUrl }) : createLogSender(logger),
  environment: `${config.nodeEnv} ${new URL(config.appUrl).host}`,
  logger,
});
// One verifier (one cached key set) for both guards.
const verifyCustomer = createCustomerTokenVerifier({ issuer: config.auth.issuer, audience: config.auth.audience, keys: remoteJwks(config.auth.jwksUri) });
const guards: Guards = {
  customer: createCustomerGuard({
    verify: verifyCustomer,
    resolveTenant: identity.resolveTenant,
    limiter,
  }),
  idempotent: platform.requireIdempotencyKey,
  // Creator portal and /v1/account: the same sign-in checks, no brand workspace (29 Dec).
  account: createAccountGuard({
    verify: verifyCustomer,
    resolveAccount: identity.resolveAccount,
    limiter,
  }),
};

const app = await buildApp({
  logger,
  pathPrefix: config.pathPrefix,
  allowedOrigins: config.allowedOrigins,
  trustedProxies: config.trustedProxies,
  guards,
  modules: [
    platform.module,
    identity.module,
    staff.module,
    createBillingModule({
      service: billing,
      payments,
      appUrl: config.appUrl,
      paymentsOpen: config.paymentsOpen,
      applyWebhooksInline: async () => !(await workerAvailable()),
      checkout: config.payments.mode === "paddle" && config.payments.clientToken ? { environment: config.payments.environment, clientToken: config.payments.clientToken } : null,
    }),
    createCreatorsModule({ service: creators, limiter, removals, requireStaff: staff.requireStaff, humanCheck }),
    createCreatorReviewsModule({ db, limiter, reindex: reindexCreators }),
    creatorPortal.module,
    // Escrow marketplace (Stage 3): every money step refuses until the founder confirms the policy and live money is on.
    createEscrowModule({ db, encryptionKey: config.dataEncryptionKey, requireStaff: staff.requireStaff }).module,
    createDiscoveryModule({ service: createDiscoveryService({ db, billing, sourcePolicy: config.sourcePolicy, workerAvailable }), limiter, uploads: createUploadService({ db, billing, workerAvailable }), opener: createAccountOpener({ db, billing, workerAvailable }) }),
    createListsModule({ service: createListsService({ db, sourcePolicy: config.sourcePolicy }) }),
    createImportsModule({ service: createImportsService({ db, encryptionKey: config.dataEncryptionKey }) }),
    createCampaignsModule({ db, service: createCampaignsService({ db, planLimits: billing.getAccess, sourcePolicy: config.sourcePolicy }) }),
    outreach.module,
    approach.module,
    createAnalyticsModule({ service: createAnalyticsService({ db }) }),
    createActivityModule({ service: createActivityService({ db }) }),
    createSupportModule({ service: createSupportService({ db }), attachments: supportAttachments }),
    createTrialsModule({ service: createTrialService({ db, startTrial: billing.startTrial, onTrialStarted: (id) => accessCache.invalidate(id) }), limiter, requireStaff: staff.requireStaff, humanCheck, onReceived: async (r) => {
      const provider = notifyMail;
      if (!provider || config.notifyEmail.mode === "off") return;
      const mail = trialReceivedEmail.render({}, config.appUrl);
      await provider.send({ sendId: `trial-received:${r.email}:${new Date().toISOString().slice(0, 13)}`, from: config.notifyEmail.from, to: r.email, subject: mail.subject, text: mail.text, html: mail.html, unsubscribeUrl: config.appUrl })
        .then((x) => { if (!x.ok) logger.warn({ reason: x.reason }, "trial received email not sent"); })
        .catch((err: unknown) => logger.warn({ err }, "trial received email not sent"));
    } }),
    createOpsModule({ db, requireStaff: staff.requireStaff, billing, sendNotifications: () => notificationMailer.drain(), setCustomerPassword: config.authAdmin ? createSupabasePasswordSet(config.authAdmin) : null }),
    createNotificationsModule({ db }),
    // Daily maintenance through Vercel Cron while production has no worker host (audit 2026-11-17).
    ...(config.cronSecret ? [createCronModule({
      secret: config.cronSecret,
      logger,
      runBillingJob: billing.runJob,
      processWebhooks: () => billing.processPendingWebhooks(100),
      // Owner, 6 Dec: the daily YouTube refresh runs on live too (no worker there). YouTube API only, never Apify; only with
      // YOUTUBE_API_CALLS=on and a key (the worker's settings, read when the job runs). Stops starting channels after 200 s
      // so the request ends in time; what is left is due again tomorrow (ten tries before day 30).
      ...(youtubeRefresher ? {
        refreshYoutube: async () => refreshDueYoutube({ db, refresh: await youtubeRefresher(), batch: 80, stopAt: Date.now() + 200_000, onError: (err, url) => logger.warn({ err, url, entryPoint: "cron" }, "YouTube refresh failed; retried tomorrow") }),
      } : {}),
      expireYoutube: async () => {
        const storage = createObjectStorage(config.storage, logger);
        const ids = await expireYoutubeApiData(db, storage ? { storage } : {});
        // Staff alert (owner's staff email designs, 6 Dec): channels at day 27+ that will clear within 3 days.
        await db.withSystem((tx) => tx.execute(sql`select platform.staff_notify_youtube_clearing()`)).catch((err: unknown) => logger.warn({ err, entryPoint: "cron" }, "YouTube clearing alert failed"));
        return ids;
      },
      reindex: (ids) => createCreatorIndexer({ db, index: searchIndex, logger, sourcePolicy: config.sourcePolicy }).sync(ids),
      checkAlerts: () => alertNotifier.tick(),
      purgeTrash: () => createEraser({ db, storage: createObjectStorage(config.storage, logger), logger }).purgeTrashed(),
      sendNotifications: async () => {
        const a = await notificationMailer.drain(100);
        const b = await staffMailer.drain(100).catch(() => ({ sent: 0, failed: 0 }));
        return { sent: a.sent + b.sent, failed: a.failed + b.failed };
      },
      purges: {
        expiredRecords: async () => Object.values(await db.withSystem((tx) => purgeExpiredRecords(tx))).reduce((a, b) => a + b, 0),
        removalRequestEmails: () => createEraser({ db, storage: createObjectStorage(config.storage, logger), logger }).clearOldEmails(),
        // Before supportAttachments, whose purge also removes every queued stored file (both buckets).
        approachFiles: () => approachFiles.purgeUnused(),
        supportAttachments: () => supportAttachments.purgeExpired(),
      },
      ...(config.gmailWatch ? { renewGmailWatch: () => renewGmailWatch(config.gmailWatch as NonNullable<typeof config.gmailWatch>) } : {}),
      workerAvailable,
    })] : []),
    // Instant Approach replies (owner, 8 Dec): Gmail → Pub/Sub → this webhook → the usual mailbox read.
    ...(config.gmailPush ? [createGmailPushModule({ config: { ...config.gmailPush, mailbox: config.notifyEmail.mode === "smtp" ? config.notifyEmail.user : null }, onPush: () => approach.service.syncInbox({ minGapMs: 5_000 }), logger })] : []),
    createInsightsModule({ db, requireStaff: staff.requireStaff }),
    // Advisory AI review (CP-3): off unless AI_REVIEW_ENABLED, HF_TOKEN, AI_REVIEW_MODEL and a daily cap are all set.
    createAiReviewModule({ db, provider: createAiReviewProvider(config.aiReview), requireStaff: staff.requireStaff }),
    createFeaturedModule({ db }),
    createStaffOpsModule({ db, billing, creators: staffCreators, youtubeRefresher, attachments: supportAttachments, requireStaff: staff.requireStaff, createStaffAccount: staff.createStaffAccount, alerts: { notifier: alertNotifier, channel: config.alertWebhookUrl ? "webhook" : "log" }, staffMailer, emailCreator: (id, subject, message) => approach.service.staffSend(id, subject, message), rates: approach.service, emailPreview: config.notifyEmail.mode === "off" ? { provider: null, from: "", appUrl: config.appUrl } : { provider: notifyMail, from: config.notifyEmail.from, appUrl: config.appUrl } }),
    createAudienceModule({ service: createAudienceService({ db, billing, sources: config.audienceSources }), limiter }),
  ],
  readiness,
  onRequestHooks: [ipRateLimitHook(limiter), staffMailHook],
  // Owner, 1 Dec: staff hear about a new trial form, ticket or customer message by email straight away (serverless:
  // only work done before the reply is sure to finish), capped at 5 s so the person never waits long.
  afterWrite: async (url) => {
    if (!STAFF_MAIL_NOW.test(url.split("?")[0] ?? "")) return;
    await Promise.race([staffMailer.drain(10), new Promise((r) => setTimeout(r, 5_000))]);
  },
});

const shutdown = async (signal: string) => {
  logger.info({ signal }, "shutting down");
  alertNotifier.stop();
  await app.close();
  await db.close();
  process.exit(0);
};
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

// On Vercel the platform owns the HTTP server and calls the default export for each request. Its launcher replaces
// http.Server.prototype.listen with a stub that never reports "listening", so awaiting app.listen() there would hang
// module loading and fail every request (INTERNAL_FUNCTION_INVOCATION_FAILED). Elsewhere the API listens as usual.
if (!process.env["VERCEL"]) {
  await app.listen({ port: config.port, host: "0.0.0.0" });
  alertNotifier.start();
}

/** Vercel request handler: hands the request to Fastify's own router (the app is ready: buildApp awaited it). */
export default function handler(req: IncomingMessage, res: ServerResponse): void {
  app.server.emit("request", req, res);
}
