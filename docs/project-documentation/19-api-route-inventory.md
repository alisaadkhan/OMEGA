# API route inventory

Generated 2026-12-26 from a static scan of `apps/api/src` (route registrations; test files excluded), commit `5d98d80`.
"Route options" is the second argument as written in the source: `guards.customer` (signed-in customer),
`guards.idempotent` (needs an Idempotency-Key), staff permission helpers, or a variable defined in the same file.
An empty cell means no route-level guard; such routes are public or authenticate in the handler (webhook signatures).
Read the source line before relying on a row. Request and response schemas are in `packages/contracts` (Verified).

## Staff console (`/admin/v1`) — 160 routes

| Method | Path | Route options | Source |
|---|---|---|---|
| GET | `/admin/v1/access-requests` | `{ preHandler: r("support.access.request") }` | `apps/api/src/modules/staffops/index.ts:442` |
| POST | `/admin/v1/access-requests` | `{ preHandler: r("support.access.request") }` | `apps/api/src/modules/staffops/index.ts:443` |
| POST | `/admin/v1/access-requests/:id/end` | `{ preHandler: r("support.access.request") }` | `apps/api/src/modules/staffops/index.ts:447` |
| GET | `/admin/v1/access-requests/:id/view` | `{ preHandler: r("support.access.view") }` | `apps/api/src/modules/staffops/index.ts:450` |
| POST | `/admin/v1/ai-review/creators/:id` | `{ preHandler: o.requireStaff("ai_review.request") }` | `apps/api/src/modules/ai-review/index.ts:36` |
| GET | `/admin/v1/ai-review/status` | `{ preHandler: o.requireStaff("ai_review.status.read") }` | `apps/api/src/modules/ai-review/index.ts:34` |
| GET | `/admin/v1/analytics/catalogue-stats` | `{ preHandler: r("analytics.read") }` | `apps/api/src/modules/insights/index.ts:92` |
| GET | `/admin/v1/analytics/creator-stats` | `{ preHandler: r("analytics.read") }` | `apps/api/src/modules/insights/index.ts:88` |
| GET | `/admin/v1/analytics/creator-views` | `{ preHandler: r("analytics.read") }` | `apps/api/src/modules/insights/index.ts:84` |
| GET | `/admin/v1/analytics/searches` | `{ preHandler: r("analytics.read") }` | `apps/api/src/modules/insights/index.ts:96` |
| GET | `/admin/v1/approvals` | `{ preHandler: r("approvals.read") }` | `apps/api/src/modules/staffops/index.ts:428` |
| POST | `/admin/v1/approvals` | `{ preHandler: r("approvals.request") }` | `apps/api/src/modules/staffops/index.ts:432` |
| POST | `/admin/v1/approvals/:id/decision` | `{ preHandler: r("approvals.decide") }` | `apps/api/src/modules/staffops/index.ts:435` |
| GET | `/admin/v1/audit` | `{ preHandler: o.requireStaff("staff.audit.read") }` | `apps/api/src/modules/ops/index.ts:194` |
| GET | `/admin/v1/audit/search` | `{ preHandler: r("staff.audit.read") }` | `apps/api/src/modules/staffops/index.ts:236` |
| POST | `/admin/v1/auth/login` |  | `apps/api/src/modules/staff/routes.ts:87` |
| POST | `/admin/v1/auth/logout` |  | `apps/api/src/modules/staff/routes.ts:120` |
| POST | `/admin/v1/auth/password` | `{ preHandler: requireStaff("staff.me.read") }` | `apps/api/src/modules/staff/routes.ts:167` |
| POST | `/admin/v1/auth/password/forgot` |  | `apps/api/src/modules/staff/index.ts:45` |
| POST | `/admin/v1/auth/password/reset` |  | `apps/api/src/modules/staff/index.ts:54` |
| POST | `/admin/v1/auth/password/reset/check` |  | `apps/api/src/modules/staff/index.ts:50` |
| POST | `/admin/v1/auth/refresh` |  | `apps/api/src/modules/staff/routes.ts:108` |
| GET | `/admin/v1/auth/sessions` | `{ preHandler: requireStaff("staff.me.read") }` | `apps/api/src/modules/staff/routes.ts:171` |
| POST | `/admin/v1/auth/sessions/sign-out-others` | `{ preHandler: requireStaff("staff.me.read") }` | `apps/api/src/modules/staff/routes.ts:174` |
| POST | `/admin/v1/auth/totp` |  | `apps/api/src/modules/staff/routes.ts:97` |
| GET | `/admin/v1/catalogue/all` | `{ preHandler: o.r("catalogue.review.read") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:16` |
| GET | `/admin/v1/catalogue/creators` | `{ preHandler: r("catalogue.review.read") }` | `apps/api/src/modules/staffops/index.ts:260` |
| PATCH | `/admin/v1/catalogue/creators/:id` | `{ preHandler: o.r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:19` |
| POST | `/admin/v1/catalogue/creators/:id/${path}` | `{ preHandler: o.r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:41` |
| POST | `/admin/v1/catalogue/creators/:id/contacts` | `{ preHandler: o.r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:25` |
| PATCH | `/admin/v1/catalogue/creators/:id/contacts/:contactId` | `{ preHandler: o.r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:30` |
| POST | `/admin/v1/catalogue/creators/:id/country` | `{ preHandler: r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/index.ts:394` |
| POST | `/admin/v1/catalogue/creators/:id/email` | `{ preHandler: r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/index.ts:263` |
| POST | `/admin/v1/catalogue/creators/:id/minor-override` | `{ preHandler: r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/index.ts:421` |
| POST | `/admin/v1/catalogue/creators/:id/organisation-override` | `{ preHandler: r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/index.ts:400` |
| PUT | `/admin/v1/catalogue/creators/:id/rate` | `{ preHandler: r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/index.ts:385` |
| GET | `/admin/v1/catalogue/creators/:id/rate-emails` | `{ preHandler: r("ops.inbox.content.read") }` | `apps/api/src/modules/staffops/index.ts:319` |
| GET | `/admin/v1/catalogue/creators/:id/rate-history` | `{ preHandler: r("catalogue.rates.read") }` | `apps/api/src/modules/staffops/index.ts:314` |
| GET | `/admin/v1/catalogue/creators/:id/rates` | `{ preHandler: r("catalogue.rates.read") }` | `apps/api/src/modules/staffops/index.ts:300` |
| PUT | `/admin/v1/catalogue/creators/:id/rates` | `{ preHandler: r("catalogue.rates.manage") }` | `apps/api/src/modules/staffops/index.ts:305` |
| POST | `/admin/v1/catalogue/creators/:id/remove` | `{ preHandler: o.r("creators.removal.review") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:58` |
| POST | `/admin/v1/catalogue/creators/:id/restore` | `{ preHandler: o.r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:53` |
| POST | `/admin/v1/catalogue/creators/:id/social-links` | `{ preHandler: o.r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:35` |
| POST | `/admin/v1/catalogue/creators/:id/trash` | `{ preHandler: o.r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/creator-editor-routes.ts:48` |
| GET | `/admin/v1/catalogue/flags` | `{ preHandler: r("catalogue.review.read") }` | `apps/api/src/modules/staffops/index.ts:412` |
| POST | `/admin/v1/catalogue/flags/:id/decision` | `{ preHandler: r("catalogue.review.decide") }` | `apps/api/src/modules/staffops/index.ts:415` |
| GET | `/admin/v1/catalogue/rate-questions` | `{ preHandler: r("catalogue.rates.read") }` | `apps/api/src/modules/staffops/index.ts:273` |
| POST | `/admin/v1/catalogue/rate-questions/preview-selected` | `{ preHandler: r("catalogue.rates.read") }` | `apps/api/src/modules/staffops/index.ts:280` |
| POST | `/admin/v1/catalogue/rate-questions/retry-failed` | `{ preHandler: r("catalogue.rates.manage") }` | `apps/api/src/modules/staffops/index.ts:292` |
| POST | `/admin/v1/catalogue/rate-questions/send-selected` | `{ preHandler: r("catalogue.rates.manage") }` | `apps/api/src/modules/staffops/index.ts:285` |
| GET | `/admin/v1/catalogue/rate-targets` | `{ preHandler: r("catalogue.rates.read") }` | `apps/api/src/modules/staffops/index.ts:296` |
| POST | `/admin/v1/catalogue/rates/preview` | `{ preHandler: r("catalogue.rates.read") }` | `apps/api/src/modules/staffops/index.ts:326` |
| POST | `/admin/v1/catalogue/rates/send` | `{ preHandler: r("catalogue.rates.manage") }` | `apps/api/src/modules/staffops/index.ts:333` |
| GET | `/admin/v1/catalogue/review` | `{ preHandler: r("catalogue.review.read") }` | `apps/api/src/modules/staffops/index.ts:257` |
| GET | `/admin/v1/conduct/leakage` | `{ preHandler: r("conduct.leakage.read") }` | `apps/api/src/modules/creator-portal/staff-routes.ts:211` |
| POST | `/admin/v1/conduct/leakage/:id/decision` | `{ preHandler: r("conduct.leakage.decide") }` | `apps/api/src/modules/creator-portal/staff-routes.ts:222` |
| GET | `/admin/v1/creator-claims` | `{ preHandler: r("creator_claims.read") }` | `apps/api/src/modules/creator-portal/staff-routes.ts:48` |
| POST | `/admin/v1/creator-claims/:id/decision` | `{ preHandler: r("creator_claims.decide") }` | `apps/api/src/modules/creator-portal/staff-routes.ts:102` |
| GET | `/admin/v1/creator-claims/attempts/:id/image` | `{ preHandler: r("creator_claims.proof.read") }` | `apps/api/src/modules/creator-portal/staff-routes.ts:92` |
| GET | `/admin/v1/creator-demographics` | `{ preHandler: r("creator_demographics.read") }` | `apps/api/src/modules/creator-portal/staff-routes.ts:180` |
| POST | `/admin/v1/creator-demographics/:id/decision` | `{ preHandler: r("creator_demographics.decide") }` | `apps/api/src/modules/creator-portal/staff-routes.ts:198` |
| GET | `/admin/v1/creator-demographics/:id/proof` | `{ preHandler: r("creator_demographics.read") }` | `apps/api/src/modules/creator-portal/staff-routes.ts:188` |
| GET | `/admin/v1/email-log` | `{ preHandler: o.r("ops.emails.read") }` | `apps/api/src/modules/staffops/email-preview.ts:46` |
| GET | `/admin/v1/emails` | `{ preHandler: o.r("ops.emails.read") }` | `apps/api/src/modules/staffops/email-preview.ts:39` |
| GET | `/admin/v1/emails/:id` | `{ preHandler: o.r("ops.emails.read") }` | `apps/api/src/modules/staffops/email-preview.ts:60` |
| POST | `/admin/v1/emails/:id/test` | `{ preHandler: o.r("ops.emails.test") }` | `apps/api/src/modules/staffops/email-preview.ts:65` |
| GET | `/admin/v1/escrow/deposits` | `{ preHandler: r("escrow.read") }` | `apps/api/src/modules/escrow/staff-routes.ts:61` |
| POST | `/admin/v1/escrow/deposits/:id/decision` | `{ preHandler: r("escrow.deposits.decide") }` | `apps/api/src/modules/escrow/staff-routes.ts:69` |
| GET | `/admin/v1/escrow/deposits/:id/receipt` | `{ preHandler: r("escrow.read") }` | `apps/api/src/modules/escrow/staff-routes.ts:65` |
| GET | `/admin/v1/escrow/disputes` | `{ preHandler: r("escrow.read") }` | `apps/api/src/modules/escrow/staff-routes.ts:122` |
| POST | `/admin/v1/escrow/disputes/:id/resolve` | `{ preHandler: r("escrow.disputes.decide") }` | `apps/api/src/modules/escrow/staff-routes.ts:126` |
| GET | `/admin/v1/escrow/ledger/reconcile` | `{ preHandler: r("escrow.read") }` | `apps/api/src/modules/escrow/staff-routes.ts:151` |
| POST | `/admin/v1/escrow/payout-methods/:id/verify` | `{ preHandler: r("escrow.payouts.decide") }` | `apps/api/src/modules/escrow/staff-routes.ts:84` |
| GET | `/admin/v1/escrow/payouts` | `{ preHandler: r("escrow.read") }` | `apps/api/src/modules/escrow/staff-routes.ts:80` |
| POST | `/admin/v1/escrow/payouts/:id/confirm` | `{ preHandler: r("escrow.payouts.decide"), bodyLimit: 3_700_000 }` | `apps/api/src/modules/escrow/staff-routes.ts:92` |
| GET | `/admin/v1/escrow/policy` | `{ preHandler: r("escrow.read") }` | `apps/api/src/modules/escrow/staff-routes.ts:41` |
| PUT | `/admin/v1/escrow/policy` | `{ preHandler: r("escrow.policy.manage") }` | `apps/api/src/modules/escrow/staff-routes.ts:42` |
| POST | `/admin/v1/escrow/policy/confirm` | `{ preHandler: r("escrow.policy.manage") }` | `apps/api/src/modules/escrow/staff-routes.ts:51` |
| GET | `/admin/v1/escrow/refunds` | `{ preHandler: r("escrow.read") }` | `apps/api/src/modules/escrow/staff-routes.ts:110` |
| POST | `/admin/v1/escrow/refunds/:id/confirm` | `{ preHandler: r("escrow.payouts.decide") }` | `apps/api/src/modules/escrow/staff-routes.ts:111` |
| GET | `/admin/v1/escrow/reviews` | `{ preHandler: r("escrow.read") }` | `apps/api/src/modules/escrow/staff-routes.ts:137` |
| POST | `/admin/v1/escrow/reviews/:id/decision` | `{ preHandler: r("escrow.reviews.decide") }` | `apps/api/src/modules/escrow/staff-routes.ts:141` |
| POST | `/admin/v1/escrow/timers/run` | `{ preHandler: r("escrow.timers.run") }` | `apps/api/src/modules/escrow/staff-routes.ts:152` |
| GET | `/admin/v1/feedback` | `{ preHandler: r("feedback.read") }` | `apps/api/src/modules/insights/index.ts:67` |
| PATCH | `/admin/v1/feedback/:id` | `{ preHandler: r("feedback.review") }` | `apps/api/src/modules/insights/index.ts:72` |
| GET | `/admin/v1/inbox` | `{ preHandler: r("ops.inbox.read") }` | `apps/api/src/modules/staffops/index.ts:341` |
| GET | `/admin/v1/inbox/:id` | `{ preHandler: r("ops.inbox.content.read") }` | `apps/api/src/modules/staffops/index.ts:350` |
| POST | `/admin/v1/inbox/:id/read` | `{ preHandler: r("ops.inbox.read") }` | `apps/api/src/modules/staffops/index.ts:358` |
| POST | `/admin/v1/inbox/:id/reply` | `{ preHandler: r("ops.inbox.reply") }` | `apps/api/src/modules/staffops/index.ts:363` |
| GET | `/admin/v1/me` | `{ preHandler: requireStaff("staff.me.read") }` | `apps/api/src/modules/staff/routes.ts:179` |
| DELETE | `/admin/v1/me/avatar` | `{ preHandler: o.r("staff.profile.manage") }` | `apps/api/src/modules/staffops/staff-avatar.ts:41` |
| GET | `/admin/v1/me/avatar` | `{ preHandler: o.r("staff.profile.manage") }` | `apps/api/src/modules/staffops/staff-avatar.ts:32` |
| PUT | `/admin/v1/me/avatar` | `{ preHandler: o.r("staff.profile.manage"), bodyLimit: 256 * 1024 }` | `apps/api/src/modules/staffops/staff-avatar.ts:36` |
| GET | `/admin/v1/notifications` | `{ preHandler: o.r("staff.notifications.read") }` | `apps/api/src/modules/staffops/staff-notifications.ts:78` |
| PUT | `/admin/v1/notifications/email` | `{ preHandler: o.r("staff.notifications.read") }` | `apps/api/src/modules/staffops/staff-notifications.ts:129` |
| GET | `/admin/v1/notifications/preferences` | `{ preHandler: o.r("staff.notifications.read") }` | `apps/api/src/modules/staffops/staff-notifications.ts:117` |
| PUT | `/admin/v1/notifications/preferences` | `{ preHandler: o.r("staff.notifications.read") }` | `apps/api/src/modules/staffops/staff-notifications.ts:122` |
| POST | `/admin/v1/notifications/read` | `{ preHandler: o.r("staff.notifications.read") }` | `apps/api/src/modules/staffops/staff-notifications.ts:106` |
| GET | `/admin/v1/ops/alerts` | `{ preHandler: r("ops.alerts.read") }` | `apps/api/src/modules/staffops/index.ts:152` |
| POST | `/admin/v1/ops/alerts/test` | `{ preHandler: r("ops.alerts.test") }` | `apps/api/src/modules/staffops/index.ts:154` |
| GET | `/admin/v1/ops/api-keys` | `{ preHandler: o.requireStaff("ops.providers.read") }` | `apps/api/src/modules/ops/integrations.ts:81` |
| GET | `/admin/v1/ops/api-keys/:key/calls` | `{ preHandler: o.requireStaff("ops.providers.read") }` | `apps/api/src/modules/ops/integrations.ts:138` |
| GET | `/admin/v1/ops/bank-transfers` | `{ preHandler: o.requireStaff("billing.bank.read") }` | `apps/api/src/modules/ops/bank-outreach.ts:29` |
| POST | `/admin/v1/ops/bank-transfers/:id/decision` | `{ preHandler: o.requireStaff("billing.bank.decide") }` | `apps/api/src/modules/ops/bank-outreach.ts:43` |
| GET | `/admin/v1/ops/bank-transfers/:id/image` | `{ preHandler: o.requireStaff("billing.bank.read") }` | `apps/api/src/modules/ops/bank-outreach.ts:34` |
| GET | `/admin/v1/ops/demo-accounts` | `{ preHandler: r("staff.manage") }` | `apps/api/src/modules/staffops/index.ts:373` |
| POST | `/admin/v1/ops/demo-accounts/remove` | `{ preHandler: r("staff.manage") }` | `apps/api/src/modules/staffops/index.ts:377` |
| GET | `/admin/v1/ops/eligibility` | `{ preHandler: requireStaff("ops.overview.read") }` | `apps/api/src/modules/creators/routes.ts:107` |
| GET | `/admin/v1/ops/feature-usage` | `{ preHandler: o.requireStaff("ops.overview.read") }` | `apps/api/src/modules/ops/index.ts:72` |
| GET | `/admin/v1/ops/health` | `{ preHandler: o.requireStaff("ops.overview.read") }` | `apps/api/src/modules/ops/health.ts:18` |
| GET | `/admin/v1/ops/integrations` | `{ preHandler: o.requireStaff("ops.providers.read") }` | `apps/api/src/modules/ops/integrations.ts:163` |
| GET | `/admin/v1/ops/jobs` | `{ preHandler: o.requireStaff("ops.jobs.read") }` | `apps/api/src/modules/ops/index.ts:84` |
| GET | `/admin/v1/ops/jobs/:id` | `{ preHandler: o.requireStaff("ops.jobs.read") }` | `apps/api/src/modules/ops/index.ts:96` |
| POST | `/admin/v1/ops/jobs/:id/cancel` | `{ preHandler: r("ops.jobs.cancel") }` | `apps/api/src/modules/staffops/index.ts:171` |
| POST | `/admin/v1/ops/jobs/:id/retry` | `{ preHandler: r("ops.jobs.retry") }` | `apps/api/src/modules/staffops/index.ts:175` |
| GET | `/admin/v1/ops/outreach` | `{ preHandler: o.requireStaff("ops.outreach.read") }` | `apps/api/src/modules/ops/bank-outreach.ts:53` |
| GET | `/admin/v1/ops/outreach/:id` | `{ preHandler: o.requireStaff("ops.outreach.content.read") }` | `apps/api/src/modules/ops/bank-outreach.ts:62` |
| GET | `/admin/v1/ops/overview` | `{ preHandler: o.requireStaff("ops.overview.read") }` | `apps/api/src/modules/ops/index.ts:66` |
| GET | `/admin/v1/ops/pricing` | `{ preHandler: o.requireStaff("ops.subscriptions.read") }` | `apps/api/src/modules/ops/pricing.ts:34` |
| PUT | `/admin/v1/ops/pricing/actions/:action` | `{ preHandler: o.requireStaff("billing.pricing.manage") }` | `apps/api/src/modules/ops/pricing.ts:48` |
| PUT | `/admin/v1/ops/pricing/plans/:id` | `{ preHandler: o.requireStaff("billing.pricing.manage") }` | `apps/api/src/modules/ops/pricing.ts:36` |
| GET | `/admin/v1/ops/provider-controls` | `{ preHandler: r("ops.providers.read") }` | `apps/api/src/modules/staffops/index.ts:164` |
| PUT | `/admin/v1/ops/provider-controls/:provider` | `{ preHandler: r("ops.providers.control") }` | `apps/api/src/modules/staffops/index.ts:165` |
| GET | `/admin/v1/ops/providers` | `{ preHandler: o.requireStaff("ops.providers.read") }` | `apps/api/src/modules/ops/index.ts:104` |
| GET | `/admin/v1/ops/subscriptions` | `{ preHandler: o.requireStaff("ops.subscriptions.read") }` | `apps/api/src/modules/ops/accounts.ts:117` |
| GET | `/admin/v1/ops/workspaces` | `{ preHandler: o.requireStaff("ops.workspaces.read") }` | `apps/api/src/modules/ops/index.ts:141` |
| POST | `/admin/v1/ops/workspaces/:id/${path}` | `{ preHandler: o.requireStaff("ops.account.suspend") }` | `apps/api/src/modules/ops/accounts.ts:82` |
| GET | `/admin/v1/ops/workspaces/:id/account` | `{ preHandler: o.requireStaff("ops.account.read") }` | `apps/api/src/modules/ops/accounts.ts:32` |
| GET | `/admin/v1/ops/workspaces/:id/activity` | `{ preHandler: o.requireStaff("ops.activity.read") }` | `apps/api/src/modules/ops/index.ts:155` |
| POST | `/admin/v1/ops/workspaces/:id/members/:userId/password-reset` | `{ preHandler: o.requireStaff("ops.account.suspend") }` | `apps/api/src/modules/ops/accounts.ts:93` |
| POST | `/admin/v1/ops/workspaces/:id/plan` | `{ preHandler: o.requireStaff("billing.plan.grant") }` | `apps/api/src/modules/ops/accounts.ts:109` |
| GET | `/admin/v1/removal-requests` | `{ preHandler: requireStaff("creators.removal.read") }` | `apps/api/src/modules/creators/routes.ts:121` |
| POST | `/admin/v1/removal-requests/:id/approve` | `staffOnly` | `apps/api/src/modules/creators/routes.ts:126` |
| POST | `/admin/v1/removal-requests/:id/reject` | `staffOnly` | `apps/api/src/modules/creators/routes.ts:134` |
| GET | `/admin/v1/security/two-factor` | `{ preHandler: requireStaff("staff.two_factor.manage") }` | `apps/api/src/modules/staff/routes.ts:135` |
| POST | `/admin/v1/security/two-factor/setup` | `{ preHandler: requireStaff("staff.two_factor.manage") }` | `apps/api/src/modules/staff/routes.ts:138` |
| GET | `/admin/v1/staff` | `{ preHandler: r("staff.list") }` | `apps/api/src/modules/staffops/index.ts:239` |
| POST | `/admin/v1/staff` | `{ preHandler: r("staff.manage") }` | `apps/api/src/modules/staffops/index.ts:240` |
| POST | `/admin/v1/staff/:id/password-reset` | `{ preHandler: requireStaff("staff.password.reset") }` | `apps/api/src/modules/staff/routes.ts:159` |
| GET | `/admin/v1/staff/assignable` | `{ preHandler: r("support.tickets.read") }` | `apps/api/src/modules/staffops/index.ts:231` |
| GET | `/admin/v1/support/performance` | `{ preHandler: r("support.performance.read") }` | `apps/api/src/modules/insights/index.ts:100` |
| GET | `/admin/v1/support/tickets` | `{ preHandler: o.requireStaff("support.tickets.read") }` | `apps/api/src/modules/ops/index.ts:165` |
| GET | `/admin/v1/support/tickets/:id` | `{ preHandler: o.requireStaff("support.tickets.read") }` | `apps/api/src/modules/ops/index.ts:171` |
| PATCH | `/admin/v1/support/tickets/:id` | `{ preHandler: o.requireStaff("support.tickets.reply") }` | `apps/api/src/modules/ops/index.ts:179` |
| PUT | `/admin/v1/support/tickets/:id/assignee` | `{ preHandler: r("support.tickets.assign_self") }` | `apps/api/src/modules/staffops/index.ts:222` |
| GET | `/admin/v1/support/tickets/:id/attachments` | `{ preHandler: r("support.tickets.read") }` | `apps/api/src/modules/staffops/index.ts:192` |
| POST | `/admin/v1/support/tickets/:id/attachments` | `{ preHandler: r("support.tickets.reply") }` | `apps/api/src/modules/staffops/index.ts:195` |
| POST | `/admin/v1/support/tickets/:id/attachments/:fileId/complete` | `{ preHandler: r("support.tickets.reply") }` | `apps/api/src/modules/staffops/index.ts:198` |
| GET | `/admin/v1/support/tickets/:id/attachments/:fileId/download` | `{ preHandler: r("support.tickets.read") }` | `apps/api/src/modules/staffops/index.ts:202` |
| POST | `/admin/v1/support/tickets/:id/notes` | `{ preHandler: r("support.tickets.note") }` | `apps/api/src/modules/staffops/index.ts:182` |
| PUT | `/admin/v1/support/tickets/:id/priority` | `{ preHandler: r("support.tickets.reply") }` | `apps/api/src/modules/staffops/index.ts:210` |
| GET | `/admin/v1/trial-candidates` | `{ preHandler: r("trials.decide") }` | `apps/api/src/modules/trials/index.ts:83` |
| GET | `/admin/v1/trial-feedback` | `{ preHandler: r("trials.feedback.read") }` | `apps/api/src/modules/trials/index.ts:96` |
| GET | `/admin/v1/trial-requests` | `{ preHandler: r("trials.read") }` | `apps/api/src/modules/trials/index.ts:76` |
| POST | `/admin/v1/trial-requests/:id/approve` | `{ preHandler: r("trials.decide") }` | `apps/api/src/modules/trials/index.ts:88` |
| POST | `/admin/v1/trial-requests/:id/contacted` | `{ preHandler: r("trials.contact") }` | `apps/api/src/modules/trials/index.ts:79` |
| POST | `/admin/v1/trial-requests/:id/reject` | `{ preHandler: r("trials.decide") }` | `apps/api/src/modules/trials/index.ts:92` |
| GET | `/admin/v1/youtube/channels` | `{ preHandler: o.r("ops.youtube.read") }` | `apps/api/src/modules/staffops/youtube.ts:88` |
| GET | `/admin/v1/youtube/channels/:id/history` | `{ preHandler: o.r("ops.youtube.read") }` | `apps/api/src/modules/staffops/youtube.ts:154` |
| POST | `/admin/v1/youtube/channels/:id/refresh` | `{ preHandler: o.r("ops.youtube.refresh") }` | `apps/api/src/modules/staffops/youtube.ts:173` |

