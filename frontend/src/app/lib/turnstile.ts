import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Cloudflare Turnstile (owner, 7 Dec): a fresh one-use token for each sign-up, sign-in, password email, free-trial and
 * remove-my-data request. A form that places a slot (useHumanCheckSlot) shows the "Verify you are human" box inside the
 * form, above its button, from the moment it opens (owner, 7 Dec); any other request shows it at the bottom of the
 * screen when sent. It usually ticks itself and asks for a click only when Cloudflare is unsure. Without
 * VITE_TURNSTILE_SITE_KEY (local, tests) there is no check and no token.
 */
type Turnstile = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  remove: (id: string) => void;
  reset: (id: string) => void;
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

/** A box rendered in a form: its latest token, the submits waiting for one, and how to ask Cloudflare again. */
type Slot = { token: string | null; waiting: { resolve: (t: string) => void; reject: (e: Error) => void }[]; renew: () => void };
const slots = new Map<string, Slot>();

/**
 * Where each form's check stands, for its button (owner, 8 Dec): "verifying" (wait), "ready" (a token is waiting),
 * "failed" (error, expired or still running after 10 s: the Retry button shows). "off" without a site key (local, tests).
 */
export type HumanCheckState = "off" | "verifying" | "ready" | "failed";
const states = new Map<string, HumanCheckState>();
const listeners = new Set<() => void>();
function setCheckState(action: string, state: HumanCheckState | null) {
  if (state === null) states.delete(action);
  else states.set(action, state);
  for (const l of listeners) l();
}
/** The state of the check for `action` (its form's useHumanCheckSlot box). */
export function useHumanCheckState(action: string, siteKey = SITE_KEY): HumanCheckState {
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  const state = useSyncExternalStore(subscribe, () => states.get(action) ?? "verifying");
  return siteKey ? state : "off";
}
/** A button label while the check is not ready, or null when the form can be sent. */
export function humanCheckLabel(state: HumanCheckState): string | null {
  return state === "verifying" ? "Verifying security check..." : state === "failed" ? "Complete security check to continue" : null;
}

/** How long "Verifying..." may run before the form offers a retry (a click-to-verify challenge pauses this). */
const STUCK_MS = 10_000;
const TIMED_OUT = "Security check timed out — click to retry";
/** 110xxx: the site key does not accept this site (e.g. a web address not added to the widget in Cloudflare). Retrying cannot help. */
const notSetUp = (code: string) => code.startsWith("110");
const errorText = (code: string) =>
  notSetUp(code) ? `The security check is not set up for this web address yet (Cloudflare error ${code}). Please try again later.` : `The security check did not pass${code ? ` (error ${code})` : ""}. Click to retry.`;

/**
 * Ref for an empty <div> in a form: the box for `action` shows there, and humanToken(action) uses it. Rendered once
 * per mount (removed on unmount, so React's double mount in development leaves one box). An error never retries by
 * itself in a loop (8 Dec: a web address not allowed for the site key answered every retry with an error, so the box
 * said "Verifying..." forever); instead the form shows what happened and a "Retry verification" button, as it does when
 * the check is still running after 10 seconds. Tokens are single-use: each one is taken by one submit and the box
 * fetches the next at once, so a failed sign-in never sends a used token again.
 */
