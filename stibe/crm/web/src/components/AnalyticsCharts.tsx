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
} from "recharts";

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4", "#f97316", "#6366f1"];

export function ForecastPipelinePie({ data }: { data: any[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="leads" nameKey="label" innerRadius={52} outerRadius={84} paddingAngle={2}>
            {data.map((s: any, i: number) => (
              <Cell key={s.slug} fill={s.color || COLORS[i % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ForecastRevenueBar({ data }: { data: any[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <BarChart data={data}>
          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} />
          <Tooltip />
          <Bar dataKey="weighted_revenue" name="Weighted ₹" radius={[8, 8, 0, 0]}>
            {data.map((s: any, i: number) => (
              <Cell key={s.slug || i} fill={s.color || COLORS[i % COLORS.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ForecastWonLostBar({ data }: { data: any[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <BarChart data={data}>
          <XAxis dataKey="m" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip />
          <Legend />
          <Bar dataKey="won" name="Won" fill="#16a34a" radius={[6, 6, 0, 0]} />
          <Bar dataKey="lost" name="Lost" fill="#ef4444" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ForecastAdmissionsBar({ data }: { data: any[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <BarChart data={data}>
          <XAxis dataKey="m" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip />
          <Legend />
          <Bar dataKey="revenue" name="Revenue (₹)" fill="#3b82f6" radius={[8, 8, 0, 0]} />
          <Bar dataKey="admissions" name="Admissions" fill="#10b981" radius={[8, 8, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MarketingTrendLine({ data }: { data: any[] }) {
  return (
    <div className="h-52">
      <ResponsiveContainer>
        <LineChart data={data}>
          <XAxis dataKey="day" tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip />
          <Legend />
          <Line dataKey="leads" name="Leads" stroke="#3b82f6" strokeWidth={2} dot={false} />
          <Line dataKey="chats" name="Chats" stroke="#f59e0b" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MarketingLeadsVsMessagesPie({ data }: { data: { name: string; value: number; color: string }[] }) {
  return (
    <div className="h-52">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={48} outerRadius={74} paddingAngle={3}>
            {data.map((e) => (
              <Cell key={e.name} fill={e.color} />
            ))}
          </Pie>
          <Tooltip />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CallsTrendLine({ data }: { data: any[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <LineChart data={data}>
          <XAxis dataKey="d" tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} />
          <Tooltip />
          <Legend />
          <Line dataKey="connected" stroke="#16a34a" strokeWidth={2} />
          <Line dataKey="no answer" stroke="#f59e0b" strokeWidth={2} />
          <Line dataKey="busy" stroke="#ef4444" strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SalesVolumeTrendLine({ data }: { data: any[] }) {
  return (
    <div className="h-48">
      <ResponsiveContainer>
        <LineChart data={data}>
          <XAxis dataKey="day" tick={{ fontSize: 10 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
          <Tooltip />
          <Legend />
          <Line dataKey="leads" name="Leads" stroke="#3b82f6" strokeWidth={2.5} dot={false} />
          <Line dataKey="chats" name="Chats" stroke="#10b981" strokeWidth={2.5} dot={false} />
          <Line dataKey="calls" name="Calls" stroke="#f59e0b" strokeWidth={2.5} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SalesOutcomeTrendBar({ data }: { data: any[] }) {
  return (
    <div className="h-48">
      <ResponsiveContainer>
        <BarChart data={data}>
          <XAxis dataKey="day" tick={{ fontSize: 10 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
          <Tooltip />
          <Legend />
          <Bar dataKey="conversions" name="Conversions" fill="#10b981" radius={[6, 6, 0, 0]} />
          <Bar dataKey="revenue" name="Revenue" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SalesCallOutcomesBar({ data }: { data: any[] }) {
  return (
    <div className="h-36">
      <ResponsiveContainer>
        <BarChart data={data}>
          <XAxis dataKey="outcome" tick={{ fontSize: 10 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
          <Tooltip />
          <Bar dataKey="n" name="Calls" radius={[6, 6, 0, 0]}>
            {data.map((entry: any, i: number) => {
              const map: Record<string, string> = { connected: "#10b981", answered: "#10b981", no_answer: "#f59e0b", "no answer": "#f59e0b", busy: "#f97316", failed: "#ef4444", missed: "#ef4444" };
              return <Cell key={entry.outcome || i} fill={map[String(entry.outcome || "").toLowerCase()] || COLORS[i % COLORS.length]} />;
            })}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
