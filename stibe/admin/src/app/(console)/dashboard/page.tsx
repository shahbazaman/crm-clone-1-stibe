"use client";
import Link from "next/link";
import { Building2, Users, Target, IndianRupee, CheckCircle2, AlertCircle } from "lucide-react";
import { PageHeader, Kpi, Card, Table, Loading } from "@/components/ui";
import { useApi, fdate, inr } from "@/lib/api";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";

export default function D() {
  const { data: d } = useApi<any>("/dashboard");
  if (!d) return <Loading />;
  const totalT = Math.max(1, d.tenants || 0);

  return (
    <div className="space-y-4 pb-4">
      <PageHeader title="Dashboard" sub="Platform overview" />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/tenants" className="block h-full">
          <Kpi dark arrow idx={0} icon={<Building2 size={16} />} label="Total tenants" value={d.tenants} hint={`${d.active} active · ${d.trial} trial · ${d.suspended} suspended`} />
        </Link>
        <Link href="/users" className="block h-full">
          <Kpi arrow idx={1} icon={<Users size={16} />} iconClass="bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300" label="Total users" value={d.users} hint="Across all workspaces" />
        </Link>
        <Link href="/tenants" className="block h-full">
          <Kpi arrow idx={2} icon={<Target size={16} />} iconClass="bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300" label="Total leads" value={d.leads.toLocaleString()} hint="Active CRM records" />
        </Link>
        <Link href="/accounts" className="block h-full">
          <Kpi arrow idx={3} icon={<IndianRupee size={16} />} iconClass="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300" label="MRR (active)" value={inr(d.mrr)} hint={`${inr(d.pending_invoices)} pending invoices`} />
        </Link>
      </div>

      {/* Revenue Trend + Tenants by Status matching Admin Dashboard reference HTML */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card idx={1} title="Revenue Trend" className="lg:col-span-2">
          {d.revenue_trend?.length ? (
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={d.revenue_trend}>
                  <XAxis dataKey="m" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="revenue" fill="#7B392D" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-14 text-center text-sm text-muted">No revenue data yet</p>
          )}
        </Card>

        <Card idx={2} title="Tenants by Status">
          {d.statuses?.length ? (
            <div className="space-y-3">
              {d.statuses.map((s: any) => (
                <div key={s.status}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-semibold capitalize">{s.status}</span>
                    <span className="font-mono font-bold">{s.n}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-subtle">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(s.n * 100) / totalT}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-14 text-center text-sm text-muted">No tenants yet</p>
          )}
        </Card>
      </div>

      {/* Recent Onboardings + System Status */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card idx={3} title="Recent Onboardings">
          <div className="mb-2 flex justify-end">
            <Link href="/tenants" className="text-xs font-semibold text-brand hover:underline">
              View all →
            </Link>
          </div>
          <Table
            cols={["Company", "Plan", "Status", "Created"]}
            empty="No tenants yet — create the first one in Tenants."
            rows={d.recent.map((t: any) => [
              <Link key="l" className="font-semibold hover:underline" href={"/tenants/" + t.id}>{t.company_name}</Link>,
              t.plan,
              <span key="s" className="chip">{t.status}</span>,
              fdate(t.created_at),
            ])}
          />
        </Card>

        <Card idx={4} title="System Status">
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-border py-2.5">
              <span className="text-muted">Database (PostgreSQL)</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600">
                <CheckCircle2 size={15} /> Healthy ({d.system?.db_latency_ms ?? 1}ms)
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-muted">Redis</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-600">
                <AlertCircle size={15} /> {d.system?.redis === "configured" ? "Configured" : "Not configured"}
              </span>
            </div>
          </div>
          <div className="mt-4">
            <h4 className="mb-2 text-xs font-semibold uppercase text-muted">Recent Activity</h4>
            <Table
              cols={["When", "Action", "By"]}
              empty="No activity."
              rows={d.audit.slice(0, 5).map((a: any) => [fdate(a.created_at), a.action, a.user_name || "—"])}
            />
          </div>
        </Card>
      </div>

      {d.new_enquiries > 0 && (
        <Link href="/enquiries" className="btn btn-brand">
          {d.new_enquiries} new enquiries
        </Link>
      )}
    </div>
  );
}
