"use client";
import { useState } from "react";
import Link from "next/link";
import {
  Flame, Clock, AlertTriangle, MessageSquare, Users, Phone, CheckCircle2,
  IndianRupee, TrendingUp, Target, BarChart3
} from "lucide-react";
import { Kpi, Card, RangeBar, rq, Loading, ErrorBox } from "@/components/ui";
import { useApi, inr, ago, SOURCE_LABEL } from "@/lib/api";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from "recharts";

const Delta = ({ a, b }: { a: number; b: number }) => {
  const pct = b ? Math.round(((a - b) / b) * 100) : a > 0 ? 100 : 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${pct > 0 ? "text-emerald-600" : pct < 0 ? "text-red-500" : "text-muted"}`}>
      {pct > 0 ? `+${pct}%` : `${pct}%`} <span className="font-normal text-muted">vs prior</span>
    </span>
  );
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SLOTS = ["09-12", "12-16", "16-20"];

export default function Sales() {
  const [range, setRange] = useState("30d");
  const { data: d, error } = useApi<any>("/dashboards/sales?" + rq(range));
  const ads = useApi<any>("/ads/summary?" + rq(range));
  if (!d) return error ? <ErrorBox msg={error} /> : <Loading />;

  const { cur, prev, alerts, funnel, velocity, forecast_mtd } = d;
  const a = ads.data;
  const spend = a?.connected ? a.spend || 0 : 0;
  const roas = spend ? +(cur.revenue / spend).toFixed(1) : 0;
  const avgCpl = a?.cpl ? inr(a.cpl) : "—";

  const steps = [
    ["Created", funnel.created],
    ["Contacted", funnel.contacted],
    ["Demo", funnel.demo],
    ["Converted", funnel.converted],
  ];

  const totalAlerts = Math.max(1, alerts.total || 0);
  const totalAging = Math.max(1, (d.aging?.d0_2 || 0) + (d.aging?.d3_7 || 0) + (d.aging?.d8_14 || 0) + (d.aging?.d15_plus || 0));
  const totalChannels = Math.max(1, (d.channels || []).reduce((s: number, c: any) => s + c.leads, 0));
  const maxLifecycle = Math.max(1, ...(d.lifecycle || []).map((x: any) => x.n || 0));

  const hmCell = (dow: number, slot: string) => {
    const f = (d.heatmap || []).find((x: any) => x.dow === dow && x.slot === slot);
    if (!f || !f.total) return { label: "—", pct: 0, title: "0/0 calls · 0%", cls: "bg-subtle text-muted" };
    const pct = Math.round((f.connected * 100) / f.total);
    const cls =
      pct >= 70
        ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
        : pct >= 30
        ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
        : "bg-red-500/15 text-red-700 dark:text-red-300";
    return { label: `${pct}%`, pct, title: `${f.connected}/${f.total} calls · ${pct}%`, cls };
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="animate-bento-reveal flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight">Sales Analytics</h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
              <span className="live-pulse h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Live
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted">Period-over-period comparison enabled</p>
        </div>
        <RangeBar value={range} onChange={setRange} options={["today", "yesterday", "7d", "30d", "month", "90d"]} />
      </div>

      {/* 8 Top KPI Stat Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
        <Kpi dark idx={0} icon={<Target size={14} />} label="Total Spend" value={inr(spend)} pill={<Delta a={spend} b={0} />} />
        <Link href="/leads" className="block"><Kpi arrow idx={1} icon={<Users size={14} />} iconClass="bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300" label="Total Leads" value={cur.leads} pill={<Delta a={cur.leads} b={prev.leads} />} /></Link>
        <Link href="/messages" className="block"><Kpi arrow idx={2} icon={<MessageSquare size={14} />} iconClass="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300" label="Total Chats" value={cur.chats} pill={<Delta a={cur.chats} b={prev.chats} />} /></Link>
        <Link href="/calls" className="block"><Kpi arrow idx={3} icon={<Phone size={14} />} iconClass="bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300" label="Total Calls" value={cur.calls} pill={<Delta a={cur.calls} b={prev.calls} />} /></Link>
        <Link href="/fee-payments" className="block"><Kpi arrow idx={4} icon={<CheckCircle2 size={14} />} iconClass="bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300" label="Admissions" value={cur.admissions} pill={<Delta a={cur.admissions} b={prev.admissions} />} /></Link>
        <Link href="/fee-payments" className="block"><Kpi arrow idx={5} icon={<IndianRupee size={14} />} iconClass="bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300" label="Revenue" value={inr(cur.revenue)} pill={<Delta a={cur.revenue} b={prev.revenue} />} /></Link>
        <Kpi idx={6} icon={<TrendingUp size={14} />} label="ROAS" value={`${roas}x`} pill={<Delta a={roas} b={0} />} />
        <Kpi idx={7} icon={<BarChart3 size={14} />} label="Avg CPL" value={avgCpl} pill={<Delta a={0} b={0} />} />
      </div>

      {/* Row 2: Exception Alerts + Conversion Funnel + Response Velocity + Forecast MTD */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Card idx={1} title={`Exception Alerts (${alerts.total} items)`} className="lg:col-span-3">
          <div className="grid grid-cols-2 gap-2">
            {[
              ["Hot leads", alerts.hot, "border-red-500/25 bg-red-500/[0.07] text-red-700 dark:text-red-300", "bg-red-500", Flame],
              ["Overdue follow-ups", alerts.overdue, "border-amber-500/25 bg-amber-500/[0.07] text-amber-700 dark:text-amber-300", "bg-amber-500", AlertTriangle],
              ["Inactive 72h+", alerts.inactive, "border-orange-500/25 bg-orange-500/[0.07] text-orange-700 dark:text-orange-300", "bg-orange-500", Clock],
              ["WA unanswered", alerts.waUnanswered, "border-border bg-subtle text-foreground", "bg-zinc-900 dark:bg-white", MessageSquare],
            ].map(([lbl, val, cls, barCls, Icon]: any) => {
              const pct = alerts.total ? Math.round((val * 100) / totalAlerts) : 0;
              const I2 = Icon;
              return (
                <div key={lbl} className={`rounded-xl border p-2.5 ${cls} ${!val ? "opacity-60" : ""}`}>
                  <div className="flex items-center gap-1.5">
                    <I2 size={14} className="shrink-0" />
                    <span className="truncate text-[11px] font-medium">{lbl}</span>
                  </div>
                  <p className="mt-1.5 font-mono text-xl font-bold tabular-nums">{val}</p>
                  <div className="mt-1 flex items-center gap-1.5">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-foreground/10">
                      <div className={`h-full rounded-full ${barCls}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-[9px] tabular-nums">{pct}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card idx={2} title="Conversion Funnel" className="lg:col-span-4">
          <div className="space-y-2.5">
            {steps.map(([l, n]: any) => (
              <div key={l}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium">{l}</span>
                  <b className="font-mono">{n}</b>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-subtle">
                  <div
                    className="h-full rounded-full bg-brand transition-all duration-500"
                    style={{ width: `${funnel.created ? (100 * n) / funnel.created : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card idx={3} title="Response Velocity" className="lg:col-span-2">
          <div className="py-2 text-center">
            <p className="font-mono text-3xl font-extrabold tabular-nums">
              {velocity?.avg_min !== null && velocity?.avg_min !== undefined ? velocity.avg_min : "—"}
            </p>
            <p className="text-xs text-muted">avg minutes (created → first contact)</p>
          </div>
          {velocity?.fastest && (
            <p className="mt-2 truncate text-xs text-emerald-600">
              Fastest: {velocity.fastest.full_name} ({Math.round(velocity.fastest.avg_min)}m)
            </p>
          )}
          {velocity?.slowest && (
            <p className="truncate text-xs text-red-500">
              Slowest: {velocity.slowest.full_name} ({Math.round(velocity.slowest.avg_min)}m)
            </p>
          )}
        </Card>

        <Card idx={4} title="Forecast (MTD)" className="lg:col-span-3">
          <div className="grid grid-cols-3 gap-2 py-2 text-center">
            <div>
              <p className="font-mono text-lg font-bold tabular-nums">{forecast_mtd?.admissions ?? 0}</p>
              <p className="text-[10px] text-muted">Admissions</p>
            </div>
            <div>
              <p className="font-mono text-lg font-bold text-brand tabular-nums">{inr(forecast_mtd?.revenue ?? 0)}</p>
              <p className="text-[10px] text-muted">Revenue</p>
            </div>
            <div>
              <p className="font-mono text-lg font-bold tabular-nums">
                {cur.leads ? Math.round((cur.admissions * 100) / cur.leads) : 0}%
              </p>
              <p className="text-[10px] text-muted">Conv rate</p>
            </div>
          </div>
          <Link href="/forecast" className="btn btn-ghost mt-2 w-full justify-center text-xs">
            Open Full Forecast →
          </Link>
        </Card>
      </div>

      {/* Row 3: Volume Trend + Outcome Trend */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card idx={2} title="Volume Trend (Leads · Chats · Calls)">
          <div className="h-48">
            <ResponsiveContainer>
              <LineChart data={(d.trend || []).map((t: any) => ({ ...t, day: String(t.day).slice(5, 10) }))}>
                <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Legend />
                <Line dataKey="leads" stroke="#0a0a0b" strokeWidth={2} dot={false} />
                <Line dataKey="chats" stroke="#52525b" strokeWidth={2} dot={false} />
                <Line dataKey="calls" stroke="#a1a1aa" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card idx={3} title="Outcome Trend (Conversions · Revenue)">
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={(d.trend || []).map((t: any) => ({ ...t, day: String(t.day).slice(5, 10) }))}>
                <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="conversions" name="Conversions" fill="#7B392D" radius={[6, 6, 0, 0]} />
                <Bar dataKey="revenue" name="Revenue" fill="#3f3f46" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Row 4: Channel Attribution + Lifecycle Status */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Card idx={2} title="Channel Attribution" className="lg:col-span-7">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-[10px] uppercase text-muted">
                  <th className="py-1.5">Lead Source</th>
                  <th className="py-1.5 text-right">Leads</th>
                  <th className="py-1.5 text-right">% Share</th>
                  <th className="py-1.5 text-right">Chats</th>
                  <th className="py-1.5 text-right">Conv.</th>
                  <th className="py-1.5 text-right">Conv %</th>
                </tr>
              </thead>
              <tbody>
                {(d.channels || []).length ? (
                  d.channels.map((c: any) => (
                    <tr key={c.source} className="border-b border-border/40 hover:bg-subtle/60">
                      <td className="py-1.5 font-medium">{SOURCE_LABEL[c.source] || c.source}</td>
                      <td className="py-1.5 text-right font-mono">{c.leads}</td>
                      <td className="py-1.5 text-right font-mono">{Math.round((c.leads * 100) / totalChannels)}%</td>
                      <td className="py-1.5 text-right font-mono">{c.chats}</td>
                      <td className="py-1.5 text-right font-mono">{c.conv}</td>
                      <td className="py-1.5 text-right font-mono">{c.leads ? ((c.conv * 100) / c.leads).toFixed(1) : "0"}%</td>
                    </tr>
                  ))
                ) : (
                  <tr><td colSpan={6} className="py-6 text-center text-muted">No lead source data in this period.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card idx={3} title="Lifecycle Status" className="lg:col-span-5">
          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {(d.lifecycle || []).map((s: any) => (
              <div key={s.slug} className="flex items-center gap-2 text-xs">
                <span className="w-28 truncate text-muted">{s.label}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-subtle">
                  <div className="h-full rounded-full" style={{ width: `${(s.n * 100) / maxLifecycle}%`, backgroundColor: s.color }} />
                </div>
                <span className="w-8 text-right font-mono font-semibold">{s.n}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Row 5: Counselor Leaderboard + Call Heatmap (IST) + Lead Aging */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Card idx={2} title="Counselor Leaderboard" className="lg:col-span-5">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-[10px] uppercase text-muted">
                  <th className="py-1.5">Counselor</th>
                  <th className="py-1.5 text-right">Leads</th>
                  <th className="py-1.5 text-right">Chats</th>
                  <th className="py-1.5 text-right">Conv.</th>
                  <th className="py-1.5 text-right">Revenue</th>
                  <th className="py-1.5 text-right">Conv%</th>
                  <th className="py-1.5 text-right">Score</th>
                </tr>
              </thead>
              <tbody>
                {(d.counselors || []).length ? (
                  d.counselors.map((c: any) => (
                    <tr key={c.id} className="border-b border-border/40 hover:bg-subtle/60">
                      <td className="max-w-[110px] truncate py-1.5 font-medium">{c.full_name}</td>
                      <td className="py-1.5 text-right font-mono">{c.leads}</td>
                      <td className="py-1.5 text-right font-mono">{c.chats}</td>
                      <td className="py-1.5 text-right font-mono">{c.conv}</td>
                      <td className="py-1.5 text-right font-mono">{inr(c.revenue)}</td>
                      <td className="py-1.5 text-right font-mono">{c.conv_pct}%</td>
                      <td className="py-1.5 text-right font-mono font-bold text-brand">{c.score}</td>
                    </tr>
                  ))
                ) : (
                  <tr><td colSpan={7} className="py-6 text-center text-muted">No counselors yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card idx={3} title="Call Heatmap (IST)" className="lg:col-span-4">
          <table className="w-full text-[10px]">
            <thead>
              <tr className="text-muted">
                <th className="w-8" />
                {SLOTS.map((s) => <th key={s} className="py-1 text-center font-medium">{s}</th>)}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day, dow) => (
                <tr key={day}>
                  <td className="py-0.5 font-medium text-muted">{day}</td>
                  {SLOTS.map((slot) => {
                    const cell = hmCell(dow, slot);
                    return (
                      <td key={slot} className="p-0.5">
                        <div title={cell.title} className={`rounded py-1.5 text-center font-mono font-medium ${cell.cls}`}>
                          {cell.label}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card idx={4} title="Lead Aging" className="lg:col-span-3">
          <div className="space-y-2.5 text-xs">
            {[
              ["0–2 days", d.aging?.d0_2 || 0, "bg-emerald-500"],
              ["3–7 days", d.aging?.d3_7 || 0, "bg-amber-500"],
              ["8–14 days", d.aging?.d8_14 || 0, "bg-orange-500"],
              ["15+ days", d.aging?.d15_plus || 0, "bg-red-500"],
            ].map(([lbl, n, cls]: any) => {
              const pct = Math.round((n * 100) / totalAging);
              return (
                <div key={lbl} className="flex items-center gap-2">
                  <span className="w-16 text-muted">{lbl}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-subtle">
                    <div className={`h-full rounded-full ${cls}`} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-7 text-right font-mono font-medium">{n}</span>
                  <span className="w-9 text-right font-mono text-[10px] text-muted">{pct}%</span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Row 6: Call Outcomes + WhatsApp + Campaign ROI */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Card idx={2} title="Call Outcomes">
          {(d.call_outcomes || []).length ? (
            <div className="h-36">
              <ResponsiveContainer>
                <BarChart data={d.call_outcomes}>
                  <XAxis dataKey="outcome" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="n" fill="#7B392D" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-10 text-center text-xs text-muted">No call logs in this period.</p>
          )}
        </Card>

        <Card idx={3} title="WhatsApp (10 min SLA)">
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl border border-border/60 bg-subtle/60 p-2.5">
              <p className="font-mono text-base font-bold">{d.wa_stats?.total_chats ?? 0}</p>
              <p className="text-[10px] text-muted">Total Chats</p>
            </div>
            <div className="rounded-xl border border-border/60 bg-subtle/60 p-2.5">
              <p className="font-mono text-base font-bold">{d.wa_stats?.unread ?? 0}</p>
              <p className="text-[10px] text-muted">Unread</p>
            </div>
            <div className="col-span-2 rounded-xl border border-border/60 bg-subtle/60 p-2.5">
              <p className="font-mono text-base font-bold">{d.wa_stats?.chat_to_conv_pct ?? 0}%</p>
              <p className="text-[10px] text-muted">Chat → Conversion %</p>
            </div>
          </div>
        </Card>

        <Card idx={4} title="Campaign ROI">
          {spend > 0 ? (
            <div className="py-4 text-center">
              <p className="font-mono text-2xl font-bold text-emerald-600">{Math.round(((cur.revenue - spend) * 100) / spend)}%</p>
              <p className="text-xs text-muted">Net ROI ({inr(cur.revenue)} rev / {inr(spend)} spend)</p>
            </div>
          ) : (
            <p className="py-10 text-center text-xs text-muted">No ad spend in this period</p>
          )}
        </Card>
      </div>

      {/* Live Inquiries Table */}
      <Card idx={3} title="Live Inquiries — Recent records">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-left text-[10px] uppercase text-muted">
                <th className="py-1.5">Consumer</th>
                <th className="py-1.5">Channel</th>
                <th className="py-1.5">Owner</th>
                <th className="py-1.5">Ingested</th>
                <th className="py-1.5">Status</th>
              </tr>
            </thead>
            <tbody>
              {(d.live_inquiries || []).length ? (
                d.live_inquiries.map((l: any) => (
                  <tr key={l.id} className="border-b border-border/40 hover:bg-subtle/60">
                    <td className="py-1.5 font-medium">
                      <Link href={`/leads?lead=${l.id}`} className="text-brand hover:underline">
                        {l.name || l.phone || "Unnamed"}
                      </Link>
                    </td>
                    <td className="py-1.5">{SOURCE_LABEL[l.source] || l.source}</td>
                    <td className="py-1.5">{l.owner || "Unassigned"}</td>
                    <td className="py-1.5 text-muted">{ago(l.created_at)}</td>
                    <td className="py-1.5"><span className="chip">{l.stage}</span></td>
                  </tr>
                ))
              ) : (
                <tr><td colSpan={5} className="py-6 text-center text-muted">No recent inquiries yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
