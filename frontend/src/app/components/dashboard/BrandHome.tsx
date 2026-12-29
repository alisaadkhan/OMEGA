import type { ReactNode } from "react";
import { BadgeCheck, Building2, ShieldCheck } from "lucide-react";
import { useAccount, useEnableBrand } from "../../api/account";
import { navigate } from "../../lib/route";
import { errorText } from "../creator/parts";
import { saveRole } from "../creator/views";

/**
 * The brand dashboard's door (roles, 29 Dec). A person who uses MUSHIN as a creator only gets a brand workspace when
 * they ask for one, so this shows a short set-up step instead of creating it behind their back; everyone else goes
 * straight in (a new brand's workspace is still set up on first visit, as before). The server enforces the same rule.
 */
export function BrandHome({ children }: { children: ReactNode }) {
  const account = useAccount();
  const enable = useEnableBrand();
  if (account.isPending) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500" role="status">Loading…</div>;
  const roles = account.data?.roles;
  if (!roles || roles.brand.enabled || !roles.creator.enabled) return <>{children}</>;
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <Building2 className="h-8 w-8 text-[#0A0F24]" aria-hidden />
        <h1 className="mt-3 text-xl font-bold text-[#0A0F24]">Use MUSHIN as a brand</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your account uses the creator portal. To find and hire creators as well, set up a brand workspace on this same
          account: same email, same sign-in. Your creator profile, claims and payouts stay as they are.
        </p>
        {enable.error && <p className="mt-3 text-sm text-red-600" role="alert">{errorText(enable.error) ?? "Could not set up the brand workspace. Please try again."}</p>}
        <button type="button" disabled={enable.isPending} onClick={() => enable.mutate(undefined, { onSuccess: () => saveRole("brand") })}
          className="mt-5 w-full rounded-lg bg-[#0A0F24] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1a2440] disabled:opacity-60">
          {enable.isPending ? "Setting up…" : "Set up my brand workspace"}
        </button>
        <button type="button" onClick={() => { saveRole("creator"); navigate("creator"); }} className="mt-2 w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
          Back to the creator portal
        </button>
      </div>
    </div>
  );
}

/**
 * The other sides this identity can open, as the server reported them: the creator portal (or "Become a creator" to start
 * its onboarding), the brand dashboard (or "Use MUSHIN as a brand"), and the staff console only for a real staff account,
 * which still asks for its own staff sign-in.
 */
export function RoleLinks({ current, className, onBrand }: { current: "brand" | "creator"; className: string; onBrand?: () => void }) {
  const roles = useAccount().data?.roles;
  return (
    <>
      {current === "brand" && (
        <button type="button" onClick={() => { saveRole("creator"); navigate("creator"); }} className={className}>
          <BadgeCheck className="h-4 w-4" aria-hidden /> {roles?.creator.enabled ? "Creator portal" : "Become a creator"}
        </button>
      )}
      {current === "creator" && (
        <button type="button" onClick={() => { saveRole("brand"); onBrand?.(); }} className={className}>
          <Building2 className="h-4 w-4" aria-hidden /> {roles?.brand.enabled ? "Brand dashboard" : "Use MUSHIN as a brand"}
        </button>
      )}
      {roles?.staff.enabled && (
        <a href="/_omega_" className={className}><ShieldCheck className="h-4 w-4" aria-hidden /> Staff console</a>
      )}
    </>
  );
}
