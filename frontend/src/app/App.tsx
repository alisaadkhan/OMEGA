import { lazy, Suspense, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { LandingHero, LandingNav } from "./components/landing/LandingTop";
import { LandingFeatures } from "./components/landing/LandingFeatures";
import { LandingPricing } from "./components/landing/LandingBottom";
import { Login } from "./components/auth/Login";
import { Signup } from "./components/auth/Signup";
import { ForgotPassword } from "./components/auth/ForgotPassword";
import { ResetPassword } from "./components/auth/ResetPassword";
import { EmailConfirmed } from "./components/auth/EmailConfirmed";
import { ConfirmLink } from "./components/auth/ConfirmLink";
import { OAuthCallback } from "./components/auth/OAuthCallback";
import { AppErrorBoundary, NotFound, ServiceStatusBanner } from "./components/public/StatusScreens";
import { FreeTrial } from "./components/public/FreeTrial";
import { RemoveMyData } from "./components/public/RemoveMyData";
import { LegalPage, type LegalDoc } from "./components/public/LegalPage";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { AdminAuthProvider } from "./admin/AdminAuthContext";
import { isStaffPath } from "./components/staff/path";
import { ToastProvider, ConfirmProvider } from "./lib/toast";
import { navigate, onRouteChange, routePath } from "./lib/route";
import { Unsubscribe } from "./components/public/Unsubscribe";

import { TwoStepGate } from "./components/auth/TwoStepGate";
import { BrandHome } from "./components/dashboard/BrandHome";
import { accountResponseSchema } from "@mushin/contracts";
import { apiRequest } from "./api/client";
import { landingSide } from "./api/account";
import { creatorRoute, intendsCreator, pendingClaimToken, readRole, saveRole, takeClaimTokenFromAddress } from "./components/creator/views";
import { supabase } from "./lib/supabase";

// Loaded on demand (audit UX-04): visitors to the landing page do not download the dashboard or the staff console.
const Dashboard = lazy(() => import("./components/dashboard/Dashboard").then((m) => ({ default: m.Dashboard })));
const CreatorPortal = lazy(() => import("./components/creator/CreatorPortal").then((m) => ({ default: m.CreatorPortal })));
const StaffPortal = lazy(() => import("./components/staff/StaffPortal").then((m) => ({ default: m.StaffPortal })));
const Loading = () => <div className="flex min-h-screen items-center justify-center text-sm text-slate-500" role="status">Loading…</div>;

/**
 * A page that waits on the sign-in state reads it itself (TEST-008, 26 Dec). AnimatePresence (mode "wait") mounts the
 * next page after the previous one fades out; when the sign-in settled during that fade, the page mounted with the props
 * it was given before and was never shown the change, so it stayed on its loading state.
 */
function CreatorHome({ onBrand, onExit }: { onBrand: () => void; onExit: () => void }) {
  const { status } = useAuth();
  return status === "loading" ? <Loading /> : <TwoStepGate><CreatorPortal onBrand={onBrand} onExit={onExit} /></TwoStepGate>;
}

type Route = "landing" | "dashboard" | "creator" | "login" | "signup" | "forgot" | "reset-password" | "confirmed" | "confirm-link" | "oauth-callback" | "unsubscribe" | "not-found" | "remove-my-data" | "free-trial" | LegalDoc;
const LEGAL_DOCS: readonly LegalDoc[] = ["terms", "privacy", "refunds", "creator-data"];

/**
 * Simple router on clean addresses (owner, 8 Dec): www.mushiniq.com/login opens the customer sign-in page independently
 * of the user dashboard (lib/route.ts; old /#/login links are rewritten when the page loads).
 */
function useRoute(initial: Route): [Route, (r: Route) => void] {
  const parse = (): Route => {
    if (typeof window === "undefined") return initial;
    const h = routePath();
    // Staff sign in only at /_omega_ (owner, 22 Nov); /admin and /staff are unknown routes.
    if (h === "login") return "login";
    if (h === "signup") return "signup";
    if (h === "forgot") return "forgot";
    if (h === "reset-password") return "reset-password";
    if (h === "confirmed") return "confirmed";
    // An email link (Supabase templates): checked when the person presses Continue (components/auth/ConfirmLink).
    if (h === "auth/confirm") return "confirm-link";
    if (h === "auth/callback") return "oauth-callback";
    // The unsubscribe link at the bottom of emails sent to creators (Approach, Outreach).
    if (h === "unsubscribe" || h.startsWith("unsubscribe/")) return "unsubscribe";
    // "dashboard/<page>" opens that dashboard page (links in notifications and emails).
    if (h === "dashboard" || h.startsWith("dashboard/")) return "dashboard";
    // The creator portal (Stage 2): /creator and its pages, the claim link and the platform sign-in return.
    if (creatorRoute(h)) return "creator";
    if (h === "remove-my-data") return "remove-my-data";
    if (h === "free-trial") return "free-trial";
    if ((LEGAL_DOCS as readonly string[]).includes(h)) return h as LegalDoc;
    if (h === "") return initial;
    return "not-found";
  };
  const [route, setRoute] = useState<Route>(initial);
  useEffect(() => {
    setRoute(parse());
    return onRouteChange(() => setRoute(parse()));
  }, []);
  const push = (r: Route) => {
    if (typeof window !== "undefined") {
      // The dashboard keeps the page it shows in the address (dashboard/billing) when it is already open.
      if (!(r === "dashboard" && routePath().startsWith("dashboard")) && !(r === "creator" && creatorRoute(routePath()))) navigate(r === "landing" ? "" : r);
    }
    setRoute(r);
  };
  return [route, push];
}

const AFTER_AUTH_KEY = "mushin.afterAuth";

function Shell() {
  const { user, status } = useAuth();
  const [route, setRoute] = useRoute("landing");

  const goPrimary = () => setRoute(user ? "dashboard" : "signup");
  // Owner, 7 Dec: every form needs a signed-in account. A visitor sent to sign in from the trial form comes back to it.
  const afterAuth = async () => {
    const back = localStorage.getItem(AFTER_AUTH_KEY);
    localStorage.removeItem(AFTER_AUTH_KEY);
    if (back === "free-trial") return setRoute("free-trial");
    // Roles come from the server (29 Dec): a creator-only account opens the creator portal on any device; an account with
    // both opens the side last used here. The saved side is only a preference; it never grants anything.
    const account = await apiRequest("/v1/account", accountResponseSchema).catch(() => undefined);
    // The sign-up flag (31 Dec) counts as the creator choice on a device that never saw it; server roles still win.
    const flagged = intendsCreator((await supabase.auth.getSession()).data.session?.user);
    const side = pendingClaimToken() ? "creator" : landingSide(account, flagged ? "creator" : readRole());
    saveRole(side);
    if (side === "creator") {
      navigate(pendingClaimToken() ? "creator/claim" : "creator");
      return setRoute("creator");
    }
    setRoute("dashboard");
  };
  const signInFor = (r: "login" | "signup") => { localStorage.setItem(AFTER_AUTH_KEY, "free-trial"); setRoute(r); };


  // Session-problem handling: the dashboard needs a signed-in user.
  useEffect(() => {
    if (route === "dashboard" && status === "signedOut") setRoute("login");
    // A claim link opened while signed out: the link is kept for this tab, and the person signs up (or in) as a creator.
    if (route === "creator" && status === "signedOut") {
      const claiming = creatorRoute(routePath())?.kind === "claim" && takeClaimTokenFromAddress() !== null;
      saveRole("creator");
      setRoute(claiming ? "signup" : "login");
    }
  }, [route, status, setRoute]);

  return (
    <div
      className="min-h-screen bg-white text-slate-900 antialiased"
      style={{
        fontFamily:
          "'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      <ServiceStatusBanner />
      <AnimatePresence mode="wait">
        {route === "not-found" && (
          <motion.div key="not-found" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <NotFound onHome={() => setRoute("landing")} onSignIn={() => setRoute("login")} />
          </motion.div>
        )}

        {route === "confirmed" && (
          <motion.div key="confirmed" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <EmailConfirmed goDashboard={afterAuth} goLogin={() => setRoute("login")} />
          </motion.div>
        )}

        {route === "confirm-link" && (
          <motion.div key="confirm-link" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <ConfirmLink goForgot={() => setRoute("forgot")} goLogin={() => setRoute("login")} />
          </motion.div>
        )}

        {route === "oauth-callback" && (
          <motion.div key="oauth-callback" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <OAuthCallback />
          </motion.div>
        )}

        {route === "landing" && (
          <motion.div key="landing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <div className="bg-navy font-display">
              <LandingNav signedIn={!!user} onPrimary={() => setRoute(user ? "dashboard" : "free-trial")} onLogin={() => setRoute("login")} />
              <main>
                <LandingHero onTrial={() => setRoute("free-trial")} />
                <LandingFeatures />
                <LandingPricing onPrimary={goPrimary} onTrial={() => setRoute("free-trial")} />
              </main>
            </div>
          </motion.div>
        )}

        {(LEGAL_DOCS as readonly string[]).includes(route) && (
          <motion.div key={route} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <LegalPage doc={route as LegalDoc} onBack={() => setRoute(user ? "dashboard" : "landing")} />
          </motion.div>
        )}

        {route === "free-trial" && (
          <motion.div key="free-trial" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <FreeTrial onExit={(signedIn) => setRoute(signedIn ? "dashboard" : "landing")} onLogin={() => signInFor("login")} onSignup={() => signInFor("signup")} />
          </motion.div>
        )}

        {route === "unsubscribe" && (
          <motion.div key="unsubscribe" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <Unsubscribe onExit={() => setRoute("landing")} />
          </motion.div>
        )}

        {route === "remove-my-data" && (
          <motion.div key="remove-my-data" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <RemoveMyData onExit={() => setRoute("landing")} />
          </motion.div>
        )}

        {route === "dashboard" && (
          <motion.div key="dashboard" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <Suspense fallback={<Loading />}>
              <TwoStepGate><BrandHome><Dashboard onExit={() => setRoute("landing")} /></BrandHome></TwoStepGate>
            </Suspense>
          </motion.div>
        )}

        {route === "creator" && status !== "signedOut" && (
          <motion.div key="creator" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <Suspense fallback={<Loading />}>
              <CreatorHome onBrand={() => setRoute("dashboard")} onExit={() => setRoute("landing")} />
            </Suspense>
          </motion.div>
        )}

        {route === "login" && (
          <motion.div key="login" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <Login
              onSuccess={afterAuth}
              goSignup={() => setRoute("signup")}
              goForgot={() => setRoute("forgot")}
            />
          </motion.div>
        )}

        {route === "signup" && (
          <motion.div key="signup" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <Signup onSuccess={afterAuth} goLogin={() => setRoute("login")} goForgot={() => setRoute("forgot")} />
          </motion.div>
        )}

        {route === "forgot" && (
          <motion.div key="forgot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <ForgotPassword goLogin={() => setRoute("login")} />
          </motion.div>
        )}

        {route === "reset-password" && (
          <motion.div key="reset-password" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <ResetPassword onDone={() => setRoute("dashboard")} goForgot={() => setRoute("forgot")} />
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}

const PaddlePay = lazy(() => import("./components/public/PaddlePay").then((m) => ({ default: m.PaddlePay })));

export default function App() {
  // Paddle's default payment link (/pay?_ptxn=…): only opens the checkout, no other page.
  if (typeof window !== "undefined" && (window.location.pathname === "/pay" || window.location.pathname === "/pay/")) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-slate-50" role="status" aria-label="Loading" />}>
        <PaddlePay />
      </Suspense>
    );
  }
  // The staff portal is its own app at /_omega_: no customer session, no customer pages.
  if (typeof window !== "undefined" && isStaffPath(window.location.pathname)) {
    return (
      <AdminAuthProvider>
        <ToastProvider>
          <ConfirmProvider>
            <AppErrorBoundary>
              <Suspense fallback={<div className="min-h-screen bg-[#0A0F24]" role="status" aria-label="Loading" />}>
                <StaffPortal />
              </Suspense>
            </AppErrorBoundary>
          </ConfirmProvider>
        </ToastProvider>
      </AdminAuthProvider>
    );
  }
  return (
    <AuthProvider>
        <ToastProvider>
          <ConfirmProvider>
            <AppErrorBoundary>
              <Shell />
            </AppErrorBoundary>
          </ConfirmProvider>
        </ToastProvider>
    </AuthProvider>
  );
}
