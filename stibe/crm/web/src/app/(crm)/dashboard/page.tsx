"use client";
import { useState } from "react";
import Link from "next/link";
import {
  Users, MessageSquare, CheckCircle2, Percent, UserPlus, Award, PhoneOff,
  IndianRupee, Trophy, CalendarDays, AlertTriangle, ArrowUpRight, ArrowRight,
  Target, BarChart3, Megaphone
} from "lucide-react";
import { Card, Kpi, RangeBar, rq, Table, Loading, ErrorBox } from "@/components/ui";
import { useApi, inr } from "@/lib/api";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, PieChart, Pie, Cell } from "recharts";

export default function Marketing() {
  const [range, setRange] = useState("today");
  const { data: d, error } = useApi<any>("/dashboards/marketing?" + rq(range));
  const ads = useApi<any>("/ads/summary?" + rq(range));
  const me = useApi<any>("/me");
  if (!d) return error ? <ErrorBox msg={error} /> : <Loading />;

  const s = d.summary || {};
  const rem = d.reminders || {};
  const a = ads.data;
  const lv = d.leads_vs_messages || { leads: 0, messages: 0 };
  const lvData = [
    { name: "Leads", value: lv.leads || 0, color: "#3b82f6" },
    { name: "Chats", value: lv.messages || 0, color: "#10b981" },
  ];

  return (
    <div className="space-y-5 pb-4">
      <div className="animate-bento-reveal flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            Welcome back, {(me.data?.name || "there").split(" ")[0]}
          </h1>
          <p className="mt-0.5 text-xs text-muted sm:text-sm">CRM Overview &amp; Monitoring Dashboard</p>
        </div>
        <RangeBar value={range} onChange={setRange} options={["today", "7d", "30d", "90d", "month", "all"]} />
      </div>

      {/* 9 Stat Cards matching reference Marketing HTML */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
        <Kpi dark idx={0} icon={<Users size={15} />} label="Total Leads" value={s.total_leads ?? 0} />
        <Kpi idx={1} icon={<MessageSquare size={15} />} iconClass="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300" label="WhatsApp Leads" value={s.whatsapp_leads ?? 0} />
        <Kpi idx={2} icon={<CheckCircle2 size={15} />} iconClass="bg-green-50 text-green-600 dark:bg-green-950/60 dark:text-green-300" label="Closed" value={s.closed ?? 0} />
        <Kpi idx={3} icon={<Percent size={15} />} iconClass="bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300" label="Conversion Rate" value={`${s.conversion_rate ?? 0}%`} />
        <Kpi idx={4} icon={<UserPlus size={15} />} iconClass="bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300" label="New Enquiry" value={s.new_enquiry ?? 0} />
        <Kpi idx={5} icon={<Award size={15} />} iconClass="bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300" label="Closed Today" value={s.closed_today ?? 0} />
        <Kpi idx={6} icon={<PhoneOff size={15} />} iconClass="bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300" label="Missed Calls" value={s.missed_calls ?? 0} />
        <Kpi idx={7} icon={<IndianRupee size={15} />} iconClass="bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300" label="Revenue" value={inr(s.revenue ?? 0)} />
        <Kpi idx={8} icon={<Trophy size={15} />} iconClass="bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100" label="Top Performer" value={<span className="text-base">{s.top_performer || "—"}</span>} />
      </div>

      {/* Follow-ups Due & Overdue Tasks */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Link href="/reminders?type=follow_up" className="group block">
          <div className="bento bento-interactive flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-subtle text-foreground">
                <CalendarDays size={18} />
              </div>
              <div className="min-w-0">
                <div className="font-mono text-2xl font-extrabold leading-none tabular-nums">{rem.due_today ?? 0}</div>
                <div className="mt-1 truncate text-xs font-bold">Follow-ups Due</div>
                <div className="truncate text-[11px] text-muted">Scheduled for today</div>
              </div>
            </div>
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-all duration-150 group-hover:border-zinc-950 group-hover:bg-zinc-950 group-hover:text-white dark:group-hover:border-white dark:group-hover:bg-white dark:group-hover:text-zinc-950">
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:rotate-45" />
            </span>
          </div>
        </Link>
        <Link href="/reminders?filter=overdue" className="group block">
          <div className="bento bento-interactive flex items-center justify-between gap-3 border-amber-200/80 px-4 py-3.5 hover:border-amber-400 dark:border-amber-900/50">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                <AlertTriangle size={18} />
              </div>
              <div className="min-w-0">
                <div className="font-mono text-2xl font-extrabold leading-none text-amber-800 tabular-nums dark:text-amber-400">{rem.overdue ?? 0}</div>
                <div className="mt-1 truncate text-xs font-bold">Overdue Tasks</div>
                <div className="truncate text-[11px] text-muted">Past deadline</div>
              </div>
            </div>
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-all duration-150 group-hover:border-zinc-950 group-hover:bg-zinc-950 group-hover:text-white dark:group-hover:border-white dark:group-hover:bg-white dark:group-hover:text-zinc-950">
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:rotate-45" />
            </span>
          </div>
        </Link>
      </div>

      {/* Ad Performance Section */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <Megaphone size={18} /> Ad Performance
          </h2>
          {!d.ads?.available && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="chip">Balance: Unavailable</span>
              <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 font-semibold text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
                Needs permission
              </span>
              <Link href="/settings?p=Facebook / Meta" className="font-semibold text-brand hover:underline">
                Connect Meta →
              </Link>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          <div className="bento bento-interactive p-3">
            <div className="font-mono text-base font-bold">{a?.connected ? inr(a.spend) : "₹0"}</div>
            <div className="text-[11px] text-muted">Total Spend</div>
          </div>
          <div className="bento bento-interactive p-3">
            <div className="font-mono text-base font-bold text-blue-600">{a?.connected ? a.leads : 0}</div>
            <div className="text-[11px] text-muted">Total Leads</div>
          </div>
          <div className="bento bento-interactive p-3">
            <div className="font-mono text-base font-bold text-emerald-600">{a?.connected ? a.messages : 0}</div>
            <div className="text-[11px] text-muted">Total Messages</div>
          </div>
          <div className="bento bento-interactive p-3">
            <div className="font-mono text-base font-bold">{a?.cpl ? inr(a.cpl) : "₹0"}</div>
            <div className="text-[11px] text-muted">Avg CPL</div>
          </div>
          <div className="bento bento-interactive p-3">
            <div className="font-mono text-base font-bold">{a?.cpm ? inr(a.cpm) : "₹0"}</div>
            <div className="text-[11px] text-muted">Avg CPM</div>
          </div>
          <div className="bento bento-interactive p-3">
            <div className="font-mono text-base font-bold">{a?.activeCampaigns ?? 0}</div>
            <div className="text-[11px] text-muted">Active Campaigns</div>
          </div>
          <Link href="/leads?tab=routed" className="bento bento-interactive block p-3 hover:border-brand/50">
            <div className="font-mono text-base font-bold text-orange-600">{s.routed_leads ?? 0}</div>
            <div className="text-[11px] text-muted">Routed Leads</div>
          </Link>
        </div>

        <Link
          href="/ads"
          className="bento bento-interactive group flex items-center justify-between gap-3 p-4"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
              <Target size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold group-hover:text-brand transition-colors">Open Ads Manager</h3>
              <p className="truncate text-xs text-muted">Manage campaigns, ad sets, and ads — pause, resume, and preview creatives</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-foreground" />
        </Link>
      </div>

      {/* Bottom 3 Charts */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card idx={1} title="Leads & Chats Trend">
          <div className="h-52">
            <ResponsiveContainer>
              <LineChart data={(d.trend || []).map((t: any) => ({ ...t, day: String(t.day).slice(5, 10) }))}>
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Line dataKey="leads" name="Leads" stroke="#3b82f6" strokeWidth={2} dot={false} />
                <Line dataKey="chats" name="Chats" stroke="#f59e0b" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card idx={2} title="Leads vs Messages">
          {lv.leads + lv.messages > 0 ? (
            <div className="h-52">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={lvData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={74} paddingAngle={3}>
                    {lvData.map((e) => (
                      <Cell key={e.name} fill={e.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-52 items-center justify-center text-sm text-muted">No leads or messages yet</div>
          )}
        </Card>

        <Card idx={3} title="Leads by Campaign">
          {d.campaigns?.length ? (
            <Table cols={["Campaign", "Leads"]} empty="No campaign data." rows={d.campaigns.map((c: any) => [c.campaign, c.leads])} />
          ) : (
            <div className="flex h-52 items-center justify-center gap-2 text-sm text-muted">
              <BarChart3 size={16} /> No campaign data yet
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
