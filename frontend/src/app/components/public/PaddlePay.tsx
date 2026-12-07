import { useEffect, useState } from "react";

/**
 * Paddle's default payment link (owner, 7 Dec). Checkout creates a Paddle transaction and sends the customer here with
 * ?_ptxn=<transaction>; Paddle.js, once initialised, opens that checkout by itself. After payment the customer goes back
 * to the dashboard (?checkout=success shows the usual message and Billing); closing the checkout goes back to Billing.
 * The plan itself is granted by the signed webhook, never by this page.
 */
type PaddleJs = {
  Environment: { set: (env: string) => void };
  Initialize: (o: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    Paddle?: PaddleJs;
  }
}

const SCRIPT = "https://cdn.paddle.com/paddle/v2/paddle.js";
const BACK = "/#/dashboard/billing";

function loadPaddle(): Promise<PaddleJs> {
  return new Promise((resolve, reject) => {
    if (window.Paddle) return resolve(window.Paddle);
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (window.Paddle ? resolve(window.Paddle) : reject(new Error("no Paddle")));
    s.onerror = () => reject(new Error("load failed"));
    document.head.append(s);
  });
}

export function PaddlePay() {
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).get("_ptxn")) {
      setProblem("This payment link is incomplete. Start again from Billing.");
      return;
    }
    let paid = false;
    void (async () => {
      const r = await fetch("/api/v1/public/checkout-config").then((x) => (x.ok ? (x.json() as Promise<{ checkout: { environment: string; clientToken: string } | null }>) : null)).catch(() => null);
      const cfg = r?.checkout;
      if (!cfg) return setProblem("Payments aren't open right now. Contact Support to upgrade.");
      const paddle = await loadPaddle().catch(() => null);
      if (!paddle) return setProblem("The secure checkout could not load. Check your connection and try again.");
      if (cfg.environment === "sandbox") paddle.Environment.set("sandbox");
      paddle.Initialize({
        token: cfg.clientToken,
        checkout: { settings: { displayMode: "overlay", variant: "one-page", successUrl: `${window.location.origin}/?checkout=success#/dashboard` } },
        eventCallback: (e: { name?: string }) => {
          if (e.name === "checkout.completed") paid = true;
          if (e.name === "checkout.closed" && !paid) window.location.assign(BACK);
        },
      });
    })();
  }, []);
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="max-w-sm text-center">
        <img src="/mushin-logo-64.png" width={48} height={48} alt="MUSHIN" className="mx-auto" />
        {problem ? (
          <p role="alert" className="mt-4 text-sm text-slate-700">{problem}</p>
        ) : (
          <p role="status" className="mt-4 text-sm text-slate-600">Opening secure checkout…</p>
        )}
        <a href={BACK} className="mt-4 inline-block text-sm font-semibold text-cyan-700 hover:underline">Back to Billing</a>
      </div>
    </main>
  );
}
