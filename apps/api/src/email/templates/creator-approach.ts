import { defineEmail } from "../define";

/** First line of a brand's first message: why the creator is getting it. */
export const APPROACH_INTRO = "On MUSHIN, a brand has chosen you to work with them. Read the email below and reply to it only.";

export type CreatorApproachData = {
  brand: string;
  subject: string;
  body: string;
  /** The brand's first message (the intro is shown) or a follow-up in the same conversation. */
  first: boolean;
  unsubscribeUrl: string;
  /** The relay address the creator replies to (owner: neither side sees the other's email). */
  replyMailto: string | null;
};

/**
 * A brand's collaboration message to a creator (Approach). Relayed: the reply goes to MUSHIN's mailbox with a per-thread
 * token and is passed back to the brand; no email address is shown either way (owner, 7 Dec: no replyTo to the brand).
 */
export const creatorApproachEmail = defineEmail<CreatorApproachData>({
  id: "creator_approach",
  name: "Brand message to a creator (Approach)",
  audience: "creator",
  when: "A brand writes to a creator from Approach, or follows up in the same conversation.",
  sample: { brand: "Lahore Bakes", subject: "Paid post for our Eid range", body: "Hi! We love your food reels and would like to work with you on our Eid range. Are you open to a paid post?", first: true, unsubscribeUrl: "https://mushin.site/#/unsubscribe/sample", replyMailto: "mailto:reply+sample@mushin.site" },
  subject: (d) => (d.first ? d.subject : `Re: ${d.subject}`).slice(0, 200),
  text: (d) => {
    const footer = ["", "—", `Sent through MUSHIN on behalf of ${d.brand}. Reply to this email to answer them; MUSHIN passes your reply on.`, `To stop receiving emails sent through MUSHIN: ${d.unsubscribeUrl}`];
    return (d.first ? [APPROACH_INTRO, "", `— Message from ${d.brand} —`, "", d.body, ...footer] : [d.body, ...footer]).join("\n");
  },
  content: (d) => ({
    preheader: d.body.slice(0, 120),
    badges: [{ text: `Sent through MUSHIN for ${d.brand}`, tone: "info" }],
    heading: d.first ? d.subject : `${d.brand} wrote again`,
    ...(d.first ? { paragraphs: [APPROACH_INTRO] } : {}),
    quote: { label: `Message from ${d.brand}`, text: d.body },
    note: `Reply to this email to answer ${d.brand}. MUSHIN passes your reply on; neither side sees the other's email address.`,
    ...(d.replyMailto ? { button: { label: `Reply to ${d.brand}`, url: d.replyMailto, tone: "accent" as const } } : {}),
    footer: { lines: [`Sent through MUSHIN on behalf of ${d.brand}.`], unsubscribe: { label: "Stop receiving emails sent through MUSHIN", url: d.unsubscribeUrl } },
  }),
});
