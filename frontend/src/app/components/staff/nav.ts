import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { BadgeCheck, BadgeDollarSign, BarChart3, ClipboardList, Send, CreditCard, Flag, Landmark, LayoutGrid, LifeBuoy, Mail, MessageSquareWarning, PieChart, Radar, Scale, Settings, Shield, ShieldCheck, SlidersHorizontal, Star, UserCog, Users, Wallet, type LucideIcon } from "lucide-react";
import { creatorFlagListSchema, staffClaimListSchema, staffOverviewSchema } from "@mushin/contracts";
import type { AdminRole } from "../../admin/AdminAuthContext";
import { adminRequest } from "../../admin/adminApi";

/** Staff portal sections (owner design, 22 Nov). The server enforces every permission again; this only hides links. */
export type StaffView =
  | "overview" | "users" | "subscriptions" | "tickets" | "scans"
  | "checks" | "reports" | "claims" | "demographics" | "conduct"
  | "stats" | "staff" | "trials" | "activity" | "outreach" | "rates" | "inbox" | "emails" | "settings"
  | "escrow" | "payouts" | "disputes" | "reviews" | "policy";

const ALL: AdminRole[] = ["support", "admin", "super_admin"];
const ADMINS: AdminRole[] = ["admin", "super_admin"];
// Owner, 30 Nov: Support sees Overview, Users, Tickets, Creator Checks, Reported Profiles, Trials, Stats and Settings.
export type BadgeKey = "tickets" | "scans" | "checks" | "reports" | "claims";
export type NavItem = { id: StaffView; label: string; icon: LucideIcon; roles: AdminRole[]; badge?: BadgeKey };

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "System",
    items: [
      { id: "overview", label: "Overview", icon: LayoutGrid, roles: ALL },
      { id: "users", label: "Users", icon: Users, roles: ALL },
      { id: "subscriptions", label: "Subscriptions", icon: CreditCard, roles: ADMINS },
      { id: "tickets", label: "Tickets", icon: LifeBuoy, roles: ALL, badge: "tickets" },
      { id: "scans", label: "YouTube Creators", icon: Radar, roles: ADMINS, badge: "scans" },
    ],
  },
  {
    group: "Creators",
    items: [
      { id: "checks", label: "Creator Checks", icon: ShieldCheck, roles: ALL, badge: "checks" },
      { id: "reports", label: "Reported Profiles", icon: Flag, roles: ALL, badge: "reports" },
      // Creator portal (Stage 2): ownership claims, creator-reported audiences, and contact details shared in messages.
      { id: "claims", label: "Creator Claims", icon: BadgeCheck, roles: ALL, badge: "claims" },
      { id: "demographics", label: "Demographics", icon: PieChart, roles: ALL },
      { id: "conduct", label: "Contact Sharing", icon: MessageSquareWarning, roles: ALL },
    ],
  },
  {
    // Stage 3 escrow marketplace (spec D.5). Admins read and moderate; money decisions are the CEO's, with two-factor.
    group: "Marketplace",
    items: [
      { id: "escrow", label: "Escrow & Deposits", icon: Landmark, roles: ADMINS },
      { id: "payouts", label: "Payouts & Holds", icon: Wallet, roles: ADMINS },
      { id: "disputes", label: "Disputes", icon: Scale, roles: ADMINS },
      { id: "reviews", label: "Reviews", icon: Star, roles: ADMINS },
      { id: "policy", label: "Marketplace Policy", icon: SlidersHorizontal, roles: ADMINS },
    ],
  },
  {
    group: "Team & Logs",
    items: [
      { id: "staff", label: "Staff Team", icon: UserCog, roles: ADMINS },
      { id: "trials", label: "Trials", icon: ClipboardList, roles: ALL },
      { id: "stats", label: "Stats & Usage", icon: BarChart3, roles: ALL },
      { id: "activity", label: "Activity Log", icon: Shield, roles: ADMINS },
      // Every creator approached, by whom and with what (owner, 8 Dec).
      { id: "outreach", label: "Outreach", icon: Send, roles: ADMINS },
      { id: "rates", label: "Rate Questions", icon: BadgeDollarSign, roles: ADMINS },
      { id: "inbox", label: "Creator Inbox", icon: Mail, roles: ADMINS },
      // Every email, previewed and test-sent to yourself (owner, 8 Dec).
      { id: "emails", label: "Emails", icon: Mail, roles: ADMINS },
      { id: "settings", label: "Settings", icon: Settings, roles: ALL },
    ],
  },
];

export const ALL_VIEWS = NAV.flatMap((g) => g.items);
export const viewFromHash = (hash: string): StaffView | null => {
  const id = hash.replace(/^#\/?/, "").split(/[/?]/)[0] ?? "";
  return (ALL_VIEWS.find((v) => v.id === id)?.id ?? null) as StaffView | null;
};

const reviewCounts = z.object({ counts: z.object({ country: z.number(), minor: z.number(), organisation: z.number(), assessment: z.number() }) });

/** Live counts for the sidebar badges, read from the same staff endpoints the pages use. 0 shows no badge. */
export function useNavBadges(_role: AdminRole): Partial<Record<BadgeKey, number>> {
  const opt = { refetchInterval: 60_000, staleTime: 30_000 } as const;
  const overview = useQuery({ queryKey: ["admin", "overview"], queryFn: () => adminRequest("/admin/v1/ops/overview", staffOverviewSchema), ...opt });
  const review = useQuery({ queryKey: ["admin", "nav", "review"], queryFn: () => adminRequest("/admin/v1/catalogue/review?kind=country&offset=0", reviewCounts), ...opt });
  const flags = useQuery({ queryKey: ["admin", "nav", "flags"], queryFn: () => adminRequest("/admin/v1/catalogue/flags?status=pending", creatorFlagListSchema), ...opt });
  const claims = useQuery({ queryKey: ["admin", "creator-claims", "pending_review"], queryFn: () => adminRequest("/admin/v1/creator-claims?filter=pending_review", staffClaimListSchema), ...opt });
  const c = review.data?.counts;
  return {
    tickets: overview.data?.openTickets,
    scans: overview.data?.openJobs,
    checks: c ? c.country + c.minor + c.organisation + c.assessment : undefined,
    reports: flags.data?.counts.pending,
    claims: claims.data?.counts.pending_review,
  };
}
