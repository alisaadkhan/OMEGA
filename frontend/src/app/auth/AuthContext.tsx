import { forgetSearch } from "../api/search-memory";
import { friendlyPasswordError } from "./password-rules";
import { normalizeEmail, signupOutcome, type SignupOutcome } from "../api/signup-outcome";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/auth-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { meResponseSchema, type MeResponse } from "@mushin/contracts";
import { apiRequest } from "../api/client";
import { loadWithRetry } from "./load-me";
import { exchangeCodeFromCurrentUrl, linkResultFromUrl, rememberEmailLink, supabase } from "../lib/supabase";
import { humanToken } from "../lib/turnstile";
import { clearSessionNotice, markSessionExpired } from "../api/session";
import { announceSignOut, onSignOutAnnounced, onTabShown, signedOutOnPurpose } from "../lib/auth-sync";
import { navigate, routePath } from "../lib/route";
import { intendsCreator, INTENDED_ROLE_KEY, wantsCreatorHere } from "../components/creator/views";

// Set while the person signs out on purpose, so that sign-out is not reported as an expired session.
let signingOut = false;

export type AuthUser = { id: string; name: string; email: string; avatar: string; initials: string; role: "owner" | "admin" | "member"; intendsCreator: boolean };
export type AuthStatus = "loading" | "signedIn" | "signedOut";

type AuthContextValue = {
  status: AuthStatus;
  user: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  signup: (name: string, email: string, password: string, asCreator?: boolean) => Promise<SignupOutcome>;
  logout: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  /** Sends a new sign-up confirmation email (expired or used link, gap UX-08). */
  resendConfirmation: (email: string) => Promise<void>;
  /** Sets a new password for the signed-in person (after a recovery link, audit UX-02). */
  updatePassword: (password: string) => Promise<void>;
  /** Why an email link failed (expired, already used), when the Auth server said so. */
  linkError: string | null;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("")
      .replace(/[^A-Z]/g, "") || "MU"
  );
}

function initialsAvatar(initials: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' rx='32' fill='#4f46e5'/><text x='50%' y='54%' dominant-baseline='middle' text-anchor='middle' font-family='Inter,Arial,sans-serif' font-size='24' fill='white'>${initials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function toAuthUser(session: Session, me: MeResponse | undefined): AuthUser {
  const email = me?.user.email ?? session.user.email ?? "";
  const metaName = session.user.user_metadata?.["full_name"];
  const name = me?.user.displayName ?? (typeof metaName === "string" && metaName ? metaName : email.split("@")[0] ?? "You");
  const initials = initialsOf(name);
  return { id: me?.user.id ?? session.user.id, name, email, initials, avatar: me?.user.avatarUrl ?? initialsAvatar(initials), role: me?.workspace.role ?? "member", intendsCreator: intendsCreator(session.user) };
}

