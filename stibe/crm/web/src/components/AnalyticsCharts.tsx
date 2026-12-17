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
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "#ec4899",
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
      {() => (
        <div className="h-64">
          <ResponsiveContainer>
            <PieChart>
              <Pie data={data} dataKey="leads" nameKey="label" innerRadius={52} outerRadius={84} paddingAngle={2}>
                {data.map((s: any, i: number) => (
                  <Cell key={s.slug} fill={s.color || COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>
      )}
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
                fill="var(--chart-1)"
                fillOpacity={0.78}
                stroke="var(--chart-1)"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                radius={[8, 8, 0, 0]}
              />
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
        { key: "revenue", label: "Revenue (₹)", color: "var(--chart-1)" },
        { key: "admissions", label: "Admissions", color: "var(--chart-2)" },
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
              <Bar dataKey="revenue" name="Revenue (₹)" fill="var(--chart-1)" radius={[8, 8, 0, 0]} />
              <Bar dataKey="admissions" name="Admissions" fill="var(--chart-2)" radius={[8, 8, 0, 0]} />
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
      height={208}
      series={[
        { key: "leads", label: "Leads", color: "var(--chart-2)" },
        { key: "chats", label: "Chats", color: "var(--chart-4)" },
      ]}
    >
      {({ todayLabel }) => (
        <div className="h-52">
          <ResponsiveContainer>
            <LineChart data={data}>
              <XAxis dataKey="day" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              {todayLabel && (
                <ReferenceLine x={todayLabel} stroke="var(--brand)" strokeDasharray="4 3" label={{ value: "Today", fontSize: 10, fill: "var(--brand)" }} />
              )}
              <Line dataKey="leads" name="Leads" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
              <Line dataKey="chats" name="Chats" stroke="var(--chart-4)" strokeWidth={2} dot={false} />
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
      {() => (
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
      )}
    </ChartShell>
  );
}

export function CallsTrendLine({ data }: { data: any[] }) {
  return (
    <ChartShell
      chartId="calls-trend-line"
      data={data}
      xKey="d"
      xLabel="Day"
      height={240}
      series={[
        { key: "connected", label: "Connected", color: "var(--chart-3)" },
        { key: "no answer", label: "No Answer", color: "var(--chart-4)" },
        { key: "busy", label: "Busy", color: "#ef4444" },
      ]}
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
              <Line dataKey="connected" stroke="var(--chart-3)" strokeWidth={2} />
              <Line dataKey="no answer" stroke="var(--chart-4)" strokeWidth={2} />
              <Line dataKey="busy" stroke="#ef4444" strokeWidth={2} />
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
      height={192}
      series={[
        { key: "leads", label: "Leads", color: "var(--chart-1)" },
        { key: "chats", label: "Chats", color: "var(--chart-2)" },
        { key: "calls", label: "Calls", color: "var(--chart-5)" },
      ]}
    >
      {({ todayLabel }) => (
        <div className="h-48">
          <ResponsiveContainer>
            <LineChart data={data}>
              <XAxis dataKey="day" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend />
              {todayLabel && (
                <ReferenceLine x={todayLabel} stroke="var(--brand)" strokeDasharray="4 3" label={{ value: "Today", fontSize: 10, fill: "var(--brand)" }} />
              )}
              <Line dataKey="leads" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
              <Line dataKey="chats" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
              <Line dataKey="calls" stroke="var(--chart-5)" strokeWidth={2} dot={false} />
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
        { key: "conversions", label: "Conversions", color: "var(--chart-1)" },
        { key: "revenue", label: "Revenue (₹)", color: "var(--chart-2)" },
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
              <Bar dataKey="conversions" name="Conversions" fill="var(--chart-1)" radius={[6, 6, 0, 0]} />
              <Bar dataKey="revenue" name="Revenue" fill="var(--chart-2)" radius={[6, 6, 0, 0]} />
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
      height={160}
      series={[{ key: "n", label: "Calls", color: "var(--chart-1)" }]}
    >
      {() => (
        <div className="h-36">
          <ResponsiveContainer>
            <BarChart data={data}>
              <XAxis dataKey="outcome" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Bar dataKey="n" fill="var(--chart-1)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartShell>
  );
}
