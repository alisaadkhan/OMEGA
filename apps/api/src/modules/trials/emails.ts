import { renderEmailHtml } from "@mushin/integrations";

/**
 * "We got your request, we'll call you" (owner's customer email designs, 6 Dec). The public form does not verify the
 * address, so the email is fixed text only: nothing typed into the form (such as the name) is ever echoed into it.
 */
export function trialReceivedEmail(o: { appUrl: string }) {
  const site = o.appUrl;
  return {
    text: ["Hello,", "", "We got your free trial request. The MUSHIN team will call you soon to set up your account.", "", `MUSHIN: ${site}`, "", "If you did not ask for a trial, ignore this email."].join("\n"),
    html: renderEmailHtml({
      appUrl: o.appUrl,
      preheader: "The MUSHIN team will call you soon.",
      heading: "We got your request, we'll call you",
      paragraphs: ["Thank you for asking for a free trial. The MUSHIN team will call you soon to set up your account."],
      button: { label: "Explore MUSHIN", url: site, tone: "accent" },
      after: ["If you did not ask for a trial, ignore this email; nothing else will be sent."],
      footer: { lines: ["You get this email because this address was entered on the MUSHIN trial form."] },
    }),
  };
}
