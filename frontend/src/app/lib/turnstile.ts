import { useEffect, useState } from "react";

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

/** A box rendered in a form: its latest token, and the submits waiting for one. */
type Slot = { ts: Turnstile | null; id: string | null; token: string | null; waiting: { resolve: (t: string) => void; reject: (e: Error) => void }[] };
const slots = new Map<string, Slot>();

/** Ref for a <div> in a form: the box for `action` shows there, and humanToken(action) uses it. */
export function useHumanCheckSlot(action: string, siteKey = SITE_KEY) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!siteKey || !el) return;
    const slot: Slot = { ts: null, id: null, token: null, waiting: [] };
    const fail = () => {
      slot.token = null;
      for (const w of slot.waiting.splice(0)) w.reject(new Error(FAILED));
    };
    slots.set(action, slot);
    let gone = false;
    void load().then((ts) => {
      if (gone) return;
      slot.ts = ts;
      slot.id = ts.render(el, {
        sitekey: siteKey,
        action,
        appearance: "always",
        size: "flexible", // fills the form's width, like the fields (owner's mock-up, 7 Dec)
        callback: (token: string) => {
          const next = slot.waiting.shift();
          if (next) {
            next.resolve(token);
            if (slot.id) ts.reset(slot.id); // ready for the next attempt
          } else slot.token = token;
        },
        "error-callback": () => {
          fail();
          if (slot.id) ts.reset(slot.id); // try again for the next attempt
        },
        "expired-callback": () => {
          slot.token = null;
          if (slot.id) ts.reset(slot.id);
        },
      });
    }, fail);
    return () => {
      gone = true;
      fail();
      if (slots.get(action) === slot) slots.delete(action);
      if (slot.ts && slot.id) slot.ts.remove(slot.id);
    };
  }, [el, action, siteKey]);
  return setEl;
}

function fromSlot(slot: Slot): Promise<string> {
  if (slot.token) {
    const token = slot.token;
    slot.token = null;
    if (slot.ts && slot.id) slot.ts.reset(slot.id); // tokens are single-use: fetch the next one now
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
      callback: (token: string) => done(() => resolve(token)),
      "error-callback": () => done(() => reject(new Error(FAILED))),
      "expired-callback": () => done(() => reject(new Error(FAILED))),
    });
  });
}