## Health, webhooks and test-only — 7 routes

| Method | Path | Route options | Source |
|---|---|---|---|
| GET | `/health/live` |  | `apps/api/src/http/health.ts:28` |
| GET | `/health/ready` |  | `apps/api/src/http/health.ts:29` |
| GET | `/mock-paddle/checkout/:workspaceId/:id` |  | `apps/api/src/modules/billing/mock-routes.ts:52` |
| POST | `/mock-paddle/checkout/:workspaceId/:id/${outcome}` |  | `apps/api/src/modules/billing/mock-routes.ts:62` |
| POST | `/webhooks/gmail` | `{ bodyLimit: 16_384 }` | `apps/api/src/modules/gmail/index.ts:32` |
| POST | `/webhooks/paddle` |  | `apps/api/src/modules/billing/routes.ts:73` |
| POST | `/webhooks/resend` |  | `apps/api/src/modules/outreach/index.ts:51` |

## Customer API (`/v1`) — 142 routes

| Method | Path | Route options | Source |
|---|---|---|---|
| GET | `/v1/activity` | `{ preHandler: guards.customer }` | `apps/api/src/modules/activity/index.ts:103` |
| GET | `/v1/analytics/summary` | `{ preHandler: guards.customer }` | `apps/api/src/modules/analytics/index.ts:14` |
| POST | `/v1/approach-files` | `{ preHandler: guards.customer }` | `apps/api/src/modules/approach/index.ts:42` |
| POST | `/v1/approach-files/:id/complete` | `{ preHandler: guards.customer }` | `apps/api/src/modules/approach/index.ts:43` |
| GET | `/v1/approach-files/:id/download` | `read` | `apps/api/src/modules/approach/index.ts:44` |
| GET | `/v1/approaches` | `read` | `apps/api/src/modules/approach/index.ts:21` |
| POST | `/v1/approaches` | `write` | `apps/api/src/modules/approach/index.ts:24` |
| GET | `/v1/approaches/:id` | `read` | `apps/api/src/modules/approach/index.ts:23` |
| POST | `/v1/approaches/:id/messages` | `write` | `apps/api/src/modules/approach/index.ts:35` |
| POST | `/v1/approaches/check-replies` | `read` | `apps/api/src/modules/approach/index.ts:22` |
| GET | `/v1/billing/bank-transfers` | `read` | `apps/api/src/modules/billing/routes.ts:35` |
| POST | `/v1/billing/bank-transfers` | `{ preHandler: write.preHandler, bodyLimit: 3_700_000 }` | `apps/api/src/modules/billing/routes.ts:36` |
| POST | `/v1/billing/checkout` | `write` | `apps/api/src/modules/billing/routes.ts:52` |
| GET | `/v1/billing/invoices` | `read` | `apps/api/src/modules/billing/routes.ts:50` |
| GET | `/v1/billing/ledger` | `read` | `apps/api/src/modules/billing/routes.ts:46` |
| GET | `/v1/billing/plans` | `read` | `apps/api/src/modules/billing/routes.ts:39` |
| POST | `/v1/billing/subscription/cancel` | `write` | `apps/api/src/modules/billing/routes.ts:64` |
| POST | `/v1/billing/subscription/change` | `write` | `apps/api/src/modules/billing/routes.ts:59` |
| GET | `/v1/billing/summary` | `read` | `apps/api/src/modules/billing/routes.ts:33` |
| GET | `/v1/campaigns` | `auth` | `apps/api/src/modules/campaigns/routes.ts:28` |
| POST | `/v1/campaigns` | `auth` | `apps/api/src/modules/campaigns/routes.ts:32` |
| DELETE | `/v1/campaigns/:id` | `auth` | `apps/api/src/modules/campaigns/routes.ts:43` |
| GET | `/v1/campaigns/:id` | `auth` | `apps/api/src/modules/campaigns/routes.ts:35` |
| PATCH | `/v1/campaigns/:id` | `auth` | `apps/api/src/modules/campaigns/routes.ts:39` |
| POST | `/v1/campaigns/:id/creators` | `auth` | `apps/api/src/modules/campaigns/routes.ts:48` |
| DELETE | `/v1/campaigns/:id/creators/:creatorId` | `auth` | `apps/api/src/modules/campaigns/routes.ts:58` |
| PATCH | `/v1/campaigns/:id/creators/:creatorId` | `auth` | `apps/api/src/modules/campaigns/routes.ts:53` |
| GET | `/v1/campaigns/:id/creators/:creatorId/email-draft` | `read` | `apps/api/src/modules/outreach/index.ts:29` |
| POST | `/v1/campaigns/:id/creators/:creatorId/email-preview` | `read` | `apps/api/src/modules/outreach/index.ts:33` |
| POST | `/v1/campaigns/:id/creators/:creatorId/emails` | `write` | `apps/api/src/modules/outreach/index.ts:37` |
| GET | `/v1/campaigns/:id/creators/:creatorId/outreach` | `auth` | `apps/api/src/modules/campaigns/routes.ts:63` |
| POST | `/v1/campaigns/:id/creators/:creatorId/outreach` | `auth` | `apps/api/src/modules/campaigns/routes.ts:67` |
| GET | `/v1/campaigns/:id/emails` | `read` | `apps/api/src/modules/outreach/index.ts:25` |
| PATCH | `/v1/creator/account` | `write` | `apps/api/src/modules/creator-portal/index.ts:81` |
| POST | `/v1/creator/account` | `write` | `apps/api/src/modules/creator-portal/index.ts:76` |
| POST | `/v1/creator/account/deletion-request` | `write` | `apps/api/src/modules/creator-portal/index.ts:87` |
| POST | `/v1/creator/claim-links/preview` | `read` | `apps/api/src/modules/creator-portal/index.ts:92` |
| POST | `/v1/creator/claims` | `write` | `apps/api/src/modules/creator-portal/index.ts:96` |
| GET | `/v1/creator/claims/:id` | `read` | `apps/api/src/modules/creator-portal/index.ts:102` |
| POST | `/v1/creator/claims/:id/anchor-check` | `write` | `apps/api/src/modules/creator-portal/index.ts:103` |
| POST | `/v1/creator/claims/:id/bio-check` | `write` | `apps/api/src/modules/creator-portal/index.ts:108` |
| POST | `/v1/creator/claims/:id/codes` | `write` | `apps/api/src/modules/creator-portal/index.ts:104` |
| POST | `/v1/creator/claims/:id/oauth/start` | `write` | `apps/api/src/modules/creator-portal/index.ts:113` |
| POST | `/v1/creator/claims/:id/screenshot` | `{ preHandler: write.preHandler, bodyLimit: 3_000_000 }` | `apps/api/src/modules/creator-portal/index.ts:109` |
| GET | `/v1/creator/deals` | `read` | `apps/api/src/modules/escrow/routes.ts:101` |
| GET | `/v1/creator/deals/:id` | `read` | `apps/api/src/modules/escrow/routes.ts:109` |
| POST | `/v1/creator/deals/:id/${path}` | `write` | `apps/api/src/modules/escrow/routes.ts:111` |
| PUT | `/v1/creator/demographics/:id` | `write` | `apps/api/src/modules/creator-portal/index.ts:128` |
| POST | `/v1/creator/demographics/:id/proof` | `{ preHandler: write.preHandler, bodyLimit: 3_000_000 }` | `apps/api/src/modules/creator-portal/index.ts:138` |
| GET | `/v1/creator/messages` | `read` | `apps/api/src/modules/creator-portal/index.ts:155` |
| POST | `/v1/creator/messages/:id` | `write` | `apps/api/src/modules/creator-portal/index.ts:156` |
| POST | `/v1/creator/oauth/complete` | `write` | `apps/api/src/modules/creator-portal/index.ts:114` |
| GET | `/v1/creator/portal` | `read` | `apps/api/src/modules/creator-portal/index.ts:119` |
| PUT | `/v1/creator/portfolio` | `write` | `apps/api/src/modules/creator-portal/index.ts:150` |
| PUT | `/v1/creator/profile` | `write` | `apps/api/src/modules/creator-portal/index.ts:120` |
| PUT | `/v1/creator/rates` | `write` | `apps/api/src/modules/creator-portal/index.ts:124` |
| GET | `/v1/creator/studio` | `read` | `apps/api/src/modules/creator-portal/index.ts:75` |
| GET | `/v1/creators/:id` | `read` | `apps/api/src/modules/creators/routes.ts:77` |
| POST | `/v1/creators/:id/accounts/:platform/open` | `{ preHandler: [guards.customer, guards.idempotent] }` | `apps/api/src/modules/discovery/uploads.ts:200` |
| GET | `/v1/creators/:id/audience` | `read` | `apps/api/src/modules/audience/routes.ts:17` |
| POST | `/v1/creators/:id/audience/estimate` | `write` | `apps/api/src/modules/audience/routes.ts:23` |
| POST | `/v1/creators/:id/contact-feedback` | `{ preHandler: guards.customer }` | `apps/api/src/modules/discovery/uploads.ts:209` |
| GET | `/v1/creators/:id/marketplace` | `read` | `apps/api/src/modules/creator-portal/index.ts:162` |
| POST | `/v1/creators/:id/reassess` | `read` | `apps/api/src/modules/creators/routes.ts:89` |
| DELETE | `/v1/creators/:id/reveal` | `read` | `apps/api/src/modules/creators/routes.ts:97` |
| POST | `/v1/creators/:id/reveal` | `write` | `apps/api/src/modules/creators/routes.ts:82` |
| POST | `/v1/creators/:id/reviews` | `{ preHandler: [guards.customer, guards.idempotent] }` | `apps/api/src/modules/creators/reviews.ts:56` |
| GET | `/v1/creators/featured` | `{ preHandler: guards.customer }` | `apps/api/src/modules/featured/index.ts:75` |
| GET | `/v1/creators/lookup` | `read` | `apps/api/src/modules/creators/routes.ts:58` |
| GET | `/v1/creators/uploads` | `{ preHandler: guards.customer }` | `apps/api/src/modules/discovery/uploads.ts:208` |
| POST | `/v1/creators/uploads` | `{ preHandler: [guards.customer, guards.idempotent], bodyLimit: 96 * 1024 }` | `apps/api/src/modules/discovery/uploads.ts:193` |
| POST | `/v1/creators/uploads/preview` | `{ preHandler: guards.customer, bodyLimit: 96 * 1024 }` | `apps/api/src/modules/discovery/uploads.ts:190` |
| GET | `/v1/deals` | `read` | `apps/api/src/modules/escrow/routes.ts:43` |
| POST | `/v1/deals` | `write` | `apps/api/src/modules/escrow/routes.ts:50` |
| GET | `/v1/deals/:id` | `read` | `apps/api/src/modules/escrow/routes.ts:56` |
| POST | `/v1/deals/:id/${path}` | `write` | `apps/api/src/modules/escrow/routes.ts:59` |
| POST | `/v1/deals/:id/deposit` | `{ preHandler: write.preHandler, bodyLimit: 3_700_000 }` | `apps/api/src/modules/escrow/routes.ts:69` |
| GET | `/v1/deals/creators/:id/reviews` | `read` | `apps/api/src/modules/escrow/routes.ts:55` |
| GET | `/v1/deals/policy` | `read` | `apps/api/src/modules/escrow/routes.ts:42` |
| POST | `/v1/discovery/estimates` | `{ preHandler: [guards.customer, guards.idempotent] }` | `apps/api/src/modules/discovery/routes.ts:16` |
| GET | `/v1/discovery/jobs` | `read` | `apps/api/src/modules/discovery/routes.ts:50` |
| POST | `/v1/discovery/jobs` | `{ preHandler: [guards.customer, guards.idempotent] }` | `apps/api/src/modules/discovery/routes.ts:24` |
| GET | `/v1/discovery/jobs/:id` | `read` | `apps/api/src/modules/discovery/routes.ts:32` |
| POST | `/v1/discovery/jobs/:id/cancel` | `read` | `apps/api/src/modules/discovery/routes.ts:37` |
| GET | `/v1/discovery/jobs/:id/results` | `read` | `apps/api/src/modules/discovery/routes.ts:44` |
| POST | `/v1/feedback` | `{ preHandler: guards.customer, bodyLimit: 8_192 }` | `apps/api/src/modules/insights/index.ts:63` |
| GET | `/v1/imports` | `read` | `apps/api/src/modules/imports/index.ts:19` |
| POST | `/v1/imports` | `{ preHandler: [guards.customer, guards.idempotent], bodyLimit: Math.round(IMPORT_MAX_BYTE…` | `apps/api/src/modules/imports/index.ts:22` |
| GET | `/v1/imports/:id` | `read` | `apps/api/src/modules/imports/index.ts:20` |
| GET | `/v1/internal/cron/daily` |  | `apps/api/src/modules/cron/index.ts:61` |
| GET | `/v1/lists` | `auth` | `apps/api/src/modules/lists/routes.ts:26` |
| POST | `/v1/lists` | `auth` | `apps/api/src/modules/lists/routes.ts:30` |
| DELETE | `/v1/lists/:id` | `auth` | `apps/api/src/modules/lists/routes.ts:42` |
| GET | `/v1/lists/:id` | `auth` | `apps/api/src/modules/lists/routes.ts:34` |
| PATCH | `/v1/lists/:id` | `auth` | `apps/api/src/modules/lists/routes.ts:38` |
| POST | `/v1/lists/:id/members` | `auth` | `apps/api/src/modules/lists/routes.ts:47` |
| PATCH | `/v1/lists/:id/members/:creatorId` | `auth` | `apps/api/src/modules/lists/routes.ts:58` |
| POST | `/v1/lists/:id/members/remove` | `auth` | `apps/api/src/modules/lists/routes.ts:53` |
| GET | `/v1/me` | `{ preHandler: guards.customer }` | `apps/api/src/modules/identity/routes.ts:32` |
| PATCH | `/v1/me` | `{ preHandler: guards.customer }` | `apps/api/src/modules/identity/routes.ts:35` |
| DELETE | `/v1/me/avatar` | `{ preHandler: guards.customer }` | `apps/api/src/modules/identity/routes.ts:59` |
| PUT | `/v1/me/avatar` | `{ preHandler: guards.customer }` | `apps/api/src/modules/identity/routes.ts:48` |
| POST | `/v1/me/delete` | `auth` | `apps/api/src/modules/identity/privacy-routes.ts:21` |
| POST | `/v1/me/legal-acceptance` | `{ preHandler: guards.customer }` | `apps/api/src/modules/identity/routes.ts:25` |
| POST | `/v1/me/two-step/sync` | `{ preHandler: guards.customer, config: { twoStepExempt: true } }` | `apps/api/src/modules/identity/routes.ts:68` |
| GET | `/v1/message-templates` | `read` | `apps/api/src/modules/approach/index.ts:26` |
| POST | `/v1/message-templates` | `write` | `apps/api/src/modules/approach/index.ts:27` |
| DELETE | `/v1/message-templates/:id` | `write` | `apps/api/src/modules/approach/index.ts:31` |
| PUT | `/v1/message-templates/:id` | `write` | `apps/api/src/modules/approach/index.ts:28` |
| GET | `/v1/notifications` | `{ preHandler: guards.customer }` | `apps/api/src/modules/notifications/index.ts:59` |
| POST | `/v1/notifications/read` | `{ preHandler: guards.customer }` | `apps/api/src/modules/notifications/index.ts:81` |
| GET | `/v1/outreach/inbox` | `{ preHandler: guards.customer }` | `apps/api/src/modules/campaigns/inbox.ts:19` |
| GET | `/v1/outreach/usage` | `read` | `apps/api/src/modules/outreach/index.ts:24` |
| GET | `/v1/payouts` | `read` | `apps/api/src/modules/escrow/routes.ts:122` |
| POST | `/v1/payouts/methods` | `write` | `apps/api/src/modules/escrow/routes.ts:123` |
| POST | `/v1/payouts/methods/revoke` | `write` | `apps/api/src/modules/escrow/routes.ts:124` |
| GET | `/v1/public/checkout-config` |  | `apps/api/src/modules/billing/index.ts:36` |
| GET | `/v1/public/creators/showcase` |  | `apps/api/src/modules/featured/index.ts:78` |
| POST | `/v1/public/email-unsubscribe` |  | `apps/api/src/modules/outreach/index.ts:44` |
| GET | `/v1/public/plans` |  | `apps/api/src/modules/billing/routes.ts:42` |
| POST | `/v1/public/removal-requests` |  | `apps/api/src/modules/creators/routes.ts:113` |
| POST | `/v1/public/trial-requests` | `{ preHandler: guards.customer, bodyLimit: 8_192 }` | `apps/api/src/modules/trials/index.ts:49` |
| POST | `/v1/search` | `read` | `apps/api/src/modules/creators/routes.ts:46` |
| POST | `/v1/search/interpret` | `read` | `apps/api/src/modules/creators/routes.ts:50` |
| GET | `/v1/search/saved` | `read` | `apps/api/src/modules/creators/routes.ts:66` |
| POST | `/v1/search/saved` | `read` | `apps/api/src/modules/creators/routes.ts:67` |
| DELETE | `/v1/search/saved/:id` | `read` | `apps/api/src/modules/creators/routes.ts:71` |
| GET | `/v1/support/access-requests` | `{ preHandler: guards.customer }` | `apps/api/src/modules/staffops/index.ts:455` |
| POST | `/v1/support/access-requests/:id/decline` | `{ preHandler: guards.customer }` | `apps/api/src/modules/staffops/index.ts:460` |
| POST | `/v1/support/access-requests/:id/end` | `{ preHandler: guards.customer }` | `apps/api/src/modules/staffops/index.ts:463` |
| POST | `/v1/support/access-requests/:id/grant` | `{ preHandler: guards.customer }` | `apps/api/src/modules/staffops/index.ts:456` |
| GET | `/v1/support/tickets` | `auth` | `apps/api/src/modules/support/index.ts:140` |
| POST | `/v1/support/tickets` | `auth` | `apps/api/src/modules/support/index.ts:141` |
| GET | `/v1/support/tickets/:id` | `auth` | `apps/api/src/modules/support/index.ts:142` |
| PATCH | `/v1/support/tickets/:id` | `auth` | `apps/api/src/modules/support/index.ts:146` |
| GET | `/v1/support/tickets/:id/attachments` | `auth` | `apps/api/src/modules/support/index.ts:127` |
| POST | `/v1/support/tickets/:id/attachments` | `auth` | `apps/api/src/modules/support/index.ts:128` |
| POST | `/v1/support/tickets/:id/attachments/:fileId/complete` | `auth` | `apps/api/src/modules/support/index.ts:131` |
| GET | `/v1/support/tickets/:id/attachments/:fileId/download` | `auth` | `apps/api/src/modules/support/index.ts:135` |
| POST | `/v1/support/tickets/:id/messages` | `auth` | `apps/api/src/modules/support/index.ts:143` |
| POST | `/v1/trial-feedback` | `{ preHandler: guards.customer, bodyLimit: 16_384 }` | `apps/api/src/modules/trials/index.ts:71` |
| GET | `/v1/workspace/export` | `auth` | `apps/api/src/modules/identity/privacy-routes.ts:16` |
