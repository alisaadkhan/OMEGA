import { useState } from "react";
import { LogoMark } from "../landing/Logo";
import { routePath, routeQuery } from "../../lib/route";

/**
 * The unsubscribe link at the bottom of emails sent to creators through MUSHIN (Approach and Outreach): /unsubscribe?t=<code>
 * (older emails: /#/unsubscribe/<code>, rewritten to /unsubscribe/<code> on load).
 * The person confirms with one click (opening the link alone changes nothing, so mail scanners cannot unsubscribe anyone).
 */
export function Unsubscribe({ onExit }: { onExit: () => void }) {
  const [token] = useState(() => routeQuery().get("t") ?? routePath().replace(/^unsubscribe\/?/, ""));
  const valid = /^[A-Za-z0-9_-]{8,120}\.[a-f0-9]{32}$/.test(token);
  const [state, setState] = useState<"ask" | "busy" | "done" | "failed">(valid ? "ask" : "failed");

  const go = async () => {
    setState("busy");
    try {
      const res = await fetch("/api/v1/public/email-unsubscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      setState(res.status === 204 ? "done" : "failed");
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <button onClick={onExit} className="mb-4 flex items-center gap-2 text-xs text-slate-500 hover:text-slate-800"><LogoMark size={20} /> Back to MUSHIN</button>
        <h1 className="text-xl font-bold text-slate-900">Stop emails sent through MUSHIN</h1>
        {state === "done" ? (
          <p className="mt-3 text-sm text-slate-700" role="status">Done. Brands can no longer email this address through MUSHIN.</p>
        ) : state === "failed" ? (
          <p className="mt-3 text-sm text-rose-700" role="alert">This link does not work. Open it again from the email, or write to us from the address you want removed.</p>
        ) : (
          <>
            <p className="mt-3 text-sm text-slate-600">Brands will no longer be able to email this address through MUSHIN.</p>
            <button onClick={() => void go()} disabled={state === "busy"} className="mt-5 w-full rounded-full bg-[#131b2e] py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
              {state === "busy" ? "Unsubscribing…" : "Unsubscribe"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
