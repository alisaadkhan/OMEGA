import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Info, ShieldCheck } from "lucide-react";
import { LEGAL_VERSION } from "@mushin/contracts";
import { useSearchPrice } from "../../api/public-plans";

/**
 * Terms, Refund Policy, Privacy Policy (owner's text and design, 6 Dec 2026: Paddle is the Merchant of Record,
 * operated by Ali Saad Khan) and the Creator data notice. Every statement must stay true of the running product.
 */
export type LegalDoc = "terms" | "privacy" | "refunds" | "creator-data";

const TITLES: Record<LegalDoc, string> = {
  terms: "Terms and Conditions",
  refunds: "Refund Policy",
  privacy: "Privacy Policy",
  "creator-data": "Creator data notice",
};

type Section = { id: string; title: string; body: React.ReactNode };
type Doc = { callout?: { icon: "info" | "shield"; text: React.ReactNode }; sections: Section[] };

const Item = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <p><strong className="font-semibold text-slate-900">{label}:</strong> {children}</p>
);
const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1.5 pl-5 marker:text-cyan-600">{items.map((x) => <li key={x}>{x}</li>)}</ul>
);
const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} className="font-medium text-cyan-700 underline underline-offset-2 hover:text-cyan-900">{children}</a>
);

/** The search price from the server, so these terms never disagree with what a search charges. */
function SearchPrice() {
  return <>{useSearchPrice()}</>;
}

