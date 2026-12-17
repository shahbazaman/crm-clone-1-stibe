"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CSSProperties, useState } from "react";
import {
  Shield, Plus, Users, ArrowUpRight, ArrowRight, UserPlus, Kanban,
  Percent, Phone, Clock, TrendingUp, MessageSquare, BarChart3,
  SquareCheckBig, CalendarDays, AlertTriangle, Monitor, Trophy, ChevronRight
} from "lucide-react";
import { Kpi, RangeBar, rq, Loading, ErrorBox } from "@/components/ui";
import { useApi, inr, dur, SOURCE_LABEL } from "@/lib/api";
import AddLead from "@/components/AddLead";
import WeekProgressStrip from "@/components/WeekProgressStrip";

const SOURCE_COLORS = ["#2563eb", "#d97706", "#d97706", "#ea580c", "#16a34a", "#0d9488", "#7B392D", "#52525b"];
const AVATAR_COLORS = ["#047857", "#15803d", "#3f3f46", "#b45309", "#1d4ed8", "#7B392D"];

const initials = (name?: string) =>
  (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .map((x) => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

export default function Overview() {
  const router = useRouter();
  const [range, setRange] = useState("today");
  const [nl, setNl] = useState(false);
  const { data: d, error, loading, reload } = useApi<any>("/dashboards/overview?" + rq(range));
  const me = useApi<any>("/me");
  if (loading && !d) return <Loading />;
  if (!d) return <ErrorBox msg={error} />;

  const ads = d.ads;
  const u = me.data;
  const rangeLabel =
    range === "today" ? "Today" : range === "yesterday" ? "Yesterday" : range === "7d" ? "7 Days" : range === "month" ? "This Month" : range === "30d" ? "30 Days" : "Selected Period";

  const answerRate = d.calls.total ? Math.round((d.calls.connected * 100) / d.calls.total) : 0;
  const missedCalls = Math.max(0, (d.calls.total || 0) - (d.calls.connected || 0));

  const sourcesTotal = (d.sources || []).reduce((s: number, x: any) => s + (x.n || 0), 0);
  const topSource = d.sources?.[0]?.n || 0;

  const funnelTotal = (d.funnel || []).reduce((s: number, x: any) => s + (x.n || 0), 0);
  const closedPct = d.new_leads ? Math.min(100, Math.round((d.closed * 100) / d.new_leads)) : 0;
  const openPct = d.open_pipeline + d.closed > 0 ? Math.round((d.open_pipeline * 100) / (d.open_pipeline + d.closed)) : 0;
  const arcLen = 270.17;
  const closedDash = (arcLen * Math.min(100, Math.max(0, d.conversion || 0))) / 100;

  const top6Stages = [...(d.funnel || [])].slice(0, 6);
  const lb = d.leaderboard || [];
  const rc = d.recent_calls || [];

  return (
    <div className="space-y-4 pb-4">
      {/* Top Hero Stage */}
      <div className="bento animate-bento-reveal p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {u?.role && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-bold capitalize text-primary-fg">
                  <Shield size={11} />
                  {u.role.replace("_", " ")}
                </span>
              )}
              {u?.company_name && <span className="chip">{u.company_name}</span>}
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Hello, {(u?.name || "there").split(" ")[0]}
            </h1>
            <p className="mt-0.5 text-xs text-muted sm:text-sm">
              Leads, pipeline, calls, WhatsApp, tasks, and team performance
            </p>
          </div>

          {!ads.available && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-subtle/80 px-3 py-2 text-xs">
              <span className="font-medium text-muted">Balance</span>
              <span className="font-semibold">Unavailable</span>
              <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
                Needs permission
              </span>
              <Link href="/settings?p=Facebook / Meta" className="font-semibold text-brand hover:underline">
                Connect →
              </Link>
            </div>
          )}
        </div>

        <div className="mt-4">
          <RangeBar value={range} onChange={setRange} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-border bg-subtle p-1">
            <span className="rounded-full bg-primary px-3.5 py-1 text-xs font-bold text-primary-fg shadow-xs">
              Overview
            </span>
            <Link href="/sales-dashboard" className="rounded-full px-3.5 py-1 text-xs font-semibold text-muted transition-colors hover:text-foreground">
              Sales Funnel
            </Link>
            <Link href="/dashboard" className="rounded-full px-3.5 py-1 text-xs font-semibold text-muted transition-colors hover:text-foreground">
              Marketing &amp; Ads
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-primary" onClick={() => setNl(true)}>
              <Plus size={14} /> New Lead
            </button>
            <Link href="/leads?assigned=unassigned" className="btn btn-ghost">
              <Users size={14} />
              Unassigned Queue
              {d.unassigned > 0 && <span className="chip">{d.unassigned}</span>}
            </Link>
          </div>
        </div>
      </div>

      {/* 6 KPI Cards Row (exact 6 cards from screenshot with top-right arrow hover rotate-45 + black highlight) */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-6">
        <Link href="/leads" className="block h-full">
          <Kpi
            dark
            arrow
            idx={0}
            icon={<UserPlus size={16} />}
            label="New in Period"
            value={d.new_leads}
            pill={
              <span className="inline-flex items-center gap-1 rounded-full bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold text-white/90">
                ↗ {d.today_new} today
              </span>
            }
            hint={rangeLabel}
          />
        </Link>

        <Link href="/pipeline" className="block h-full">
          <Kpi
            arrow
            idx={1}
            icon={<Kanban size={16} />}
            iconClass="bg-blue-100 text-blue-600 ring-1 ring-blue-200/70 group-hover:bg-blue-600 group-hover:text-white group-hover:ring-blue-600 dark:bg-blue-950/70 dark:text-blue-300 dark:ring-blue-900"
            cardHoverClass="hover:!bg-blue-50/90 hover:!border-blue-400/80 dark:hover:!bg-blue-950/40 dark:hover:!border-blue-500/60"
            arrowHoverClass="group-hover:!border-blue-600 group-hover:!bg-blue-600 group-hover:!text-white"
            label="Open Pipeline"
            value={(d.open_pipeline ?? 0).toLocaleString()}
            pill={
              <span className="inline-flex items-center rounded-full bg-subtle px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                {d.new_enquiry} enquiry
              </span>
            }
            hint="Active deals in motion"
          />
        </Link>

        <Link href="/reports" className="block h-full">
          <Kpi
            arrow
            idx={2}
            icon={<Percent size={16} />}
            iconClass="bg-emerald-500 text-white ring-1 ring-emerald-500/40 group-hover:bg-emerald-600 group-hover:ring-emerald-600"
            cardHoverClass="hover:!bg-emerald-50/90 hover:!border-emerald-400/80 dark:hover:!bg-emerald-950/40 dark:hover:!border-emerald-500/60"
            arrowHoverClass="group-hover:!border-emerald-600 group-hover:!bg-emerald-600 group-hover:!text-white"
            label="Conversion"
            value={`${d.conversion}%`}
            pill={
              <span className="inline-flex items-center rounded-full bg-subtle px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                {d.closed} closed
              </span>
            }
            hint="Closed"
          />
        </Link>

        <Link href="/calls" className="block h-full">
          <Kpi
            arrow
            idx={3}
            icon={<Phone size={16} />}
            iconClass="bg-sky-100 text-sky-600 ring-1 ring-sky-200/70 group-hover:bg-sky-600 group-hover:text-white group-hover:ring-sky-600 dark:bg-sky-950/70 dark:text-sky-300 dark:ring-sky-900"
            cardHoverClass="hover:!bg-sky-50/90 hover:!border-sky-400/80 dark:hover:!bg-sky-950/40 dark:hover:!border-sky-500/60"
            arrowHoverClass="group-hover:!border-sky-600 group-hover:!bg-sky-600 group-hover:!text-white"
            label="Total Calls"
            value={d.calls.total}
            pill={
              <span className="inline-flex items-center rounded-full bg-subtle px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                {d.calls.connected} connected
              </span>
            }
            hint={rangeLabel}
          />
        </Link>

        <Link href="/calls" className="block h-full">
          <Kpi
            arrow
            idx={4}
            icon={<Clock size={16} />}
            iconClass="bg-amber-100 text-amber-600 ring-1 ring-amber-200/70 group-hover:bg-amber-500 group-hover:text-white group-hover:ring-amber-500 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-900"
            cardHoverClass="hover:!bg-amber-50/90 hover:!border-amber-400/80 dark:hover:!bg-amber-950/40 dark:hover:!border-amber-500/60"
            arrowHoverClass="group-hover:!border-amber-500 group-hover:!bg-amber-500 group-hover:!text-white"
            label="Talk Time"
            value={dur(d.calls.talk)}
            pill={
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                ↗ {d.calls.total ? `${answerRate}% answered` : "No calls"}
              </span>
            }
            hint="Connected duration"
          />
        </Link>

        <Link href="/fee-payments" className="block h-full">
          <Kpi
            arrow
            idx={5}
            icon={<TrendingUp size={16} />}
            iconClass="bg-teal-100 text-teal-600 ring-1 ring-teal-200/70 group-hover:bg-teal-600 group-hover:text-white group-hover:ring-teal-600 dark:bg-teal-950/70 dark:text-teal-300 dark:ring-teal-900"
            cardHoverClass="hover:!bg-teal-50/90 hover:!border-teal-400/80 dark:hover:!bg-teal-950/40 dark:hover:!border-teal-500/60"
            arrowHoverClass="group-hover:!border-teal-600 group-hover:!bg-teal-600 group-hover:!text-white"
            label="Revenue"
            value={inr(d.revenue)}
            pill={
              <span className="inline-flex items-center rounded-full bg-subtle px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                {d.closed} closed
              </span>
            }
            hint="Realized collections"
          />
        </Link>
      </div>

      {/* Middle 3-column bento row: Lead Sources + Conversion Attainment + Comms Desk */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Lead Sources Capsule Bar Chart */}
        <section
          style={{ "--stagger-idx": 1 } as CSSProperties}
          className="bento bento-interactive animate-bento-reveal flex flex-col justify-between p-5 sm:p-6 lg:col-span-5"
        >
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-bold tracking-tight">Lead Sources</h3>
              <p className="mt-0.5 text-xs text-muted">Acquisition channel breakdown across your workspace</p>
            </div>
            <span className="chip shrink-0 tabular-nums">{sourcesTotal.toLocaleString()} Total</span>
          </div>

          {d.sources?.length ? (
            <div className="relative flex h-44 items-end justify-between gap-2 px-1 pb-1 pt-8 sm:gap-3.5">
              {d.sources.slice(0, 6).map((s: any, i: number) => {
                const pct = topSource ? Math.max(16, Math.round((s.n * 90) / topSource)) : 18;
                const color = SOURCE_COLORS[i % SOURCE_COLORS.length];
                return (
                  <div key={s.source} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                    <div className="relative flex w-full max-w-[44px] flex-1 items-end justify-center">
                      {i === 0 && (
                        <div className="pointer-events-none absolute left-1/2 z-20 -translate-x-1/2" style={{ bottom: `calc(${pct}% + 8px)` }}>
                          <div className="animate-bento-callout relative whitespace-nowrap rounded-full bg-zinc-950 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-md tabular-nums dark:bg-white dark:text-zinc-950">
                            {s.n.toLocaleString()} top
                            <span className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-zinc-950 dark:bg-white" />
                          </div>
                        </div>
                      )}
                      <div
                        title={`${SOURCE_LABEL[s.source] || s.source}: ${s.n}`}
                        style={{ height: `${pct}%`, backgroundColor: color, "--bar-idx": i } as CSSProperties}
                        className="animate-bento-bar w-full rounded-full shadow-sm transition-opacity duration-200 hover:opacity-85"
                      />
                    </div>
                    <span className={`mt-2 max-w-full truncate text-[10.5px] sm:text-[11px] ${i === 0 ? "font-bold text-foreground" : "font-medium text-muted"}`}>
                      {SOURCE_LABEL[s.source] || s.source}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="py-14 text-center text-sm text-muted">No leads in this period.</p>
          )}

          <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs">
            <span className="text-muted">
              <b className="text-foreground">{d.sources?.length || 0}</b> active acquisition channels
            </span>
            <Link href="/leads" className="inline-flex items-center gap-0.5 font-bold hover:underline">
              All leads <ChevronRight size={14} />
            </Link>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <WeekProgressStrip
              scope="me"
              compact
              onSelectDay={(date) => router.push(`/reminders?day=${date}`)}
            />
          </div>
        </section>

        {/* Conversion Attainment Semicircle Gauge */}
        <section
          style={{ "--stagger-idx": 2 } as CSSProperties}
          className="bento bento-interactive animate-bento-reveal flex flex-col justify-between p-5 sm:p-6 lg:col-span-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-bold tracking-tight">Conversion Attainment</h3>
              <p className="mt-0.5 text-xs text-muted">Period conversion split ({rangeLabel})</p>
            </div>
            <Link href="/reports" className="inline-flex shrink-0 items-center gap-1 text-xs font-bold hover:underline">
              Reports <ArrowUpRight size={14} />
            </Link>
          </div>

          <div className="relative my-3 flex flex-col items-center justify-center">
            <svg viewBox="0 0 220 132" className="w-full max-w-[232px] overflow-visible" role="img" aria-label={`Conversion Attainment: ${d.conversion}% Closed`}>
              <defs>
                <pattern id="stibe-arc-hatch" width="7" height="7" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                  <rect width="7" height="7" className="fill-subtle" />
                  <line x1="0" y1="0" x2="0" y2="7" stroke="#a1a1aa" strokeWidth="2.4" />
                </pattern>
              </defs>
              <path
                d="M 24 114 A 86 86 0 0 1 196 114"
                fill="none"
                stroke="url(#stibe-arc-hatch)"
                strokeWidth="22"
                strokeLinecap="round"
              />
              {closedDash > 0 && (
                <path
                  d="M 24 114 A 86 86 0 0 1 196 114"
                  fill="none"
                  stroke="#16a34a"
                  strokeWidth="22"
                  strokeLinecap="round"
                  strokeDasharray={`${closedDash} ${arcLen}`}
                  style={{ transition: "stroke-dasharray 0.7s cubic-bezier(0.22,1,0.36,1)" }}
                />
              )}
            </svg>
            <div className="-mt-11 text-center">
              <p className="font-mono text-3xl font-extrabold tracking-tight sm:text-4xl">{d.conversion}%</p>
              <p className="text-xs font-medium text-muted">Closed</p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-5 border-t border-border pt-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-muted">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
              Closed <b className="text-foreground tabular-nums">{closedPct}%</b>
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-muted">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
              In Progress <b className="text-foreground tabular-nums">{openPct}%</b>
            </span>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <WeekProgressStrip
              scope="me"
              compact
              onSelectDay={(date) => router.push(`/reminders?day=${date}`)}
            />
          </div>
        </section>

        {/* Comms Desk Dark Hero Card */}
        <section
          style={{ "--stagger-idx": 3 } as CSSProperties}
          className="texture-dark animate-bento-reveal relative flex flex-col justify-between overflow-hidden rounded-[1.5rem] p-5 sm:p-6 lg:col-span-3"
        >
          <svg aria-hidden="true" viewBox="0 0 320 210" className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.26]" preserveAspectRatio="none" fill="none">
            <path d="M-30 170 C 50 98, 135 208, 225 122 C 275 74, 310 98, 350 62" stroke="#ffffff" strokeWidth="1.4" />
            <path d="M-30 190 C 60 118, 145 224, 235 142 C 285 94, 315 116, 350 86" stroke="#a1a1aa" strokeWidth="1.2" />
            <circle cx="272" cy="38" r="64" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="1.2" />
            <circle cx="272" cy="38" r="36" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1" />
          </svg>

          <div className="relative z-10">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-zinc-400">
              <span className="live-pulse h-2 w-2 rounded-full bg-emerald-400" />
              Comms Desk
            </span>
            <h3 className="mt-1 text-[16px] font-bold tracking-tight text-white">WhatsApp &amp; Calls</h3>
            <p className="my-3 font-mono text-3xl font-extrabold tracking-tight text-white tabular-nums sm:text-4xl">
              {d.whatsapp.unread}
            </p>
            <p className="text-xs leading-relaxed text-zinc-300">
              {d.whatsapp.unread_chats} unread chats · {d.whatsapp.conversations ?? 0} conversations · {missedCalls} missed calls
            </p>
          </div>

          <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2.5">
            <Link
              href="/messages"
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-zinc-950 shadow-md transition-all hover:bg-zinc-200 active:scale-95"
            >
              <MessageSquare size={15} />
              Open Inbox
            </Link>
            <Link
              href="/pipeline"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-all hover:bg-white/20 active:scale-95"
            >
              <Kanban size={15} />
              Pipeline
            </Link>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <WeekProgressStrip
              scope="me"
              compact
              onSelectDay={(date) => router.push(`/reminders?day=${date}`)}
            />
          </div>
        </section>
      </div>

      {/* 6 Quick Link Pills Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["/leads", "Leads", Users, "text-blue-600 bg-blue-100 ring-1 ring-blue-200/70 group-hover:bg-blue-600 group-hover:text-white group-hover:ring-blue-600 dark:bg-blue-950/70 dark:text-blue-300 dark:ring-blue-900", "hover:!bg-blue-50/85 hover:!border-blue-400/75 dark:hover:!bg-blue-950/35 dark:hover:!border-blue-500/50"],
          ["/messages", "Messages", MessageSquare, "text-emerald-600 bg-emerald-100 ring-1 ring-emerald-200/70 group-hover:bg-emerald-600 group-hover:text-white group-hover:ring-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-900", "hover:!bg-emerald-50/85 hover:!border-emerald-400/75 dark:hover:!bg-emerald-950/35 dark:hover:!border-emerald-500/50"],
          ["/pipeline", "Pipeline", Kanban, "text-amber-600 bg-amber-100 ring-1 ring-amber-200/70 group-hover:bg-amber-500 group-hover:text-white group-hover:ring-amber-500 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-900", "hover:!bg-amber-50/85 hover:!border-amber-400/75 dark:hover:!bg-amber-950/35 dark:hover:!border-amber-500/50"],
          ["/calls", "Calls", Phone, "text-sky-600 bg-sky-100 ring-1 ring-sky-200/70 group-hover:bg-sky-600 group-hover:text-white group-hover:ring-sky-600 dark:bg-sky-950/70 dark:text-sky-300 dark:ring-sky-900", "hover:!bg-sky-50/85 hover:!border-sky-400/75 dark:hover:!bg-sky-950/35 dark:hover:!border-sky-500/50"],
          ["/reminders", "Tasks", SquareCheckBig, "text-rose-600 bg-rose-100 ring-1 ring-rose-200/70 group-hover:bg-rose-600 group-hover:text-white group-hover:ring-rose-600 dark:bg-rose-950/70 dark:text-rose-300 dark:ring-rose-900", "hover:!bg-rose-50/85 hover:!border-rose-400/75 dark:hover:!bg-rose-950/35 dark:hover:!border-rose-500/50"],
          ["/reports", "Reports", BarChart3, "text-teal-600 bg-teal-100 ring-1 ring-teal-200/70 group-hover:bg-teal-600 group-hover:text-white group-hover:ring-teal-600 dark:bg-teal-950/70 dark:text-teal-300 dark:ring-teal-900", "hover:!bg-teal-50/85 hover:!border-teal-400/75 dark:hover:!bg-teal-950/35 dark:hover:!border-teal-500/50"],
        ].map(([href, label, Icon, cls, cardCls]: any) => {
          const I2 = Icon;
          return (
            <Link
              key={href}
              href={href}
              className={`bento bento-interactive group flex items-center justify-between gap-2 !rounded-2xl px-3.5 py-3 text-sm font-semibold ${cardCls}`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl transition-all duration-200 group-hover:scale-110 group-hover:shadow-sm ${cls}`}>
                  <I2 size={16} />
                </span>
                <span className="truncate">{label}</span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-muted/40 transition-all duration-150 group-hover:translate-x-0.5 group-hover:text-foreground" />
            </Link>
          );
        })}
      </div>

      {/* 2 Wide Attention Cards (Follow-ups Due & Overdue Tasks with arrow hover effect) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Link href="/reminders?type=follow_up" className="group block">
          <div className="bento bento-interactive flex h-full items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-subtle text-foreground">
                <CalendarDays size={18} />
              </div>
              <div className="min-w-0">
                <div className="font-mono text-2xl font-extrabold leading-none tabular-nums">{d.reminders.due_today}</div>
                <div className="mt-1 truncate text-xs font-bold">Follow-ups Due</div>
                <div className="truncate text-[11px] text-muted">Scheduled for today</div>
              </div>
            </div>
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-all duration-150 group-hover:border-primary group-hover:bg-primary group-hover:text-primary-fg">
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:rotate-45" />
            </span>
          </div>
        </Link>

        <Link href="/reminders?filter=overdue" className="group block">
          <div className="bento bento-interactive flex h-full items-center justify-between gap-3 border-amber-200/80 px-4 py-3.5 hover:border-amber-400 dark:border-amber-900/50">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                <AlertTriangle size={18} />
              </div>
              <div className="min-w-0">
                <div className="font-mono text-2xl font-extrabold leading-none text-amber-800 tabular-nums dark:text-amber-400">
                  {d.reminders.overdue}
                </div>
                <div className="mt-1 truncate text-xs font-bold">Overdue Tasks</div>
                <div className="truncate text-[11px] text-muted">Past deadline</div>
              </div>
            </div>
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-all duration-150 group-hover:border-primary group-hover:bg-primary group-hover:text-primary-fg">
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:rotate-45" />
            </span>
          </div>
        </Link>
      </div>

      {/* 3 Detail Bento Panels: Leads & Pipeline, Tasks & Reminders, Upcoming Meetings & WhatsApp */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Leads & Pipeline */}
        <section className="bento bento-interactive animate-bento-reveal flex flex-col justify-between p-5">
          <div>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[15px] font-bold">
                <span className="grid h-7 w-7 place-items-center rounded-xl bg-subtle text-foreground">
                  <Users size={15} />
                </span>
                Leads &amp; Pipeline
              </h2>
              <Link href="/leads" className="inline-flex items-center gap-1 text-xs font-bold hover:underline">
                Open <ArrowRight size={13} />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                [d.new_leads, "New in period", "/leads"],
                [(d.open_pipeline ?? 0).toLocaleString(), "Open pipeline", "/pipeline"],
                [d.closed, "Closed", "/leads"],
                [`${d.conversion}%`, "Conversion", "/reports"],
                [d.new_enquiry, "New enquiry", "/leads"],
                [inr(d.revenue), "Revenue", "/fee-payments"],
              ].map(([val, lbl, to]) => (
                <Link
                  key={String(lbl)}
                  href={String(to)}
                  className="block rounded-2xl border border-border/60 bg-subtle/75 p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-foreground/25 hover:bg-card hover:shadow-sm dark:hover:bg-zinc-800/90"
                >
                  <div className="font-mono text-xl font-extrabold tabular-nums text-foreground">{val}</div>
                  <div className="mt-0.5 text-xs text-muted">{lbl}</div>
                </Link>
              ))}
            </div>
          </div>

          <div className="mt-4 border-t border-border pt-3">
            <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-muted">
              <span>Pipeline Funnel</span>
              <Link href="/pipeline" className="inline-flex items-center gap-1 text-foreground normal-case hover:underline">
                Board <ArrowRight size={12} />
              </Link>
            </div>
            <div className="mb-3 flex h-2.5 w-full overflow-hidden rounded-full bg-subtle">
              {funnelTotal > 0 &&
                (d.funnel || [])
                  .filter((f: any) => f.n > 0)
                  .map((f: any) => (
                    <div
                      key={f.slug}
                      title={`${f.label}: ${f.n}`}
                      style={{ width: `${(f.n * 100) / funnelTotal}%`, backgroundColor: f.color }}
                      className="h-full"
                    />
                  ))}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {top6Stages.map((s: any) => (
                <Link
                  key={s.slug}
                  href={`/leads?stage=${encodeURIComponent(s.slug)}`}
                  className="block rounded-2xl border border-border/80 bg-card px-3 py-2.5 shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:border-foreground/30 hover:shadow-sm dark:bg-zinc-900/80 dark:hover:bg-zinc-800"
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-muted">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                    <span className="truncate font-medium">{s.label}</span>
                  </div>
                  <div className="mt-1 pl-4 font-mono text-sm font-extrabold tabular-nums text-foreground">{s.n}</div>
                </Link>
              ))}
            </div>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <WeekProgressStrip
              scope="me"
              compact
              onSelectDay={(date) => router.push(`/reminders?day=${date}`)}
            />
          </div>
        </section>

        {/* Tasks & Reminders */}
        <section className="bento bento-interactive animate-bento-reveal p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[15px] font-bold">
              <span className="grid h-7 w-7 place-items-center rounded-xl bg-subtle text-foreground">
                <SquareCheckBig size={15} />
              </span>
              Tasks &amp; Reminders
            </h2>
            <Link href="/reminders" className="inline-flex items-center gap-1 text-xs font-bold hover:underline">
              Open <ArrowRight size={13} />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              [d.reminders.pending ?? d.reminders.overdue + d.reminders.due_today, "Pending", "/reminders?status=pending"],
              [d.reminders.due_today, "Due today", "/reminders"],
              [d.reminders.overdue, "Overdue", "/reminders?filter=overdue"],
              [d.reminders.followups_today ?? d.reminders.due_today, "Follow-ups today", "/reminders?type=follow_up"],
            ].map(([val, lbl, to]) => (
              <Link
                key={String(lbl)}
                href={String(to)}
                className="block rounded-2xl border border-border/60 bg-subtle/75 p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-foreground/25 hover:bg-card hover:shadow-sm dark:hover:bg-zinc-800/90"
              >
                <div className="font-mono text-xl font-extrabold tabular-nums text-foreground">{val}</div>
                <div className="mt-0.5 text-xs text-muted">{lbl}</div>
              </Link>
            ))}
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <WeekProgressStrip
              scope="me"
              compact
              onSelectDay={(date) => router.push(`/reminders?day=${date}`)}
            />
          </div>
        </section>

        {/* Upcoming Meetings & WhatsApp */}
        <section className="bento bento-interactive animate-bento-reveal flex flex-col justify-between p-5">
          <div>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[15px] font-bold">
                <span className="grid h-7 w-7 place-items-center rounded-xl bg-subtle text-foreground">
                  <CalendarDays size={15} />
                </span>
                Upcoming Meetings &amp; WhatsApp
              </h2>
              <Link href="/calendar" className="inline-flex items-center gap-1 text-xs font-bold hover:underline">
                Open <ArrowRight size={13} />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                [d.reminders.meetings_7d ?? 0, "Meetings (7d)", "/calendar"],
                [d.whatsapp.inbound ?? 0, "WA Inbound", "/messages"],
                [d.whatsapp.outbound ?? 0, "WA Outbound", "/messages"],
                [d.whatsapp.conversations ?? 0, "Conversations", "/messages"],
              ].map(([val, lbl, to]) => (
                <Link
                  key={String(lbl)}
                  href={String(to)}
                  className="block rounded-2xl border border-border/60 bg-subtle/75 p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-foreground/25 hover:bg-card hover:shadow-sm dark:hover:bg-zinc-800/90"
                >
                  <div className="font-mono text-xl font-extrabold tabular-nums text-foreground">{val}</div>
                  <div className="mt-0.5 text-xs text-muted">{lbl}</div>
                </Link>
              ))}
            </div>
          </div>
          <p className="mt-4 text-xs text-muted">Open calendar or demos for full meeting details</p>
        </section>
      </div>

      {/* Team Work Activity Strip */}
      <Link
        href="/reports"
        className="bento bento-interactive group flex items-center justify-between gap-4 px-5 py-3.5"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary text-primary-fg">
            <Monitor size={18} />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold">Team Work Activity</div>
            <div className="mt-0.5 text-xs text-muted tabular-nums">
              {d.work_activity?.online ?? 0} online · {dur(d.work_activity?.active_sec ?? 0)} active in period
            </div>
          </div>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-muted transition-transform duration-150 group-hover:translate-x-1 group-hover:text-foreground" />
      </Link>

      {/* Team Performance Leaderboard */}
      <section className="bento animate-bento-reveal overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 text-[15px] font-bold">
              <Users size={16} />
              Team Performance Leaderboard
            </h3>
            {d.topPerformer && (
              <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-fg">
                Top: {d.topPerformer.full_name} ({d.topPerformer.won} won)
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-xs">
            <Link href="/team" className="font-semibold text-muted transition-colors hover:text-foreground">
              Manage Team
            </Link>
            <Link href="/reports" className="inline-flex items-center gap-1 font-bold hover:underline">
              Detailed Report <ArrowRight size={13} />
            </Link>
          </div>
        </div>
        <div className="space-y-1 p-3 sm:p-4">
          {lb.length ? (
            lb.map((m: any, idx: number) => (
              <Link
                key={m.id}
                href={`/leads?assigned=${m.id}`}
                className="flex items-center justify-between rounded-2xl px-3 py-2.5 transition-colors hover:bg-subtle"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-extrabold tabular-nums ${
                      idx === 0 ? "bg-primary text-primary-fg" : "bg-subtle text-muted"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span
                    style={{ backgroundColor: AVATAR_COLORS[idx % AVATAR_COLORS.length] }}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white"
                  >
                    {initials(m.full_name)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate text-sm font-bold">
                      <span className="truncate">{m.full_name}</span>
                      {idx === 0 && <Trophy size={13} className="shrink-0 text-amber-500" />}
                    </div>
                    <div className="text-xs capitalize text-muted">{m.role.replace("_", " ")}</div>
                  </div>
                </div>
                <div className="ml-2 shrink-0 text-right text-xs tabular-nums">
                  <div className="font-semibold">
                    {m.leads} leads · <b className="font-extrabold">{m.won} won</b>{" "}
                    <span className="font-normal text-muted">
                      ({m.leads ? Math.round((m.won * 100) / m.leads) : 0}%)
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    {m.calls} calls · {dur(m.talk_sec)} talk
                  </div>
                </div>
              </Link>
            ))
          ) : (
            <p className="py-6 text-center text-sm text-muted">No team members yet.</p>
          )}
        </div>
      </section>

      {/* Recently Connected Calls */}
      <section className="bento animate-bento-reveal overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
          <h3 className="flex items-center gap-2 text-[15px] font-bold">
            <Phone size={16} />
            Recently Connected Calls
          </h3>
          <Link href="/calls" className="inline-flex items-center gap-1 text-xs font-bold hover:underline">
            View all <ArrowRight size={13} />
          </Link>
        </div>
        <div className="space-y-1 p-3 sm:p-4">
          {rc.length ? (
            rc.map((c: any, idx: number) => (
              <Link
                key={c.lead_id || c.phone || idx}
                href={c.lead_id ? `/leads?lead=${c.lead_id}` : "/calls"}
                className="flex items-center justify-between rounded-2xl px-3 py-2 transition-colors hover:bg-subtle"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    style={{ backgroundColor: AVATAR_COLORS[idx % AVATAR_COLORS.length] }}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white"
                  >
                    {initials(c.lead_name || c.phone)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{c.lead_name || c.phone}</div>
                    <div className="font-mono text-xs text-muted tabular-nums">{c.phone}</div>
                  </div>
                </div>
                <div className="ml-2 shrink-0 text-right">
                  {c.stage && (
                    <span className="chip capitalize">{String(c.stage).replace(/_/g, " ")}</span>
                  )}
                  <div className="mt-0.5 text-[10.5px] text-muted tabular-nums">{c.calls_count} calls</div>
                </div>
              </Link>
            ))
          ) : (
            <p className="py-6 text-center text-sm text-muted">
              No connected calls yet. Connect Exotel in Settings to log calls.
            </p>
          )}
        </div>
      </section>

      <AddLead open={nl} onClose={() => setNl(false)} onDone={reload} />
    </div>
  );
}
