"use client";
import { Kanban, Users, IndianRupee, Percent, CheckCircle2, TrendingUp } from "lucide-react";
import { PageHeader, Card, Kpi, Table, Loading } from "@/components/ui";
import { useApi, inr } from "@/lib/api";
import { BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from "recharts";

const COLORS = ["#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#7B392D", "#06b6d4", "#ec4899"];

export default function Forecast() {
  const { data: d } = useApi<any>("/dashboards/forecast");
  if (!d) return <Loading />;

  const dayOfMonth = Math.max(1, new Date().getDate());
  const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const monthProj = Math.round(((d.mtd?.rev || 0) / dayOfMonth) * daysInMonth);
  const expAdm = Math.round(((d.mtd?.n || 0) / dayOfMonth) * daysInMonth);
  const nonEmptyStages = (d.stages || []).filter((s: any) => s.leads > 0);

  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="Forecast"
        sub="Open pipeline weighted by your own historical win rate (last 12 months)"
      />

      {/* Row 1: 4 Pipeline Forecast KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi dark idx={0} icon={<Kanban size={15} />} label="Open Pipeline" value={(d.openPipeline ?? 0).toLocaleString()} />
        <Kpi idx={1} icon={<Users size={15} />} iconClass="bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300" label="Weighted Admissions" value={d.weightedAdmissions} />
        <Kpi idx={2} icon={<IndianRupee size={15} />} iconClass="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300" label="Weighted Revenue" value={inr(d.weightedRevenue)} />
        <Kpi idx={3} icon={<Percent size={15} />} iconClass="bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300" label="Conversion Rate (12mo)" value={d.conversion12m + "%"} hint={`Avg admission ${inr(d.avgAdmission)}`} />
      </div>

      {/* Row 2: 4 MTD & Projection KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi idx={4} icon={<CheckCircle2 size={15} />} label="MTD Admissions" value={d.mtd?.n ?? 0} />
        <Kpi idx={5} icon={<IndianRupee size={15} />} label="MTD Revenue" value={inr(d.mtd?.rev ?? 0)} />
        <Kpi idx={6} icon={<TrendingUp size={15} />} label="Month-end Projection" value={inr(monthProj)} />
        <Kpi idx={7} icon={<Users size={15} />} label="Expected Admissions" value={expAdm} />
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card idx={1} title="Open Pipeline by Stage">
          {nonEmptyStages.length ? (
            <div className="h-64">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={nonEmptyStages} dataKey="leads" nameKey="label" innerRadius={52} outerRadius={84} paddingAngle={2}>
                    {nonEmptyStages.map((s: any, i: number) => (
                      <Cell key={s.slug} fill={s.color || COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-muted">No open leads in pipeline.</p>
          )}
        </Card>

        <Card idx={2} title="Weighted Revenue by Stage">
          {nonEmptyStages.length ? (
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={nonEmptyStages.slice(0, 8)}>
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="weighted_revenue" name="Weighted ₹" fill="#7B392D" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-muted">No open pipeline revenue forecast yet.</p>
          )}
        </Card>

        <Card idx={3} title="Won vs Lost Trend">
          {(d.wonLostTrend || []).length ? (
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={d.wonLostTrend}>
                  <XAxis dataKey="m" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="won" name="Won" fill="#16a34a" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="lost" name="Lost" fill="#ef4444" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-muted">Won/lost monthly history appears as leads close.</p>
          )}
        </Card>

        <Card idx={4} title="Revenue Trend (Admissions)">
          {d.trend.length ? (
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={d.trend}>
                  <XAxis dataKey="m" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="revenue" name="Revenue (₹)" fill="#7B392D" radius={[8, 8, 0, 0]} />
                  <Bar dataKey="admissions" name="Admissions" fill="#0a0a0b" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-12 text-center text-sm text-muted">Revenue history appears once admissions are recorded in Payments.</p>
          )}
        </Card>
      </div>

      <Card idx={4} title="Weighted Pipeline Breakdown">
        <Table
          cols={["Stage", "Leads", "Historical Win %", "Weighted Admissions", "Weighted Revenue"]}
          empty="No open leads."
          rows={d.stages.map((s: any) => [s.label, s.leads, s.win_pct + "%", s.weighted, inr(s.weighted_revenue)])}
        />
      </Card>
    </div>
  );
}
