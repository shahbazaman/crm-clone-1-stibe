"use client";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from "recharts";
import ChartShell from "./charts/ChartShell";

const COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f97316",
  "#6366f1",
];

const TOOLTIP_STYLE = {
  backgroundColor: "var(--card)",
  borderColor: "var(--border)",
  borderRadius: "0.75rem",
  color: "var(--foreground)",
  fontSize: "12px",
};

export function ForecastPipelinePie({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="forecast-pipeline-pie"
      data={data}
      xKey="label"
      xLabel="Stage"
      series={[{ key: "leads", label: "Leads", color: "var(--chart-1)" }]}
      disabledModes={{
        dot: "Pie view only (use Table icon for values)",
        bar3d: "Pie view only (use Table icon for values)",
      }}
    >
      {() => {
        const total = data.reduce((s, d) => s + (Number(d.leads) || 0), 0);
        if (!total) {
          return <p className="py-16 text-center text-sm text-muted">No leads recorded in this period.</p>;
        }
        return (
          <div className="h-64">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={data} dataKey="leads" nameKey="label" innerRadius={52} outerRadius={84} paddingAngle={2}>
                  {data.map((s: any, i: number) => (
                    <Cell key={s.slug || i} fill={s.color || COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        );
      }}
    </ChartShell>
  );
}

export function ForecastRevenueBar({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="forecast-revenue-bar"
      data={data}
      xKey="label"
      xLabel="Stage"
      badge="Weighted projection"
      height={240}
      series={[{ key: "weighted_revenue", label: "Weighted ₹", color: "var(--chart-1)", isProjected: true }]}
    >
      {() => (
        <div className="h-64">
          <ResponsiveContainer>
            <BarChart data={data}>
              <XAxis dataKey="label" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Bar
                dataKey="weighted_revenue"
                name="Weighted ₹"
                fillOpacity={0.82}
                stroke="var(--chart-1)"
                strokeWidth={1.25}
                strokeDasharray="4 3"
                radius={[8, 8, 0, 0]}
              >
                {data.map((s: any, i: number) => (
                  <Cell key={s.slug || i} fill={s.color || COLORS[i % COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}

export function ForecastWonLostBar({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="forecast-won-lost-bar"
      data={data}
      xKey="m"
      xLabel="Month"
      height={240}
      series={[
        { key: "won", label: "Won", color: "var(--chart-3)" },
        { key: "lost", label: "Lost", color: "#ef4444" },
      ]}
    >
      {() => (
        <div className="h-64">
          <ResponsiveContainer>
            <BarChart data={data}>
              <XAxis dataKey="m" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              <Bar dataKey="won" name="Won" fill="var(--chart-3)" radius={[6, 6, 0, 0]} />
              <Bar dataKey="lost" name="Lost" fill="#ef4444" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}

export function ForecastAdmissionsBar({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="forecast-admissions-bar"
      data={data}
      xKey="m"
      xLabel="Month"
      series={[
        { key: "revenue", label: "Revenue (₹)", color: "#3b82f6" },
        { key: "admissions", label: "Admissions", color: "#10b981" },
      ]}
      disabledModes={{
        dot: "Mixed ₹ & count scale kept in Standard view",
        bar3d: "Mixed ₹ & count scale kept in Standard view",
      }}
    >
      {() => (
        <div className="h-64">
          <ResponsiveContainer>
            <BarChart data={data}>
              <XAxis dataKey="m" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              <Bar dataKey="revenue" name="Revenue (₹)" fill="#3b82f6" radius={[8, 8, 0, 0]} />
              <Bar dataKey="admissions" name="Admissions" fill="#10b981" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}

export function MarketingTrendLine({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="marketing-trend-line"
      data={data}
      xKey="day"
      xLabel="Day"
      height={260}
      series={[
        { key: "leads", label: "Leads", color: "var(--chart-2)" },
        { key: "chats", label: "Chats", color: "var(--chart-4)" },
      ]}
    >
      {({ todayLabel }) => (
        <div className="h-64">
          <ResponsiveContainer>
            <LineChart data={data}>
              <XAxis dataKey="day" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              {todayLabel && (
                <ReferenceLine x={todayLabel} stroke="var(--brand)" strokeDasharray="4 3" label={{ value: "Today", fontSize: 10, fill: "var(--brand)" }} />
              )}
              <Line dataKey="leads" name="Leads" stroke="var(--chart-2)" strokeWidth={2} dot={data.length <= 3 ? { r: 3 } : false} />
              <Line dataKey="chats" name="Chats" stroke="var(--chart-4)" strokeWidth={2} dot={data.length <= 3 ? { r: 3 } : false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}

export function MarketingLeadsVsMessagesPie({ data }: { data: { name: string; value: number; color: string }[] }) {
  return (
    <ChartShell
      chartId="marketing-leads-vs-messages-pie"
      data={data}
      xKey="name"
      xLabel="Channel"
      series={[{ key: "value", label: "Count", color: "var(--chart-1)" }]}
      disabledModes={{
        dot: "Pie view only (use Table icon for values)",
        bar3d: "Pie view only (use Table icon for values)",
      }}
    >
      {() => {
        const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
        if (!total) {
          return <p className="py-16 text-center text-sm text-muted">No leads or messages recorded in this period.</p>;
        }
        return (
          <div className="h-52">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={data} dataKey="value" nameKey="name" innerRadius={48} outerRadius={74} paddingAngle={3}>
                  {data.map((e) => (
                    <Cell key={e.name} fill={e.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        );
      }}
    </ChartShell>
  );
}

const OUTCOME_COLORS: Record<string, string> = {
  connected: "#10b981",
  answered: "#06b6d4",
  no_answer: "#f59e0b",
  "no answer": "#f59e0b",
  busy: "#f97316",
  missed: "#e11d48",
  failed: "#ef4444",
  voicemail: "#8b5cf6",
  unknown: "#6366f1",
};

const OUTCOME_DEFS = [
  { key: "connected", label: "Connected", color: OUTCOME_COLORS.connected },
  { key: "answered", label: "Answered", color: OUTCOME_COLORS.answered },
  { key: "no answer", label: "No Answer", color: OUTCOME_COLORS["no answer"] },
  { key: "no_answer", label: "No Answer", color: OUTCOME_COLORS.no_answer },
  { key: "busy", label: "Busy", color: OUTCOME_COLORS.busy },
  { key: "missed", label: "Missed", color: OUTCOME_COLORS.missed },
  { key: "failed", label: "Failed", color: OUTCOME_COLORS.failed },
  { key: "voicemail", label: "Voicemail", color: OUTCOME_COLORS.voicemail },
];

export function CallsTrendLine({ data }: { data: any[] }) {
  const activeSeries = OUTCOME_DEFS.filter(
    (s) => s.key === "connected" || s.key === "no answer" || s.key === "busy" || data.some((d) => Number(d?.[s.key] || 0) > 0)
  );
  return (
    <ChartShell
      chartId="calls-trend-line"
      data={data}
      xKey="d"
      xLabel="Day"
      height={240}
      series={activeSeries}
    >
      {({ todayLabel }) => (
        <div className="h-64">
          <ResponsiveContainer>
            <LineChart data={data}>
              <XAxis dataKey="d" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              {todayLabel && (
                <ReferenceLine x={todayLabel} stroke="var(--brand)" strokeDasharray="4 3" label={{ value: "Today", fontSize: 10, fill: "var(--brand)" }} />
              )}
              {activeSeries.map((s) => (
                <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2.25} dot={data.length <= 4 ? { r: 3 } : false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}

export function SalesVolumeTrendLine({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="sales-volume-trend-line"
      data={data}
      xKey="day"
      xLabel="Day"
      height={260}
      series={[
        { key: "leads", label: "Leads", color: "#3b82f6" },
        { key: "chats", label: "Chats", color: "#10b981" },
        { key: "calls", label: "Calls", color: "#f59e0b" },
      ]}
    >
      {({ todayLabel }) => (
        <div className="h-60">
          <ResponsiveContainer>
            <LineChart data={data}>
              <XAxis dataKey="day" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              {todayLabel && (
                <ReferenceLine x={todayLabel} stroke="var(--brand)" strokeDasharray="4 3" label={{ value: "Today", fontSize: 10, fill: "var(--brand)" }} />
              )}
              <Line dataKey="leads" name="Leads" stroke="#3b82f6" strokeWidth={2.5} dot={data.length <= 3 ? { r: 3 } : false} />
              <Line dataKey="chats" name="Chats" stroke="#10b981" strokeWidth={2.5} dot={data.length <= 3 ? { r: 3 } : false} />
              <Line dataKey="calls" name="Calls" stroke="#f59e0b" strokeWidth={2.5} dot={data.length <= 3 ? { r: 3 } : false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}

export function SalesOutcomeTrendBar({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="sales-outcome-trend-bar"
      data={data}
      xKey="day"
      xLabel="Day"
      series={[
        { key: "conversions", label: "Conversions", color: "#10b981" },
        { key: "revenue", label: "Revenue (₹)", color: "#8b5cf6" },
      ]}
      disabledModes={{
        dot: "Mixed count & ₹ scale kept in Standard view",
        bar3d: "Mixed count & ₹ scale kept in Standard view",
      }}
    >
      {({ todayLabel }) => (
        <div className="h-48">
          <ResponsiveContainer>
            <BarChart data={data}>
              <XAxis dataKey="day" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              {todayLabel && <ReferenceLine x={todayLabel} stroke="var(--brand)" strokeDasharray="4 3" />}
              <Bar dataKey="conversions" name="Conversions" fill="#10b981" radius={[6, 6, 0, 0]} />
              <Bar dataKey="revenue" name="Revenue" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}

export function SalesCallOutcomesBar({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="sales-call-outcomes-bar"
      data={data}
      xKey="outcome"
      xLabel="Outcome"
      height={260}
      series={[{ key: "n", label: "Calls", color: "var(--chart-1)" }]}
    >
      {() => (
        <div className="h-48">
          <ResponsiveContainer>
            <BarChart data={data}>
              <XAxis dataKey="outcome" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Bar dataKey="n" name="Calls" radius={[6, 6, 0, 0]}>
                {data.map((entry: any, i: number) => {
                  const k = String(entry.outcome || "").trim().toLowerCase();
                  return <Cell key={entry.outcome || i} fill={OUTCOME_COLORS[k] || COLORS[i % COLORS.length]} />;
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}
