/** Supabase Auth sends these itself (owner, 7 Dec). Values are Supabase template variables when pasted. */
export type AuthEmailData = { link: string; token: string; email: string; newEmail: string; oldEmail: string };
export const AUTH_SAMPLE: AuthEmailData = { link: "https://mushin.site/#/confirmed?sample", token: "123456", email: "ayesha@lahorebakes.pk", newEmail: "ayesha@newbrand.pk", oldEmail: "ayesha@oldbrand.pk" };
export const REQUIRED = { lines: ["You get this email because of your MUSHIN account. It cannot be turned off."] };
