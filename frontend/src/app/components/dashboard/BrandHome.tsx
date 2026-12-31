import { useEffect, type ReactNode } from "react";
import { BadgeCheck, ShieldCheck } from "lucide-react";
import { useAccount } from "../../api/account";
import { navigate } from "../../lib/route";
import { saveRole } from "../creator/views";
import { useAuth } from "../../auth/AuthContext";

/**
 * The brand dashboard's door. One account is a brand OR a creator, never both (owner, 30 Dec): a creator account that
 * opens a brand page is told so and sent back to its portal. The server enforces the same rule.
 */
export function BrandHome({ children }: { children: ReactNode }) {
  const account = useAccount();
  const { user } = useAuth();
  // Signed up as a creator, creator set-up not finished (owner, 31 Dec): no brand page opens (the server would refuse
  // /v1/me anyway); the person goes straight to creator set-up, with no error on the way.
  const pendingCreator = !!user?.intendsCreator && !!account.data && !account.data.roles.brand.enabled && !account.data.roles.creator.enabled;
  useEffect(() => { if (pendingCreator) { saveRole("creator"); navigate("creator", { replace: true }); } }, [pendingCreator]);
  if (account.isPending || pendingCreator) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500" role="status">Loading…</div>;
  const roles = account.data?.roles;
  if (!roles || roles.brand.enabled || !roles.creator.enabled) return <>{children}</>;
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <BadgeCheck className="h-8 w-8 text-[#0A0F24]" aria-hidden />
        <h1 className="mt-3 text-xl font-bold text-[#0A0F24]">This is a creator account</h1>
        <p className="mt-2 text-sm text-slate-600">
          An account is either a brand or a creator. To find and hire creators, sign up for a brand account with a
          different email.
        </p>
        <button type="button" onClick={() => { saveRole("creator"); navigate("creator"); }} className="mt-5 w-full rounded-lg bg-[#0A0F24] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1a2440]">
          Back to the creator portal
        </button>
      </div>
    </div>
  );
}

/**
 * Brand and creator are separate accounts (owner, 30 Dec), so there is no switch between them. Only a real staff
 * account sees a link to the staff console, which still asks for its own staff sign-in.
 */
export function RoleLinks({ className }: { current: "brand" | "creator"; className: string; onBrand?: () => void }) {
  const roles = useAccount().data?.roles;
  if (!roles?.staff.enabled) return null;
  return <a href="/_omega_" className={className}><ShieldCheck className="h-4 w-4" aria-hidden /> Staff console</a>;
}