export function useHumanCheckSlot(action: string, siteKey = SITE_KEY) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!siteKey || !el) return;
    let gone = false;
    let ts: Turnstile | null = null;
    let id: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const box = document.createElement("div");
    const notice = document.createElement("div");
    notice.setAttribute("role", "alert");
    notice.style.cssText = "display:none;margin-top:8px;align-items:center;justify-content:space-between;gap:12px;border-radius:12px;border:1px solid #fecdd3;background:#fff1f2;padding:10px 12px;font-size:12px;color:#9f1239";
    el.append(box, notice);

    const hide = () => {
      notice.style.display = "none";
      notice.replaceChildren();
    };
    const show = (text: string, retryable = true) => {
      setCheckState(action, "failed");
      clearTimeout(timer);
      const msg = document.createElement("span");
      msg.textContent = text;
      notice.replaceChildren(msg);
      if (retryable) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Retry verification";
        button.style.cssText = "flex-shrink:0;border-radius:8px;border:1px solid #fda4af;background:#fff;padding:6px 10px;font-weight:700;color:#9f1239;cursor:pointer";
        button.onclick = () => slot.renew();
        notice.append(button);
      }
      notice.style.display = "flex";
    };
    const watch = () => {
      setCheckState(action, "verifying");
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!gone && !slot.token) show(TIMED_OUT);
      }, STUCK_MS);
    };
    const fail = (err = new Error(FAILED)) => {
      slot.token = null;
      for (const w of slot.waiting.splice(0)) w.reject(err);
    };
    const start = () => {
      load().then((t) => {
        if (gone) return;
        ts = t;
        watch();
        id = t.render(box, {
          sitekey: siteKey,
          action,
          appearance: "always",
          theme: "light", // the white auth cards (never Cloudflare's dark box)
          size: "flexible", // fills the form's width, like the fields (owner's mock-up, 7 Dec)
          retry: "never", // errors are retried by the button, never in a loop
          "refresh-expired": "manual",
          callback: (token: string) => {
            clearTimeout(timer);
            hide();
            const next = slot.waiting.shift();
            if (next) {
              next.resolve(token);
              slot.renew(); // ready for the next attempt
            } else {
              slot.token = token;
              setCheckState(action, "ready");
            }
          },
          "error-callback": (code?: string) => {
            const c = String(code ?? "");
            fail(new Error(notSetUp(c) ? errorText(c) : FAILED));
            show(errorText(c), !notSetUp(c));
            return true; // handled: no console error, no automatic retry
          },
          "expired-callback": () => {
            slot.token = null;
            slot.renew();
          },
          "timeout-callback": () => {
            slot.token = null;
            show(TIMED_OUT);
          },
          // Cloudflare asks for a click: no "timed out" while the person is being asked; watch again after.
          "before-interactive-callback": () => clearTimeout(timer),
          "after-interactive-callback": watch,
        });
      }, (err: unknown) => {
        if (gone) return;
        fail();
        show(err instanceof Error ? err.message : FAILED);
      });
    };
    const slot: Slot = {
      token: null,
      waiting: [],
      renew: () => {
        if (gone) return;
        slot.token = null;
        hide();
        setCheckState(action, "verifying");
        if (ts && id) {
          ts.reset(id);
          watch();
        } else start(); // the script never loaded: try loading it again
      },
    };
    slots.set(action, slot);
    start();
    return () => {
      gone = true;
      clearTimeout(timer);
      fail();
      if (slots.get(action) === slot) {
        slots.delete(action);
        setCheckState(action, null);
      }
      if (ts && id) ts.remove(id);
      box.remove();
      notice.remove();
    };
  }, [el, action, siteKey]);
  return setEl;
}

function fromSlot(slot: Slot): Promise<string> {
  if (slot.token) {
    const token = slot.token;
    slot.renew(); // tokens are single-use: fetch the next one now
    return Promise.resolve(token);
  }
  return new Promise<string>((resolve, reject) => {
    const w = { resolve, reject };
    slot.waiting.push(w);
    setTimeout(() => {
      const i = slot.waiting.indexOf(w);
      if (i >= 0) {
        slot.waiting.splice(i, 1);
        reject(new Error(FAILED));
      }
    }, 120_000);
  });
}

export async function humanToken(action: string, siteKey = SITE_KEY): Promise<string | undefined> {
  if (!siteKey) return undefined;
  const slot = slots.get(action);
  if (slot) return fromSlot(slot);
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
      theme: "light",
      callback: (token: string) => done(() => resolve(token)),
      "error-callback": () => done(() => reject(new Error(FAILED))),
      "expired-callback": () => done(() => reject(new Error(FAILED))),
    });
  });
}