const DOCS: Record<LegalDoc, Doc> = {
  terms: {
    sections: [
      { id: "agreement", title: "Agreement to Terms", body: <p>By creating an account or using MUSHIN ("Service"), operated by Ali Saad Khan ("we", "us", "our"), you agree to these Terms and Conditions. If you sign up on behalf of a company or agency, you confirm that you have authority to bind that organization to these Terms.</p> },
      { id: "accounts", title: "Accounts and Access", body: <p>You must provide accurate registration information and keep your login credentials secure. Each account is for individual or single-organization use according to your selected plan; sharing logins across unauthorized third parties is prohibited. You are responsible for all activity under your account.</p> },
      {
        id: "billing",
        title: "Subscriptions, Billing, and Taxes",
        body: (
          <>
            <Item label="Payment Processing">Our order process is conducted by our online reseller Paddle.com. Paddle is the Merchant of Record for all orders, handles customer billing inquiries, collects applicable sales taxes or VAT, and processes returns.</Item>
            <Item label="Renewals">Paid subscriptions are billed in advance on a monthly or annual cycle and renew automatically unless canceled before your renewal date.</Item>
            <Item label="Credits">Plans include monthly credits that pay for actions in MUSHIN. A search of creators already in MUSHIN costs <SearchPrice />, set for each search; the exact amount appears in your credit history. A search that finds no creators, and repeats or further pages of the same search within 30 minutes, cost nothing. Every other action shows its price before you confirm it.</Item>
            <Item label="Price Changes">If we change subscription prices, we will notify you in advance so you can cancel before the new rate takes effect.</Item>
          </>
        ),
      },
      { id: "cancellations", title: "Cancellations and Refunds", body: <p>You may cancel your subscription at any time from your account billing settings or through Paddle's customer portal at paddle.net. Cancellation stops future charges, and your workspace access continues until the end of your current paid billing period. Refunds are governed by our <A href="/refunds">Refund Policy</A> and Paddle's Buyer Terms.</p> },
      {
        id: "acceptable-use",
        title: "Acceptable Use",
        body: (
          <>
            <p>You agree not to:</p>
            <List items={[
              "Copy, reverse engineer, resell, or redistribute our software, databases, or creator analytics outputs without written permission.",
              "Use automated bots, crawlers, or scrapers to extract data from MUSHIN outside approved plan or API limits.",
              "Use contact details or insights obtained from MUSHIN to send unlawful spam or violate data protection laws.",
              "Interfere with the security, stability, or availability of our infrastructure.",
            ]} />
            <p><strong className="font-semibold text-slate-900">Creator relationship protection:</strong> You must not ask a creator for direct contact information or propose, arrange, or conduct a deal outside MUSHIN using a creator relationship or information obtained through the Service. A first and second violation may result in warnings. After two warnings, a further violation results in permanent account suspension without an appeal through MUSHIN, including for an account with an annual subscription. This policy remains subject to any mandatory, non-waivable rights or remedies under applicable law.</p>
            <p>We may suspend or terminate accounts that violate these rules, subject to applicable law.</p>
          </>
        ),
      },
      { id: "uploads", title: "Creators You Upload", body: <p>When you upload a creator, MUSHIN checks the profile and adds it to its catalogue. You can always see the creators you uploaded under "Your creators". A creator who was new to MUSHIN when you uploaded them is shown only to you for 90 days; after that, other customers can find them too. Creators you open from another creator's profile are not uploads.</p> },
      { id: "ip", title: "Intellectual Property", body: <p>We retain all rights, title, and interest in MUSHIN, including its software, interface design, scoring models, and compiled datasets. You retain ownership of any lists, campaigns, or content you upload to your workspace.</p> },
      { id: "liability", title: "Disclaimers and Limitation of Liability", body: <p>MUSHIN is provided "as is" without warranties of uninterrupted uptime or specific campaign outcomes. To the maximum extent permitted by law, our total liability for any claim arising from your use of the Service is limited to the fees you paid for the Service during the 3 months preceding the claim.</p> },
      { id: "law", title: "Governing Law and Contact", body: <p>These Terms are governed by the laws of Pakistan. For questions about these Terms, contact us via the support email listed on our website.</p> },
    ],
  },
  refunds: {
    callout: { icon: "info", text: <><strong className="font-semibold">Merchant of Record:</strong> All payments and refunds are processed by Paddle.com. Cancel anytime from your workspace or paddle.net.</> },
    sections: [
      { id: "mor", title: "Payment Processing and Merchant of Record", body: <p>All paid subscriptions and orders for MUSHIN, operated by Ali Saad Khan, are processed by our online reseller and Merchant of Record, Paddle.com. Paddle handles all billing, sales tax collection, and refund disbursements. All refund requests are governed by this policy alongside Paddle's Refund Policy and Buyer Terms.</p> },
      { id: "general", title: "General Refund Policy", body: <p>Subscription payments are generally non-refundable once processed, except where required by applicable consumer protection law or approved at Paddle's discretion. If you submit a refund request within 14 days of your transaction date, Paddle will review the request on a case-by-case basis taking into account the reason for the request, account activity, and how much of your subscription or search credits have been used.</p> },
      { id: "statutory", title: "Statutory Consumer Withdrawal Rights", body: <p>Where local consumer protection laws provide a mandatory statutory right to withdraw from a digital service purchase—such as 14 days for eligible consumers in the UK, EU, EEA, Switzerland, Turkey, and Israel; 7 days in Canada, South Korea, Brazil, and China; and 5 days in Singapore—those statutory rights apply. Statutory withdrawal rights apply to initial consumer purchases and do not renew on subsequent monthly billing cycles, except where required by local law.</p> },
      { id: "defects", title: "Technical Issues and Service Defects", body: <p>Nothing in this policy limits your right to a refund if MUSHIN is materially defective, fails to deliver paid workspace access, or does not function as described. If you encounter a technical issue, contact our support team first so we can investigate and resolve it. If a verified material defect cannot be resolved, you are eligible for a refund.</p> },
      { id: "cancel", title: "Subscriptions and Cancellations", body: <p>You may cancel your MUSHIN subscription at any time from your account billing settings or via the customer portal link on your Paddle receipt. Canceling stops future recurring charges, and your workspace access continues until the end of your current paid billing period. Canceling a subscription does not automatically issue a refund for an already-billed period.</p> },
      { id: "effect", title: "Effect of a Refund and Abuse Prevention", body: <p>When a full refund is approved, your paid subscription, workspace credits, and analytics access are revoked immediately, and continued use of paid features is prohibited. Refunds will not be issued where there is evidence of fraud, intentional credit exhaustion prior to requesting a refund, or policy abuse.</p> },
      { id: "request", title: "How to Request a Refund", body: <p>To request a refund, use the Manage Purchase link on your Paddle email receipt, contact Paddle buyer support directly at paddle.net, or reach out via the support email listed on our website with your order reference and account email. Approved refunds are returned to the original payment method within 14 days of approval, including any taxes collected at checkout.</p> },
    ],
  },
  privacy: {
    callout: { icon: "shield", text: <>We never sell or rent your personal data. Payments are processed by Paddle.com, and authentication/database hosting is secured via Supabase.</> },
    sections: [
      { id: "who", title: "Who We Are", body: <p>This Privacy Policy explains how MUSHIN ("we", "us", "our"), operated by Ali Saad Khan, collects, uses, and protects your information when you visit our website or use our creator discovery and analytics platform ("Service").</p> },
      {
        id: "collect",
        title: "Information We Collect",
        body: (
          <>
            <Item label="Account Information">When you sign up, we collect your name, email address, account role, and authentication credentials (such as encrypted passwords or hardware passkey/WebAuthn metadata).</Item>
            <Item label="Billing Information">All paid checkouts are processed by our Merchant of Record, Paddle.com. We do not collect or store your credit card number or banking details. We only receive and store your billing email, subscription plan, payment status, and Paddle order references.</Item>
            <Item label="Usage and Technical Data">We log basic technical data needed to keep the platform fast and secure, including your IP address, browser type, device information, login timestamps, and search or workspace activity.</Item>
            <Item label="Public Creator Data">Our creator catalogue uses publicly available Instagram, TikTok, and YouTube profile details and content, including names, handles, bios, public engagement metrics, categories, and public contact routes. It may also record social profiles linked from a creator's public profile or content, along with the source and review status of that link. Language and location observations are stored with their evidence source and confidence.</Item>
          </>
        ),
      },
      {
        id: "use",
        title: "How We Use Your Information",
        body: (
          <>
            <p>We use collected data strictly to:</p>
            <List items={[
              "Create, authenticate, and secure your MUSHIN account.",
              "Deliver creator discovery, audience analytics, and workspace features.",
              "Sync your subscription tier and plan limits with Paddle.",
              "Prevent fraud, abuse, unauthorized scraping, or technical errors.",
              "Send essential service updates, security alerts, and billing receipts.",
              "Facilitate creator outreach that a workspace user or MUSHIN staff member explicitly chooses to send, and receive replies to those messages.",
            ]} />
          </>
        ),
      },
      {
        id: "sharing",
        title: "Third-Party Services and Data Sharing",
        body: (
          <>
            <p>We do not sell or rent your personal data. We share data only with trusted infrastructure providers required to operate MUSHIN:</p>
            <Item label="Paddle.com">Acts as our Merchant of Record to process payments, manage subscriptions, issue refunds, and handle global sales taxes.</Item>
            <Item label="Supabase">Provides user authentication, session security, and encrypted database hosting.</Item>
            <Item label="Cloudflare">Checks that sign-up, sign-in and form submissions come from a person (Turnstile). It sees your IP address and basic browser signals for that check.</Item>
            <Item label="Vercel">Hosts the MUSHIN website and API and processes every request you make to them.</Item>
            <Item label="Google (Gmail)">Carries the emails MUSHIN sends for you when you approach a creator, and the creators' replies.</Item>
            <Item label="Creator communications">Creator replies, rate details, and customer-to-creator message contents are available only to the designated CEO account. Other staff can see limited activity metadata for support and operations. Emails are sent only after a user or staff member explicitly starts that send; adding or updating a catalogue profile does not send an email by itself.</Item>
            <Item label="Cloud and AI Infrastructure Providers">Process server requests and creator classification workloads under strict data protection obligations.</Item>
            <p>We may also disclose information if required by applicable law or valid legal process.</p>
          </>
        ),
      },
      { id: "cookies", title: "Cookies and Local Storage", body: <p>MUSHIN uses essential cookies and browser storage solely to keep you signed in, verify security sessions, and remember basic workspace preferences. We do not use third-party advertising trackers.</p> },
      { id: "retention", title: "Data Retention and Security", body: <p>We protect your data using HTTPS encryption in transit, encrypted database storage, hashed authentication credentials, and strict access controls. We keep your account data while your account remains active. If you delete your account, your personal profile and workspace data are removed from active systems within 30 days, except where minimal billing records must be retained for tax and legal compliance. YouTube API data is refreshed or deleted within 30 days as required by YouTube's API policies. Creator communications are retained only as long as needed for the service, safety, and audit history, subject to applicable deletion and legal requirements.</p> },
      {
        id: "rights",
        title: "Your Privacy Rights",
        body: (
          <>
            <p>Depending on your location, you have the right to:</p>
            <List items={[
              "Request a copy of the personal data we hold about you.",
              "Correct inaccurate account details.",
              "Request deletion of your account and personal data.",
              "Object to or restrict certain types of data processing.",
            ]} />
            <p>Creators featured in our public discovery catalogue may also contact us to update or request <A href="/remove-my-data">removal of their public profile listing</A>.</p>
          </>
        ),
      },
      { id: "changes", title: "Changes and Contact", body: <p>We may update this Privacy Policy as MUSHIN evolves and will revise the effective date at the top of this page. To exercise your privacy rights or ask questions about this policy, contact us via the support email listed on our website.</p> },
    ],
  },
  "creator-data": {
    sections: [
      { id: "creators", title: "If you are a creator", body: <p>MUSHIN lists creators from public profiles on Instagram, TikTok and YouTube: name, handle, public counts, bio, public contact details, content categories and supported language or location observations. It may record cross-platform profiles linked from a public profile or content. Staff-recorded links carry manual provenance, and a link already associated with another creator is sent for review rather than merged automatically. It does not show creators who may be under 18.</p> },
      { id: "youtube", title: "Data from YouTube", body: <p>Data MUSHIN receives through the YouTube API is refreshed or deleted within 30 days.</p> },
      { id: "removal", title: "Removal", body: <p>You can ask MUSHIN to remove your profile with the <A href="/remove-my-data">removal form</A>. Your profile is hidden at once while the request is reviewed.</p> },
    ],
  },
};

/** Previous / next policy, in the owner's order. */
const ORDER: LegalDoc[] = ["terms", "refunds", "privacy"];

export function LegalPage({ doc, onBack }: { doc: LegalDoc; onBack: () => void }) {
  const d = DOCS[doc];
  const [active, setActive] = useState(d.sections[0]?.id ?? "");
  useEffect(() => {
    window.scrollTo(0, 0);
    setActive(d.sections[0]?.id ?? "");
    // Highlights the section being read in the contents list.
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id.replace(/^legal-/, ""))),
      { rootMargin: "-20% 0px -70% 0px" },
    );
    d.sections.forEach((s) => { const el = document.getElementById(`legal-${s.id}`); if (el) observer.observe(el); });
    return () => observer.disconnect();
  }, [doc, d]);

  const at = ORDER.indexOf(doc);
  const related = at >= 0 ? ORDER.filter((x) => x !== doc) : (["terms", "privacy"] as LegalDoc[]);
  const jump = (id: string) => document.getElementById(`legal-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="min-h-screen bg-[#F7F9FB] text-slate-700">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <a href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-[#0A0F24]">
            <img src="/mushin-logo-64.png" alt="" className="h-7 w-7" />
            MUSHIN
          </a>
          <button onClick={onBack} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500">
            <ArrowLeft aria-hidden className="h-3.5 w-3.5" /> Back
          </button>
        </div>
      </header>

      <div className="bg-[#0A0F24]">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-cyan-400">Legal</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">{TITLES[doc]}</h1>
          <p className="mt-3 text-sm text-slate-300">
            Effective Date: December 2026 · Operated by Ali Saad Khan
            <span className="sr-only"> (version {LEGAL_VERSION})</span>
          </p>
        </div>
      </div>

      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-6">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">On this page</p>
            <ol className="space-y-1 border-l border-slate-200">
              {d.sections.map((s, i) => (
                <li key={s.id}>
                  <button
                    onClick={() => jump(s.id)}
                    aria-current={active === s.id ? "location" : undefined}
                    className={`-ml-px block w-full border-l-2 py-1.5 pl-3 text-left text-[13px] leading-snug transition-colors ${active === s.id ? "border-cyan-500 font-semibold text-cyan-800" : "border-transparent text-slate-500 hover:text-slate-900"}`}
                  >
                    {i + 1}. {s.title}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </nav>

        <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
          {d.callout && (
            <div role="note" className="mb-8 flex gap-3 rounded-xl border border-cyan-100 bg-cyan-50 px-4 py-3 text-sm leading-relaxed text-cyan-950">
              {d.callout.icon === "shield" ? <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-cyan-700" /> : <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-cyan-700" />}
              <p>{d.callout.text}</p>
            </div>
          )}
          <div className="space-y-9">
            {d.sections.map((s, i) => (
              <section key={s.id} id={`legal-${s.id}`} className="scroll-mt-6">
                <h2 className="mb-3 text-lg font-bold tracking-tight text-[#0A0F24]">{i + 1}. {s.title}</h2>
                <div className="space-y-3 text-[15px] leading-7 text-slate-700">{s.body}</div>
              </section>
            ))}
          </div>

          <div className="mt-12 grid gap-3 border-t border-slate-100 pt-8 sm:grid-cols-2">
            {related.map((r) => {
              const back = at >= 0 && ORDER.indexOf(r) < at;
              return (
                <a key={r} href={`/${r}`} className="group rounded-xl border border-slate-200 p-4 transition-colors hover:border-cyan-400 hover:bg-cyan-50/40">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{at < 0 ? "Related policy" : back ? "Previous" : "Next"}</p>
                  <p className="mt-1 flex items-center gap-1.5 font-semibold text-[#0A0F24] group-hover:text-cyan-800">
                    {back && <ArrowLeft aria-hidden className="h-4 w-4" />}
                    {TITLES[r]}
                    {!back && <ArrowRight aria-hidden className="h-4 w-4" />}
                  </p>
                </a>
              );
            })}
          </div>
        </article>
      </div>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:px-6">
          <span>© {new Date().getFullYear()} MUSHIN. All rights reserved.</span>
          <nav aria-label="Legal documents" className="flex flex-wrap gap-x-5 gap-y-1">
            {(["terms", "refunds", "privacy", "creator-data"] as LegalDoc[]).map((x) => (
              <a key={x} href={`/${x}`} className="inline-flex min-h-[28px] items-center hover:text-slate-900">{x === "terms" ? "Terms" : x === "privacy" ? "Privacy" : TITLES[x]}</a>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
