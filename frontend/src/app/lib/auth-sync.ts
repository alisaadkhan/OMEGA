/**
 * Sign-out in every open tab at once (owner, 8 Dec). A tab that signs out tells the others through a BroadcastChannel,
 * with a localStorage `storage` event as the fallback for browsers without one. Customer sessions are also synced by
 * Supabase's own client; this adds the staff console, whose access token lives only in each tab's memory.
 */
const CHANNEL = "mushin_auth_sync";
export type AuthSyncMessage = { type: "LOGOUT" | "STAFF_LOGOUT" };
const DELIBERATE_KEY = "mushin.signedOutAt";

export function announceSignOut(msg: AuthSyncMessage) {
  try {
    if (msg.type === "LOGOUT") localStorage.setItem(DELIBERATE_KEY, String(Date.now()));
  } catch {
    // storage blocked: other tabs may call it an expiry
  }
  try {
    const c = new BroadcastChannel(CHANNEL);
    c.postMessage(msg);
    c.close();
  } catch {
    try {
      localStorage.setItem(CHANNEL, JSON.stringify({ ...msg, at: Date.now() }));
      localStorage.removeItem(CHANNEL);
    } catch {
      // no way to reach other tabs: they find out at their next request
    }
  }
}

export function onSignOutAnnounced(fn: (msg: AuthSyncMessage) => void): () => void {
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (e: MessageEvent<AuthSyncMessage>) => fn(e.data);
  } catch {
    channel = null;
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key !== CHANNEL || !e.newValue) return;
    try {
      fn(JSON.parse(e.newValue) as AuthSyncMessage);
    } catch {
      // not ours
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    channel?.close();
    window.removeEventListener("storage", onStorage);
  };
}

/** True when a person signed out on purpose in some tab within the last 30 s (not a session expiry). */
export function signedOutOnPurpose(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(DELIBERATE_KEY) ?? 0) < 30_000;
  } catch {
    return false;
  }
}

/**
 * Runs `fn` when the tab is shown again (switching back to it), to re-check a session that may have ended meanwhile;
 * at most once per `minGapMs`, so flicking between tabs does not send a burst of session checks.
 */
export function onTabShown(fn: () => void, minGapMs = 30_000): () => void {
  let last = Date.now();
  const handler = () => {
    if (document.visibilityState !== "visible" || Date.now() - last < minGapMs) return;
    last = Date.now();
    fn();
  };
  // A page the browser brings back from its back/forward memory (Back after signing out) is checked at once.
  const restored = (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    last = Date.now();
    fn();
  };
  document.addEventListener("visibilitychange", handler);
  window.addEventListener("pageshow", restored);
  return () => {
    document.removeEventListener("visibilitychange", handler);
    window.removeEventListener("pageshow", restored);
  };
}
