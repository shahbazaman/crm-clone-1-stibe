"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, Minus, Users, Sparkles, ArrowRight, Calculator, ShieldCheck, PhoneCall, MessageSquare, Bot } from "lucide-react";
import Logo from "@/components/Logo";
import { Modal, Field, ErrorBox } from "@/components/ui";

type BillingCycle = "monthly" | "quarterly" | "yearly";

interface Plan {
  id: "basic" | "pro" | "enterprise" | "custom";
  name: string;
  badge?: string;
  tagline: string;
  userRange: string;
  minUsers: number;
  maxUsers: number | null;
  dark?: boolean;
  isCustom?: boolean;
  rates: Record<BillingCycle, number | null>;
  strikeMonthly: number | null;
  features: string[];
  cta: string;
}

const PLANS: Plan[] = [
  {
    id: "basic",
    name: "Starter",
    tagline: "Core telecalling, leads & Android SIM sync for small teams.",
    userRange: "1 – 10 users",
    minUsers: 1,
    maxUsers: 10,
    rates: { monthly: 699, quarterly: 599, yearly: 499 },
    strikeMonthly: 740,
    features: [
      "Leads, 17-stage Kanban pipeline & duplicate alerts",
      "Android SIM call sync & PC Click-to-Call dialer",
      "Follow-up reminders, calendar & iCal export",
      "Public web forms & Meta Lead Ads ingestion",
      "CSV bulk import/export & custom fields",
      "Fee & admissions register",
      "7-day call recording retention",
    ],
    cta: "Choose Starter",
  },
  {
    id: "pro",
    name: "Growth AI",
    badge: "Most Popular",
    tagline: "Full automation, WhatsApp flows & Naume Bot AI intelligence.",
    userRange: "1 – 50 users",
    minUsers: 1,
    maxUsers: 50,
    dark: true,
    rates: { monthly: 999, quarterly: 849, yearly: 699 },
    strikeMonthly: 1040,
    features: [
      "Everything in Starter, plus:",
      "Naume Bot AI assistant with Hybrid RAG Knowledge Base",
      "Auto Whisper Speech-to-Text + AI call quality scoring",
      "WhatsApp Cloud inbox, media, broadcasts & drip flows",
      "Round-robin & campaign routing + 0–100 lead scoring",
      "Scheduled follow-up alerts & inactive lead nudges",
      "Google Calendar & Google Sheets two-way sync",
      "Meta Ads Manager insights, CAPI & autopilot rules",
      "45-day audio storage (or BYO R2 / Neon Storage)",
    ],
    cta: "Choose Growth AI",
  },
  {
    id: "enterprise",
    name: "Enterprise",
    tagline: "Dedicated infrastructure, SLA & high-volume worker queues.",
    userRange: "50+ users",
    minUsers: 50,
    maxUsers: null,
    rates: { monthly: 1199, quarterly: 999, yearly: 899 },
    strikeMonthly: null,
    features: [
      "Everything in Growth AI, plus:",
      "Dedicated VPS / isolated Neon Postgres & Redis workers",
      "Custom recording retention & encrypted automated backups",
      "Custom role permissions & tenant feature gating",
      "Priority onboarding & WhatsApp/Meta setup support",
      "99.9% uptime SLA & dedicated account engineer",
    ],
    cta: "Request Enterprise",
  },
  {
    id: "custom",
    name: "Custom",
    badge: "Tailored",
    tagline: "White-label branding, custom limits & bespoke CRM integrations.",
    userRange: "Flexible team",
    minUsers: 1,
    maxUsers: null,
    isCustom: true,
    rates: { monthly: null, quarterly: null, yearly: null },
    strikeMonthly: null,
    features: [
      "Everything in Enterprise, tailored for you:",
      "White-label domain, logo & custom color branding",
      "Custom Exotel / SIP / WhatsApp BSP integrations",
      "Self-hosted Whisper STT / custom AI model routing",
      "Dedicated onboarding engineer & custom contract",
    ],
    cta: "Contact Us",
  },
];

