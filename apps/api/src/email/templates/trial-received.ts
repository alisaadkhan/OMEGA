import { defineEmail } from "../define";

/**
 * "We got your request, we'll call you" (owner's customer email designs, 6 Dec). Fixed text only: nothing typed into the
 * form (such as the name) is ever echoed into it.
 */
export const trialReceivedEmail = defineEmail<Record<string, never>>({
  id: "trial_received",
  name: "Free trial request received",
  audience: "customer",
  when: "A signed-in customer sends the free-trial form (once per hour per address).",
  sample: {},
  subject: () => "We got your MUSHIN trial request",
  text: (_d, appUrl) => ["Hello,", "", "We got your free trial request. The MUSHIN team will call you soon to set up your account.", "", `MUSHIN: ${appUrl}`, "", "If you did not ask for a trial, ignore this email."].join("\n"),
  content: (_d, appUrl) => ({
    preheader: "The MUSHIN team will call you soon.",
    heading: "We got your request, we'll call you",
    paragraphs: ["Thank you for asking for a free trial. The MUSHIN team will call you soon to set up your account."],
    button: { label: "Explore MUSHIN", url: appUrl, tone: "accent" },
    after: ["If you did not ask for a trial, ignore this email; nothing else will be sent."],
    footer: { lines: ["You get this email because this address was entered on the MUSHIN trial form."] },
  }),
});
