import { renderEmailHtml } from "@mushin/integrations";

/** Staff account emails in the owner's design (6 Dec). Required security emails: no "turn off" link. */
export function staffResetEmail(o: { appUrl: string; name: string; link: string | null }) {
  const settings = `${o.appUrl}/_omega_#settings`;
  if (o.link) {
    return {
      text: [
        `Hello ${o.name},`,
        "",
        "Someone asked to reset the password of your MUSHIN staff account. To choose a new password, open this link within 30 minutes:",
        "",
        o.link,
        "",
        "You will also need the code from your authenticator app.",
        "If you did not ask for this, ignore this email; your password stays the same.",
      ].join("\n"),
      html: renderEmailHtml({
        appUrl: o.appUrl,
        preheader: "The link works once, for 30 minutes.",
        badges: [{ text: "Staff account" }],
        heading: "Reset your staff console password",
        paragraphs: [`Hello ${o.name}, someone asked to reset the password of your MUSHIN staff account. The link below works once, for 30 minutes.`],
        note: "You will also need the 6-digit code from your authenticator app.",
        button: { label: "Choose a new password", url: o.link },
        after: ["If you did not ask for this, ignore this email; your password stays the same. If it keeps happening, tell the CEO."],
        footer: { lines: ["MUSHIN staff console"] },
      }),
      unsubscribeUrl: settings,
    };
  }
  return {
    text: [
      `Hello ${o.name},`,
      "",
      "Someone asked to reset the password of your MUSHIN staff account. Two-factor sign-in is off for your account, so it cannot be reset by email.",
      "Ask an Admin or the CEO to reset it for you under Staff Team, then turn on two-factor sign-in in Settings.",
      "If you did not ask for this, ignore this email; your password stays the same.",
    ].join("\n"),
    html: renderEmailHtml({
      appUrl: o.appUrl,
      badges: [{ text: "Staff account" }],
      heading: "Your password cannot be reset by email",
      paragraphs: [
        `Hello ${o.name}, someone asked to reset the password of your MUSHIN staff account. Two-factor sign-in is off for your account, so it cannot be reset by email.`,
        "Ask an Admin or the CEO to reset it for you under Staff Team, then turn on two-factor sign-in in Settings.",
      ],
      after: ["If you did not ask for this, ignore this email; your password stays the same."],
      footer: { lines: ["MUSHIN staff console"] },
    }),
    unsubscribeUrl: settings,
  };
}

/** Sent to the person whose password an Admin or the CEO reset. Never contains the new password. */
export function staffPasswordChangedEmail(o: { appUrl: string; name: string; by: string }) {
  const signIn = `${o.appUrl}/_omega_`;
  return {
    text: [
      `Hello ${o.name},`,
      "",
      `${o.by} reset the password of your MUSHIN staff account, and every device was signed out.`,
      "Sign in with the temporary password they give you, then choose your own in Settings.",
      "If you did not expect this, tell the CEO straight away.",
      "",
      `Sign in: ${signIn}`,
    ].join("\n"),
    html: renderEmailHtml({
      appUrl: o.appUrl,
      badges: [{ text: "Staff account" }],
      heading: "Your staff password was changed by an admin",
      paragraphs: [`Hello ${o.name}, ${o.by} reset the password of your MUSHIN staff account, and every device was signed out.`],
      note: "Sign in with the temporary password they give you, then choose your own in Settings. This email never contains a password.",
      button: { label: "Sign in to the console", url: signIn },
      after: ["If you did not expect this, tell the CEO straight away."],
      footer: { lines: ["MUSHIN staff console"] },
    }),
    unsubscribeUrl: `${o.appUrl}/_omega_#settings`,
  };
}