const COMPARE_ROWS: [string, string | boolean, string | boolean, string | boolean, string | boolean][] = [
  ["Per-user rate (Yearly)", "₹499/user/mo", "₹699/user/mo", "From ₹899/user/mo", "Custom"],
  ["Team size", "1–10 users", "1–50 users", "50+ users (Unlimited)", "Any / Multi-branch"],
  ["Leads, Pipeline & Duplicate Alerts", true, true, true, true],
  ["Android SIM Dialer & Recording Sync", true, true, true, true],
  ["Web Forms & Meta Lead Ads Sync", true, true, true, true],
  ["WhatsApp Cloud Inbox, Media & Flows", false, true, true, true],
  ["Naume Bot AI (RAG Knowledge Base)", false, true, true, true],
  ["Auto Whisper STT & AI Call Scoring", false, true, true, true],
  ["Round-Robin Routing & Lead Scoring", false, true, true, true],
  ["Google Calendar & Sheets Two-Way Sync", false, true, true, true],
  ["Meta Ads Autopilot & CAPI Events", false, true, true, true],
  ["Call Audio Retention", "7 days", "45 days / BYO R2", "Custom / Unlimited", "Custom / On-Prem"],
  ["Dedicated DB & White-Label", false, false, "Dedicated DB", true],
];

const CYCLE_META: Record<BillingCycle, { label: string; months: number; badge?: string }> = {
  monthly: { label: "Monthly", months: 1 },
  quarterly: { label: "Quarterly", months: 3, badge: "Save 15%" },
  yearly: { label: "Yearly", months: 12, badge: "Save 30%" },
};

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

