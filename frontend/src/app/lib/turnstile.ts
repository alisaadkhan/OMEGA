/**
 * Cloudflare Turnstile (owner, 7 Dec): a fresh one-use token for each sign-up, sign-in, password email, free-trial and
 * remove-my-data request. The "Verify you are human" box always shows at the bottom of the screen (owner, 7 Dec); it
 * usually ticks itself and closes, and asks for a click only when Cloudflare is unsure. Without VITE_TURNSTILE_SITE_KEY (local, tests) there is no check and no token.
 */
type Turnstile = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const FAILED = "We could not confirm you are a person. Please try again.";
let loading: Promise<Turnstile> | null = null;

function load(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error(FAILED)));
    s.onerror = () => reject(new Error("The security check could not load. Check your connection and try again."));
    document.head.append(s);
  }).catch((err: unknown) => {
    loading = null; // let the next attempt try again
    throw err;
  });
  return loading;
}

/** `action` is a short label Cloudflare shows in its analytics (letters, digits, "-" and "_"). */
// Either name works: the owner's Vercel project uses VITE_PUBLIC_TURNSTILE_SITE_KEY.
const SITE_KEY = ((import.meta.env.VITE_TURNSTILE_SITE_KEY ?? import.meta.env.VITE_PUBLIC_TURNSTILE_SITE_KEY) as string | undefined)?.trim() || undefined;

export async function humanToken(action: string, siteKey = SITE_KEY): Promise<string | undefined> {
  if (!siteKey) return undefined;
  const ts = await load();
  return new Promise<string>((resolve, reject) => {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647";
    document.body.append(box);
    let id: string | null = null;
    const done = (fn: () => void) => {
      clearTimeout(timer);
      if (id) ts.remove(id);
      box.remove();
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error(FAILED))), 120_000);
    id = ts.render(box, {
      sitekey: siteKey,
      action,
      appearance: "always",
      callback: (token: string) => done(() => resolve(token)),
      "error-callback": () => done(() => reject(new Error(FAILED))),
      "expired-callback": () => done(() => reject(new Error(FAILED))),
    });
  });
}
