import { accountNotificationEmail } from "./templates/account-notification";
import { approachReplyEmail } from "./templates/approach-reply";
import { creatorApproachEmail } from "./templates/creator-approach";
import { creatorTeamMessageEmail } from "./templates/creator-team-message";
import { creatorRateQuestionEmail } from "./templates/creator-rate-question";
import { creditsAddedEmail } from "./templates/credits-added";
import { creditsLowEmail } from "./templates/credits-low";
import { creditsVeryLowEmail } from "./templates/credits-very-low";
import { emailChangeEmail } from "./templates/email-change";
import { emailChangedEmail } from "./templates/email-changed";
import { liveSearchDoneEmail } from "./templates/live-search-done";
import { liveSearchFailedEmail } from "./templates/live-search-failed";
import { magicLinkEmail } from "./templates/magic-link";
import { passwordChangedEmail } from "./templates/password-changed";
import { passwordResetEmail } from "./templates/password-reset";
import { paymentFailedEmail } from "./templates/payment-failed";
import { paymentReceivedEmail } from "./templates/payment-received";
import { planAssignedEmail } from "./templates/plan-assigned";
import { reauthenticationEmail } from "./templates/reauthentication";
import { removalDoneEmail } from "./templates/removal-done";
import { staffAlertCreatorReviewEmail } from "./templates/staff-alert-creator-review";
import { staffAlertCreatorReplyEmail } from "./templates/staff-alert-creator-reply";
import { staffAlertDefaultEmail } from "./templates/staff-alert-default";
import { staffAlertNewUserEmail } from "./templates/staff-alert-new-user";
import { staffAlertPaymentFailedEmail } from "./templates/staff-alert-payment-failed";
import { staffAlertPaymentProofEmail } from "./templates/staff-alert-payment-proof";
import { staffAlertProfileReportEmail } from "./templates/staff-alert-profile-report";
import { staffAlertSubscriptionEmail } from "./templates/staff-alert-subscription";
import { staffAlertTicketEmail } from "./templates/staff-alert-ticket";
import { staffAlertTrialRequestEmail } from "./templates/staff-alert-trial-request";
import { staffAlertYoutubeClearingEmail } from "./templates/staff-alert-youtube-clearing";
import { staffPasswordChangedEmail } from "./templates/staff-password-changed";
import { staffPasswordResetEmail } from "./templates/staff-password-reset";
import { subscriptionActiveEmail } from "./templates/subscription-active";
import { subscriptionCanceledEmail } from "./templates/subscription-canceled";
import { ticketClosedEmail } from "./templates/ticket-closed";
import { ticketReplyEmail } from "./templates/ticket-reply";
import { ticketResolvedEmail } from "./templates/ticket-resolved";
import { topupConfirmedEmail } from "./templates/topup-confirmed";
import { trialEndingEmail } from "./templates/trial-ending";
import { trialExpiredEmail } from "./templates/trial-expired";
import { trialReceivedEmail } from "./templates/trial-received";
import { verifyEmailEmail } from "./templates/verify-email";
import { welcomeEmail } from "./templates/welcome";
import type { EmailTemplate } from "./define";
import type { NotificationEmailData } from "./templates/_notification";
import type { StaffAlertData } from "./templates/_staff-alert";

/** Every email MUSHIN sends or Supabase sends for it, one file each in templates/ (staff preview lists these). */
export const EMAIL_TEMPLATES: readonly EmailTemplate<never>[] = [
  accountNotificationEmail,
  approachReplyEmail,
  creatorApproachEmail,
  creatorTeamMessageEmail,
  creatorRateQuestionEmail,
  creditsAddedEmail,
  creditsLowEmail,
  creditsVeryLowEmail,
  emailChangeEmail,
  emailChangedEmail,
  liveSearchDoneEmail,
  liveSearchFailedEmail,
  magicLinkEmail,
  passwordChangedEmail,
  passwordResetEmail,
  paymentFailedEmail,
  paymentReceivedEmail,
  planAssignedEmail,
  reauthenticationEmail,
  removalDoneEmail,
  staffAlertCreatorReviewEmail,
  staffAlertCreatorReplyEmail,
  staffAlertDefaultEmail,
  staffAlertNewUserEmail,
  staffAlertPaymentFailedEmail,
  staffAlertPaymentProofEmail,
  staffAlertProfileReportEmail,
  staffAlertSubscriptionEmail,
  staffAlertTicketEmail,
  staffAlertTrialRequestEmail,
  staffAlertYoutubeClearingEmail,
  staffPasswordChangedEmail,
  staffPasswordResetEmail,
  subscriptionActiveEmail,
  subscriptionCanceledEmail,
  ticketClosedEmail,
  ticketReplyEmail,
  ticketResolvedEmail,
  topupConfirmedEmail,
  trialEndingEmail,
  trialExpiredEmail,
  trialReceivedEmail,
  verifyEmailEmail,
  welcomeEmail,
] as unknown as readonly EmailTemplate<never>[];

/** The template for a customer notification kind (unknown kinds use the generic account notice). */
const NOTIFICATIONS: Record<string, EmailTemplate<NotificationEmailData>> = Object.fromEntries(
  [welcomeEmail, subscriptionActiveEmail, planAssignedEmail, topupConfirmedEmail, creditsAddedEmail, paymentReceivedEmail, creditsLowEmail, creditsVeryLowEmail, paymentFailedEmail, subscriptionCanceledEmail, trialEndingEmail, trialExpiredEmail, ticketReplyEmail, ticketResolvedEmail, ticketClosedEmail, liveSearchDoneEmail, liveSearchFailedEmail, approachReplyEmail].map((t) => [t.id, t]),
);
export const notificationTemplate = (kind: string | null): EmailTemplate<NotificationEmailData> => NOTIFICATIONS[kind ?? ""] ?? accountNotificationEmail;

/** The template for a staff alert kind (unknown kinds use the generic staff alert). */
const STAFF_ALERTS: Record<string, EmailTemplate<StaffAlertData>> = Object.fromEntries(
  [staffAlertCreatorReviewEmail, staffAlertCreatorReplyEmail, staffAlertNewUserEmail, staffAlertPaymentFailedEmail, staffAlertPaymentProofEmail, staffAlertProfileReportEmail, staffAlertSubscriptionEmail, staffAlertTicketEmail, staffAlertTrialRequestEmail, staffAlertYoutubeClearingEmail].map((t) => [t.id.replace(/^staff_/, ""), t]),
);
export const staffAlertTemplate = (kind: string | null): EmailTemplate<StaffAlertData> => STAFF_ALERTS[kind ?? ""] ?? staffAlertDefaultEmail;

export const emailTemplate = (id: string): EmailTemplate<never> | undefined => EMAIL_TEMPLATES.find((t) => t.id === id);