export default function PricingPage() {
  const [cycle, setCycle] = useState<BillingCycle>("yearly");
  const [users, setUsers] = useState(10);
  const [selectedPlanId, setSelectedPlanId] = useState<Plan["id"]>("pro");
  const [modalPlan, setModalPlan] = useState<Plan | null>(null);
  const [form, setForm] = useState({ company: "", contact: "", email: "", details: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);

  const selectedPlan = useMemo(
    () => PLANS.find((p) => p.id === selectedPlanId) || PLANS[1],
    [selectedPlanId]
  );

  const calc = useMemo(() => {
    const rate = selectedPlan.rates[cycle] ?? 699;
    const months = CYCLE_META[cycle].months;
    const effectiveUsers = Math.max(selectedPlan.minUsers, users);
    const monthlySubtotal = rate * effectiveUsers;
    const periodSubtotal = monthlySubtotal * months;
    const gst = Math.round(periodSubtotal * 0.18);
    return {
      rate,
      months,
      effectiveUsers,
      monthlySubtotal,
      periodSubtotal,
      gst,
      total: periodSubtotal + gst,
      isCustom: !!selectedPlan.isCustom,
    };
  }, [selectedPlan, cycle, users]);

  const submitEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const targetPlan = modalPlan || selectedPlan;
      const r = await fetch("/api/public/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company: form.company,
          contact: form.contact,
          email: form.email,
          plan: targetPlan.isCustom ? "Custom Plan" : `${targetPlan.name} (${cycle})`,
          team_size: targetPlan.isCustom ? `${calc.effectiveUsers}+ users (Custom Quote)` : `${calc.effectiveUsers} users (${inr(calc.monthlySubtotal)}/mo + GST)`,
          details: form.details,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Could not submit enquiry");
      setSent(true);
    } catch (x: any) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] pb-16">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/login">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <Link href="/login" className="btn btn-ghost text-xs sm:text-sm">
              Sign In
            </Link>
            <button
              className="btn btn-brand text-xs sm:text-sm"
              onClick={() => {
                setSent(false);
                setModalPlan(selectedPlan);
              }}
            >
              Get Started <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-4 pt-10 sm:px-6">
        {/* Hero */}
        <section className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/25 bg-brand/10 px-3 py-1 text-xs font-bold text-brand">
            <Sparkles size={13} /> Transparent Per-User Monthly Pricing
          </span>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
            Simple seat pricing built for sales teams
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-muted sm:text-base">
            Calibrated to our real cloud &amp; AI infrastructure cost—pay only per active seat per month. Zero markup on your Exotel or Meta WhatsApp Business API bills.
          </p>

          {/* Billing Cycle Toggle */}
          <div className="mt-7 inline-flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-sm">
            {(Object.keys(CYCLE_META) as BillingCycle[]).map((c) => {
              const active = cycle === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCycle(c)}
                  className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all sm:text-sm ${
                    active ? "bg-zinc-950 text-white shadow-sm dark:bg-white dark:text-zinc-950" : "text-muted hover:text-foreground"
                  }`}
                >
                  {CYCLE_META[c].label}
                  {CYCLE_META[c].badge && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${active ? "bg-brand text-white" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"}`}>
                      {CYCLE_META[c].badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Interactive Per-User Calculator */}
        <section className="bento p-5 sm:p-7">
          <div className="grid items-center gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Calculator size={16} className="text-brand" /> Per-User Monthly Cost Calculator
              </div>

              <div className="flex flex-wrap gap-2">
                {PLANS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedPlanId(p.id);
                      if (users < p.minUsers) setUsers(p.minUsers);
                      if (p.maxUsers && users > p.maxUsers && p.id === "basic") setUsers(10);
                    }}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition-all ${
                      selectedPlanId === p.id
                        ? "border-brand bg-brand text-white shadow-sm"
                        : "border-border bg-subtle/60 text-foreground hover:border-brand/50"
                    }`}
                  >
                    {p.name} ({inr(p.rates[cycle] || 0)}/user)
                  </button>
                ))}
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Users size={14} /> Active CRM Users
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-ghost !h-7 !w-7 !justify-center !p-0"
                      onClick={() => setUsers((u) => Math.max(selectedPlan.minUsers, u - 1))}
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={selectedPlan.minUsers}
                      max={500}
                      value={calc.effectiveUsers}
                      onChange={(e) => setUsers(Math.max(1, Number(e.target.value) || 1))}
                      className="input !w-20 !py-1 text-center font-mono font-bold"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost !h-7 !w-7 !justify-center !p-0"
                      onClick={() => setUsers((u) => Math.min(500, u + 1))}
                    >
                      +
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={selectedPlan.minUsers}
                  max={100}
                  value={Math.min(100, calc.effectiveUsers)}
                  onChange={(e) => setUsers(Number(e.target.value))}
                  className="w-full accent-[#7B392D]"
                />
                <div className="mt-1 flex justify-between text-[11px] text-muted">
                  <span>{selectedPlan.minUsers} user{selectedPlan.minUsers > 1 ? "s" : ""}</span>
                  <span>25 users</span>
                  <span>50 users</span>
                  <span>100+ users</span>
                </div>
              </div>
            </div>

            <div className="texture-dark rounded-2xl p-5 text-white lg:col-span-5">
              <div className="flex items-center justify-between text-xs text-white/70">
                <span>{selectedPlan.isCustom ? "Custom Plan" : `${selectedPlan.name} · ${CYCLE_META[cycle].label}`}</span>
                <span>{selectedPlan.isCustom ? `${calc.effectiveUsers}+ seats · Tailored` : `${calc.effectiveUsers} seats × ${inr(calc.rate)}`}</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="font-mono text-3xl font-extrabold sm:text-4xl">
                  {selectedPlan.isCustom ? "Custom Quote" : inr(calc.monthlySubtotal)}
                </span>
                {!selectedPlan.isCustom && <span className="text-xs text-white/75">/ month (+ 18% GST)</span>}
              </div>
              {selectedPlan.isCustom ? (
                <p className="mt-3 text-xs leading-relaxed text-white/80">
                  Volume discounts, white-label domain, dedicated VPS / DB, and custom telephony/WhatsApp onboarding tailored to your workflow.
                </p>
              ) : (
                <div className="mt-4 space-y-1.5 border-t border-white/15 pt-3 text-xs text-white/80">
                  <div className="flex justify-between">
                    <span>{calc.months === 1 ? "Monthly" : calc.months === 3 ? "Quarterly (3 mos)" : "Annual (12 mos)"} subtotal</span>
                    <span className="font-mono font-semibold">{inr(calc.periodSubtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>GST (18%)</span>
                    <span className="font-mono font-semibold">{inr(calc.gst)}</span>
                  </div>
                  <div className="flex justify-between border-t border-white/15 pt-1.5 text-sm font-bold text-white">
                    <span>Total payable</span>
                    <span className="font-mono">{inr(calc.total)}</span>
                  </div>
                </div>
              )}
              <button
                type="button"
                className="btn mt-4 w-full justify-center bg-white text-zinc-950 hover:bg-zinc-200"
                onClick={() => {
                  setSent(false);
                  setModalPlan(selectedPlan);
                }}
              >
                {selectedPlan.isCustom ? "Contact Us for Custom Plan" : `Request ${selectedPlan.name} Workspace`} <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </section>

        {/* 4 Plan Cards */}
        <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((p) => {
            const rate = p.rates[cycle];
            const isSelected = selectedPlanId === p.id;
            return (
              <div
                key={p.id}
                onClick={() => setSelectedPlanId(p.id)}
                className={`relative flex cursor-pointer flex-col justify-between rounded-[24px] p-6 transition-all ${
                  p.dark
                    ? "texture-dark text-white ring-2 ring-brand/60"
                    : `bento bento-interactive ${isSelected ? "ring-2 ring-brand" : ""}`
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-extrabold">{p.name}</h2>
                    {p.badge ? (
                      <span className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-bold text-white">
                        {p.badge}
                      </span>
                    ) : (
                      <span className={`chip ${p.dark ? "bg-white/10 text-white border-white/20" : ""}`}>
                        {p.userRange}
                      </span>
                    )}
                  </div>
                  <p className={`mt-2 text-xs leading-relaxed ${p.dark ? "text-white/75" : "text-muted"}`}>
                    {p.tagline}
                  </p>

                  {p.isCustom ? (
                    <div className="mt-5">
                      <span className="font-mono text-3xl font-extrabold tracking-tight">Custom Pricing</span>
                      <p className="mt-1 text-[11px] text-muted">
                        Tailored seat count, integrations &amp; SLA
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="mt-5 flex items-baseline gap-2">
                        <span className="font-mono text-4xl font-extrabold tracking-tight">{inr(rate!)}</span>
                        <div className={`text-xs ${p.dark ? "text-white/75" : "text-muted"}`}>
                          <div>/ user / month</div>
                          {cycle === "yearly" && p.strikeMonthly && (
                            <span className="line-through opacity-70">{inr(p.strikeMonthly)}/mo</span>
                          )}
                        </div>
                      </div>
                      <p className={`mt-1 text-[11px] ${p.dark ? "text-white/65" : "text-muted"}`}>
                        {cycle === "yearly"
                          ? `Billed ${inr(rate! * 12)}/user/year + 18% GST`
                          : cycle === "quarterly"
                          ? `Billed ${inr(rate! * 3)}/user/quarter + 18% GST`
                          : "Billed monthly + 18% GST"}
                      </p>
                    </>
                  )}

                  <ul className="mt-6 space-y-2.5 text-xs">
                    {p.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check size={14} className={`mt-0.5 shrink-0 ${p.dark ? "text-emerald-400" : "text-emerald-600"}`} />
                        <span className={p.dark ? "text-white/90" : "text-foreground"}>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedPlanId(p.id);
                    if (users < p.minUsers) setUsers(p.minUsers);
                    setSent(false);
                    setModalPlan(p);
                  }}
                  className={`btn mt-6 w-full justify-center py-2.5 ${
                    p.dark ? "bg-white text-zinc-950 hover:bg-zinc-200" : "btn-brand"
                  }`}
                >
                  {p.cta}
                </button>
              </div>
            );
          })}
        </section>

        {/* Highlights strip */}
        <section className="grid gap-4 sm:grid-cols-3">
          {[
            [PhoneCall, "Android SIM Calling Built In", "Zero mandatory VoIP lock-in—use SIM calling, Exotel, or Chrome WebRTC."],
            [Bot, "Naume Bot + Whisper AI", "Upload FAQs/fees once; ground Naume Bot and WhatsApp AI replies automatically."],
            [MessageSquare, "WhatsApp Cloud API Ready", "Direct Meta Cloud API integration with no per-message platform markup."],
          ].map(([Icon, title, body]: any) => {
            const I2 = Icon;
            return (
              <div key={title} className="bento p-5">
                <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand/10 text-brand">
                  <I2 size={18} />
                </div>
                <h3 className="text-sm font-bold">{title}</h3>
                <p className="mt-1 text-xs text-muted">{body}</p>
              </div>
            );
          })}
        </section>

        {/* Feature Comparison Matrix */}
        <section className="bento overflow-hidden">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-base font-extrabold">Compare Plans</h2>
            <p className="text-xs text-muted">Exact capabilities enabled per workspace tier</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-subtle/60">
                  <th className="px-5 py-3 font-bold">Feature</th>
                  <th className="px-4 py-3 font-bold">Starter</th>
                  <th className="px-4 py-3 font-bold text-brand">Growth AI</th>
                  <th className="px-4 py-3 font-bold">Enterprise</th>
                  <th className="px-4 py-3 font-bold">Custom</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE_ROWS.map(([label, a, b, c, d]) => (
                  <tr key={String(label)} className="border-t border-border">
                    <td className="px-5 py-3 font-medium">{label}</td>
                    {[a, b, c, d].map((v, idx) => (
                      <td key={idx} className="px-4 py-3">
                        {typeof v === "boolean" ? (
                          v ? (
                            <Check size={15} className="text-emerald-600" />
                          ) : (
                            <Minus size={14} className="text-muted/50" />
                          )
                        ) : (
                          <span className="font-semibold">{v}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bento flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-extrabold">Need a Custom Plan for your visa agency or call center?</h2>
            <p className="mt-1 text-xs text-muted">
              Tell us your team size, custom branding, integrations, or on-prem requirements — our team will prepare a tailored quote.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-brand shrink-0 px-5"
            onClick={() => {
              const customPlan = PLANS.find((x) => x.id === "custom") || PLANS[3];
              setSelectedPlanId("custom");
              setSent(false);
              setModalPlan(customPlan);
            }}
          >
            Contact Us <ArrowRight size={14} />
          </button>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-emerald-600" />
            All prices exclude 18% GST · Per-tenant isolated PostgreSQL workspaces
          </span>
          <Link href="/login" className="font-semibold text-brand hover:underline">
            Already have a workspace? Sign in →
          </Link>
        </footer>
      </main>

      {/* Subscribe Enquiry Modal */}
      <Modal
        open={!!modalPlan}
        onClose={() => setModalPlan(null)}
        title={sent ? "Request Received" : `Start ${modalPlan?.name || ""} Plan`}
      >
        {sent ? (
          <div className="space-y-3 text-sm">
            <p className="font-semibold text-emerald-700 dark:text-emerald-300">
              Thanks! Your workspace enquiry for {calc.effectiveUsers} users ({inr(calc.monthlySubtotal)}/mo + GST) has been submitted.
            </p>
            <p className="text-xs text-muted">
              Our team will provision your workspace and send your login details shortly.
            </p>
            <button className="btn btn-brand" onClick={() => setModalPlan(null)}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submitEnquiry} className="space-y-3">
            <ErrorBox msg={err} />
            <div className="rounded-xl bg-subtle p-3 text-xs">
              <div className="flex justify-between font-bold">
                <span>{modalPlan?.isCustom ? "Custom Plan" : `${modalPlan?.name} (${CYCLE_META[cycle].label})`}</span>
                <span>{modalPlan?.isCustom ? `${calc.effectiveUsers}+ users · Custom Quote` : `${calc.effectiveUsers} users · ${inr(calc.monthlySubtotal)}/mo + GST`}</span>
              </div>
            </div>
            <Field label="Company / Institute Name *">
              <input
                className="input"
                required
                placeholder="Acme Admissions"
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Your Name & Phone">
                <input
                  className="input"
                  placeholder="Shahbaz · +91 98..."
                  value={form.contact}
                  onChange={(e) => setForm({ ...form, contact: e.target.value })}
                />
              </Field>
              <Field label="Work Email *">
                <input
                  className="input"
                  type="email"
                  required
                  placeholder="you@company.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Requirements (optional)">
              <textarea
                className="input min-h-[70px]"
                placeholder="WhatsApp Cloud API, Android SIM sync, Exotel, etc."
                value={form.details}
                onChange={(e) => setForm({ ...form, details: e.target.value })}
              />
            </Field>
            <button disabled={busy} className="btn btn-brand w-full justify-center py-2.5">
              {busy ? "Submitting…" : "Submit Workspace Request"}
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
}
