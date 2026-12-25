import { useState } from "react";
import { UserCircle } from "lucide-react";
import type { AdminUser } from "../../admin/AdminAuthContext";
import { Card, PageHeader } from "./kit";
import { TwoFactorCard } from "./TwoFactorCard";
import { NotificationEmailToggle } from "./NotificationBell";
import { AvatarUpload } from "./StaffAvatar";
import { AlertPreferencesCard, PasswordCard, SessionsCard } from "./SettingsSections";
import { AiReviewCard } from "./AiReviewCard";

const ROLE = { super_admin: "CEO", admin: "Admin", support: "Support" } as const;

/**
 * Settings (owner design, 22 Nov): who is signed in, the password and two-factor. Passkeys were removed (owner, 9 Dec). Name, email and role are set when a Super
 * Admin creates the staff account and cannot be edited here. Two-factor sign-in is each person's own setting.
 */
type Section = "all" | "profile" | "password" | "sessions" | "alerts" | "ai";
const SECTIONS: { id: Section; label: string }[] = [
  { id: "all", label: "All sections" },
  { id: "profile", label: "Profile" },
  { id: "password", label: "Password" },
  { id: "sessions", label: "Active sessions" },
  { id: "alerts", label: "Alert preferences" },
  // AI review status (CP-3): Admin and CEO only, like the server permission.
  { id: "ai", label: "AI review" },
];

export function SettingsPage({ admin }: { admin: AdminUser }) {
  // Owner design, 25 Nov: one page with every section, or one section at a time.
  const [section, setSection] = useState<Section>("all");
  const show = (s: Section) => section === "all" || section === s;
  return (
    <div className="mx-auto max-w-[1140px] space-y-6">
      <PageHeader
        eyebrow="Account & Security"
        title="Settings"
        sub="Your profile, password, signed-in devices and alert preferences."
        actions={
          <div role="tablist" aria-label="Settings sections" className="flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
            {SECTIONS.filter((s) => s.id !== "ai" || admin.role !== "support").map((s) => <button key={s.id} type="button" role="tab" aria-selected={section === s.id} onClick={() => setSection(s.id)} className={`rounded-xl px-3 py-1.5 text-[12.5px] font-semibold ${section === s.id ? "bg-[#0A0F24] text-white" : "text-slate-700 hover:bg-slate-100"}`}>{s.label}</button>)}
          </div>
        }
      />
      {show("profile") && <Card label="Profile details">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-100 bg-cyan-50 text-cyan-600"><UserCircle className="h-5 w-5" /></div>
            <div><h2 className="text-base font-bold text-slate-900">Profile details</h2><p className="mt-0.5 text-xs text-slate-500">Name, email and role are set by the CEO when your account is made. Your photo is yours to change.</p></div>
          </div>
          <span className="inline-flex items-center gap-2 self-start rounded-2xl bg-[#0A0F24] px-3.5 py-1.5 text-xs font-bold text-white sm:self-center"><span className="h-2 w-2 rounded-full bg-[#06B6D4]" />Role: {ROLE[admin.role]}</span>
        </div>
        <div className="mt-5"><AvatarUpload name={admin.name} /></div>
        <dl className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
          <div><dt className="text-xs font-bold text-slate-700">Full name</dt><dd className="mt-1.5 rounded-2xl border border-slate-200 bg-[#F8FAFC] px-4 py-2.5 text-sm font-medium text-slate-900">{admin.name}</dd></div>
          <div><dt className="text-xs font-bold text-slate-700">Work email</dt><dd className="mt-1.5 rounded-2xl border border-slate-200 bg-[#F8FAFC] px-4 py-2.5 text-sm font-medium text-slate-900">{admin.email}</dd></div>
        </dl>
      </Card>}
      {show("password") && (
        <>
          <PasswordCard />
          <TwoFactorCard />
        </>
      )}
      {show("sessions") && <SessionsCard />}
      {show("alerts") && (
        <>
          <AlertPreferencesCard />
          <NotificationEmailToggle />
        </>
      )}
      {show("ai") && admin.role !== "support" && <AiReviewCard />}
    </div>
  );
}