function messageOf(error: { message: string; code?: string }): string {
  const pw = friendlyPasswordError(error);
  if (pw) return pw;
  if (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message)) return "Please verify your email first. Open the confirmation link we sent you, then sign in.";
  if (error.code === "invalid_credentials") return "That email and password don't match. Try again or reset your password.";
  return error.message || "Something went wrong. Please try again.";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [linkError, setLinkError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    // Complete email confirmation/recovery and OAuth PKCE links before reading the restored session.
    void exchangeCodeFromCurrentUrl().then(async (exchange) => {
      if (exchange.error && routePath() !== "auth/callback") setLinkError("This link has expired or was already used. Request a new link to continue.");
      const { data } = await supabase.auth.getSession();
      const { error } = linkResultFromUrl();
      if (error) setLinkError(error); // kept: a second run (StrictMode) finds the address already cleaned
      setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // A recovery link always ends on the set-new-password screen, wherever the redirect landed.
      if (event === "PASSWORD_RECOVERY") navigate("reset-password");
      // A session that ends without the person signing out (refresh token expired or revoked) is an expiry (AUTH-08).
      // A sign-out in another tab is not an expiry either (owner, 8 Dec: all tabs sign out together).
      if (event === "SIGNED_OUT" && !signingOut && !signedOutOnPurpose()) markSessionExpired();
      setSession(next);
      if (!next) queryClient.removeQueries({ queryKey: ["me"] });
    });
    // Every open tab signs out together (owner, 8 Dec): another tab's Log out clears this one at once, and a tab shown
    // again re-checks its session with the server, so one ended meanwhile (revoked, signed out elsewhere) leaves too.
    const dropSession = () => {
      queryClient.clear();
      forgetSearch();
      setSession(null);
    };
    const stopSync = onSignOutAnnounced((msg) => {
      if (msg.type !== "LOGOUT") return;
      signingOut = true;
      void supabase.auth.signOut({ scope: "local" }).finally(() => { signingOut = false; });
      dropSession();
    });
    const stopShown = onTabShown(() => {
      void supabase.auth.getSession().then(({ data: s }) => {
        if (!s.session) return;
        return supabase.auth.getUser().then(({ error }) => {
          // Only a definite "no such session" (401/403) signs out; being offline does not.
          if (error && (error.status === 401 || error.status === 403)) void supabase.auth.signOut({ scope: "local" }).finally(dropSession);
        });
      });
    });
    return () => {
      data.subscription.unsubscribe();
      stopSync();
      stopShown();
    };
  }, [queryClient]);

  // One role per account (owner, 30 Dec): /v1/me opens a brand workspace for a person with no role yet, so it is not
  // asked on the creator side, while a creator claim link is pending, after "I'm a creator" was chosen here, or when the
  // account was signed up as a creator (any device), where a new creator would otherwise become a brand first. This only skips a call; the brand dashboard still loads /v1/me itself and the server checks every route.
  const creatorSide = /^creator(\/|$)/.test(routePath()) || wantsCreatorHere() || intendsCreator(session?.user);
  const meWanted = Boolean(session?.user.email_confirmed_at) && !creatorSide;
  const me = useQuery({
    queryKey: ["me", session?.user.id],
    // Own retry and time limit (TEST-008): the library's retry waits while the tab is hidden, which could leave the
    // page on "Checking your sign-in…" indefinitely.
    queryFn: () => loadWithRetry(() => apiRequest("/v1/me", meResponseSchema)),
    enabled: meWanted,
    staleTime: 60_000,
    retry: false,
  });

  // Only a confirmed email gets in: a session for an unverified address is treated as signed out (owner 2026-11-02).
  const verified = Boolean(session?.user.email_confirmed_at);
  useEffect(() => {
    if (session && !session.user.email_confirmed_at) {
      signingOut = true; // not an expiry: the account simply is not verified yet
      void supabase.auth.signOut().finally(() => { signingOut = false; });
    }
  }, [session]);
  const status: AuthStatus =
    session === undefined ? "loading" : session === null || !verified ? "signedOut" : meWanted && me.isPending ? "loading" : "signedIn";
  const user = session && verified ? toAuthUser(session, me.data) : null;

  const value: AuthContextValue = {
    status,
    user,
    async login(email, password) {
      const captchaToken = await humanToken("sign_in");
      const { error } = await supabase.auth.signInWithPassword({ email: normalizeEmail(email), password, options: { captchaToken } });
      if (error) throw new Error(messageOf(error));
    },
    async loginWithGoogle() {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw new Error(messageOf(error));
    },
    async signup(name, email, password, asCreator = false) {
      rememberEmailLink("signup");
      const address = normalizeEmail(email);
      const captchaToken = await humanToken("sign_up");
      const { data, error } = await supabase.auth.signUp({
        email: address,
        password,
        // The creator choice is saved with the account itself (owner, 31 Dec), so any device knows it before /v1/me runs.
        options: { data: { full_name: name.trim(), ...(asCreator ? { [INTENDED_ROLE_KEY]: "creator" } : {}) }, emailRedirectTo: `${window.location.origin}/confirmed`, captchaToken },
      });
      // Supabase decides; an already-registered address gets an explicit message (signup-outcome.ts).
      return signupOutcome(address, data, error);
    },
    async logout() {
      signingOut = true;
      clearSessionNotice();
      try {
        await supabase.auth.signOut();
      } finally {
        signingOut = false;
      }
      queryClient.clear();
      forgetSearch();
      announceSignOut({ type: "LOGOUT" });
    },
    async resendConfirmation(email) {
      rememberEmailLink("signup");
      const captchaToken = await humanToken("resend");
      const { error } = await supabase.auth.resend({ type: "signup", email: normalizeEmail(email), options: { emailRedirectTo: `${window.location.origin}/confirmed`, captchaToken } });
      if (error) throw new Error(messageOf(error));
    },
    async requestPasswordReset(email) {
      rememberEmailLink("recovery");
      const captchaToken = await humanToken("password_reset");
      const { error } = await supabase.auth.resetPasswordForEmail(normalizeEmail(email), { redirectTo: `${window.location.origin}/reset-password`, captchaToken });
      if (error) throw new Error(messageOf(error));
    },
    async updatePassword(password) {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(messageOf(error));
    },
    linkError,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
