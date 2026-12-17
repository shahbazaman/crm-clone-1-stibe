"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageHeader, Kpi, RangeBar, rq, Table, Modal, Field, ErrorBox, PasswordInput } from "@/components/ui";
import WeekProgressStrip from "@/components/WeekProgressStrip";
import { useApi, api, dur } from "@/lib/api";

export default function Team() {
  const router = useRouter();
  const [range, setRange] = useState("30d");
  const [roleF, setRoleF] = useState("");
  const [statF, setStatF] = useState("");
  const { data, reload } = useApi<any>("/team?" + rq(range));
  const me = useApi<any>("/me");
  const isMgr = ["admin", "sub_admin", "manager"].includes(me.data?.role || "");
  const wk = useApi<any>(isMgr ? "/reminders/week?team=1" : null);
  const [m, setM] = useState(false);
  const [f, setF] = useState<any>({ role: "agent" });
  const [err, setErr] = useState("");

  const raw: any[] = data?.data || [];
  const d = raw.filter((u) => (!roleF || u.role === roleF) && (!statF || (statF === "active" ? u.is_active : !u.is_active)));
  const sum = (k: string) => d.reduce((a, x) => a + (x[k] || 0), 0);
  const calls = sum("calls");
  const conn = sum("connected");
  const used = data?.seats?.used ?? 0;
  const max = Math.max(1, data?.seats?.max ?? 50);
  const seatPct = Math.min(100, Math.round((used / max) * 100));

  return (
    <>
      <Link href="/settings" className="mb-2 block text-sm text-muted">
        ← Back to Settings
      </Link>
      <PageHeader
        title="Team"
        sub={`Manage your team members and seats · ${used} / ${data?.seats?.max ?? 0} seats used`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/reports?tab=work-activity" className="btn btn-ghost">
              Employee Time &amp; Breaks →
            </Link>
            <button className="btn btn-brand" onClick={() => setM(true)}>
              Add Member
            </button>
          </div>
        }
      />

      {/* Seat Utilization Progress Card matching demo.stibe.in */}
      <div className="bento mb-4 p-4">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-foreground">Seat Utilization</span>
          <span className="font-mono text-muted">
            {used} / {data?.seats?.max ?? 0} seats used ({seatPct}%)
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
          <div className="h-full rounded-full bg-foreground transition-all" style={{ width: `${seatPct}%` }} />
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <RangeBar value={range} onChange={setRange} options={["today", "yesterday", "7d", "30d", "month", "all"]} />
        <div className="flex gap-2">
          <select className="input w-36 text-xs" value={roleF} onChange={(e) => setRoleF(e.target.value)}>
            <option value="">All roles</option>
            {["admin", "sub_admin", "manager", "agent", "viewer", "hr"].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <select className="input w-32 text-xs" value={statF} onChange={(e) => setStatF(e.target.value)}>
            <option value="">All status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi dark label="Total Leads" value={sum("leads")} />
        <Kpi label="Total Calls" value={calls} />
        <Kpi label="Connected" value={`${conn}${calls ? ` (${Math.round((100 * conn) / calls)}%)` : ""}`} />
        <Kpi label="Total Call Time" value={dur(sum("talk_sec"))} />
        <Kpi label="Conversions" value={sum("conversions")} />
        <Kpi label="Conv Rate" value={sum("leads") ? ((100 * sum("conversions")) / sum("leads")).toFixed(1) + "%" : "—"} />
      </div>

      <Table
        cols={["Name", "Role", "Category", "Leads", "Calls", "Call Time", "Conv", "Make Calls", "Status"]}
        empty="No team members."
        rows={d.map((u) => [
          <span key="n">
            <b>{u.full_name}</b>
            <span className="block text-xs text-muted">{u.email}</span>
          </span>,
          u.role,
          u.category || "—",
          u.leads,
          `${u.calls} (${u.connected} conn)`,
          dur(u.talk_sec),
          u.conversions,
          ["admin", "sub_admin"].includes(u.role) ? (
            <span key="mc" className="chip text-[11px]">Always</span>
          ) : (
            <button
              key="mc"
              className={`chip cursor-pointer text-[11px] ${u.privileges?.make_calls ? "border-emerald-400 text-emerald-700 dark:text-emerald-300" : ""}`}
              onClick={() =>
                api("/team/" + u.id, {
                  method: "PATCH",
                  body: { privileges: { ...(u.privileges || {}), make_calls: !u.privileges?.make_calls } },
                })
                  .then(reload)
                  .catch((e) => setErr(e.message))
              }
            >
              {u.privileges?.make_calls ? "Allowed" : "Denied"}
            </button>
          ),
          <button
            key="s"
            className="chip"
            onClick={() => api("/team/" + u.id, { method: "PATCH", body: { is_active: !u.is_active } }).then(reload).catch((e) => setErr(e.message))}
          >
            {u.is_active ? "Active" : "Inactive"}
          </button>,
        ])}
      />
      <ErrorBox msg={err} />

      {isMgr && d.length > 0 && (
        <section className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">Team Weekly Follow-up Cadence</h2>
              <p className="text-xs text-muted">Each counselor&apos;s Monday–Sunday reminder completion. Click a day to inspect tasks.</p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {d.map((u) => {
              const memberStrip = (wk.data?.team || []).find((t: any) => t.user_id === u.id);
              const baseDays =
                memberStrip?.days ||
                (wk.data?.days || []).map((x: any) => ({ date: x.date, total: 0, completed: 0 }));
              const tot = baseDays.reduce((s: number, x: any) => s + (x.total || 0), 0);
              const done = baseDays.reduce((s: number, x: any) => s + (x.completed || 0), 0);
              return (
                <div key={u.id} className="bento p-4">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-foreground">{u.full_name}</div>
                      <div className="truncate text-xs capitalize text-muted">
                        {u.role.replace("_", " ")}
                        {u.category ? ` · ${u.category}` : ""}
                      </div>
                    </div>
                    <Link href={`/leads?assigned=${u.id}`} className="chip hover:bg-hover-bg">
                      {u.leads} leads
                    </Link>
                  </div>
                  <WeekProgressStrip
                    compact
                    days={baseDays}
                    total={tot}
                    completed={done}
                    onSelectDay={(date) => router.push(`/reminders?assigned=${u.id}&day=${date}`)}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      <Modal open={m} onClose={() => setM(false)} title="Add Member">
        <ErrorBox msg={err} />

      {isMgr && d.length > 0 && (
        <section className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">Team Weekly Follow-up Cadence</h2>
              <p className="text-xs text-muted">Each counselor&apos;s Monday–Sunday reminder completion. Click a day to inspect tasks.</p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {d.map((u) => {
              const memberStrip = (wk.data?.team || []).find((t: any) => t.user_id === u.id);
              const baseDays =
                memberStrip?.days ||
                (wk.data?.days || []).map((x: any) => ({ date: x.date, total: 0, completed: 0 }));
              const tot = baseDays.reduce((s: number, x: any) => s + (x.total || 0), 0);
              const done = baseDays.reduce((s: number, x: any) => s + (x.completed || 0), 0);
              return (
                <div key={u.id} className="bento p-4">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-foreground">{u.full_name}</div>
                      <div className="truncate text-xs capitalize text-muted">
                        {u.role.replace("_", " ")}
                        {u.category ? ` · ${u.category}` : ""}
                      </div>
                    </div>
                    <Link href={`/leads?assigned=${u.id}`} className="chip hover:bg-hover-bg">
                      {u.leads} leads
                    </Link>
                  </div>
                  <WeekProgressStrip
                    compact
                    days={baseDays}
                    total={tot}
                    completed={done}
                    onSelectDay={(date) => router.push(`/reminders?assigned=${u.id}&day=${date}`)}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Full name"><input className="input" onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="Email"><input className="input" onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Phone (used for click-to-call)"><input className="input" onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Password (10+)"><PasswordInput onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <Field label="Role">
            <select className="input" onChange={(e) => setF({ ...f, role: e.target.value })}>
              {["agent", "manager", "sub_admin", "admin", "viewer", "hr"].map((r) => <option key={r}>{r}</option>)}
            </select>
          </Field>
          <Field label="Category"><input className="input" placeholder="Admissions" onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
        </div>
        <button
          className="btn btn-brand"
          onClick={async () => {
            try {
              await api("/team", { method: "POST", body: f });
              setM(false);
              setErr("");
              reload();
            } catch (e: any) {
              setErr(e.message);
            }
          }}
        >
          Add
        </button>
      </Modal>
    </>
  );
}
