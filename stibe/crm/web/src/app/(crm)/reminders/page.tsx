"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader, Tabs, Modal, Field, Table, Pager, ErrorBox } from "@/components/ui";
import WeekProgressStrip from "@/components/WeekProgressStrip";
import { useApi, api, fdate } from "@/lib/api";

function Tasks() {
  const sp = useSearchParams();
  const [status, setStatus] = useState(sp.get("filter") === "overdue" ? "pending" : "pending");
  const [overdue, setOverdue] = useState(sp.get("filter") === "overdue");
  const [type, setType] = useState(sp.get("type") || "");
  const [assigned, setAssigned] = useState(sp.get("assigned") || "");
  const [day, setDay] = useState(sp.get("day") || "");
  const [qs, setQs] = useState("");
  const [page, setPage] = useState(0);
  const [m, setM] = useState(false);
  const [f, setF] = useState<any>({ type: "follow_up" });
  const [err, setErr] = useState("");
  const [stripKey, setStripKey] = useState(0);

  useEffect(() => {
    const spDay = sp.get("day") || "";
    if (spDay) setDay(spDay);
    const spAssigned = sp.get("assigned") || "";
    if (spAssigned) setAssigned(spAssigned);
  }, [sp]);

  const query = new URLSearchParams({
    status,
    page: String(page),
    limit: "15",
    ...(overdue && { filter: "overdue" }),
    ...(type && { type }),
    ...(assigned && { assigned }),
    ...(day && { day }),
    ...(qs && { q: qs }),
  }).toString();

  const r = useApi<any>("/reminders?" + query);
  const team = useApi<any>("/team");
  useEffect(() => setPage(0), [status, overdue, type, assigned, day, qs]);

  const act = (id: string, action: string) =>
    api("/reminders/" + id, { method: "PATCH", body: { action } }).then(() => {
      r.reload();
      setStripKey((k) => k + 1);
      window.dispatchEvent(new Event("naume-reminders-changed"));
    });

  return (
    <>
      <PageHeader
        title="Reminders"
        sub={`${r.data?.total ?? 0} reminders${day ? ` · filtered to ${day}` : ""}`}
        actions={<button className="btn btn-brand" onClick={() => setM(true)}>Add Reminder</button>}
      />

      <div className="mb-4">
        <WeekProgressStrip
          scope="me"
          title="Weekly Follow-up Cadence"
          subtitle="Click a day circle to filter tasks below"
          selectedDay={day || null}
          refreshKey={stripKey}
          onSelectDay={(d) => setDay((prev) => (prev === d ? "" : d))}
        />
      </div>

      <Tabs
        value={status}
        onChange={(v) => {
          setStatus(v);
          setOverdue(false);
        }}
        tabs={["pending", "snoozed", "completed", "cancelled", "all"].map((x) => ({
          id: x,
          label: x[0].toUpperCase() + x.slice(1),
        }))}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="input w-full sm:max-w-xs" placeholder="Search reminders..." value={qs} onChange={(e) => setQs(e.target.value)} />
        <select className="input w-full sm:max-w-40" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {["follow_up", "callback", "meeting", "payment", "general"].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select className="input w-full sm:max-w-44" value={assigned} onChange={(e) => setAssigned(e.target.value)}>
          <option value="">Anyone</option>
          {team.data?.data?.map((u: any) => (
            <option key={u.id} value={u.id}>{u.full_name}</option>
          ))}
        </select>
        <button className={`btn ${overdue ? "btn-primary" : "btn-ghost"}`} onClick={() => setOverdue(!overdue)}>
          Overdue
        </button>
        {day && (
          <button type="button" className="btn btn-primary text-xs" onClick={() => setDay("")}>
            {day} ×
          </button>
        )}
      </div>

      <Table
        serverPaginated
        pageKey={page}
        cols={["Reminder", "Related To", "Due", "Status", "Assigned", ""]}
        empty="No reminders."
        rows={(r.data?.data || []).map((x: any) => [
          <span key="a">
            <b>{x.title}</b>
            {x.description && <span className="block text-xs text-muted">{x.description}</span>}
          </span>,
          x.lead_name || "—",
          <span key="d" className={x.status === "pending" && new Date(x.due_at) < new Date() ? "text-red-600" : ""}>
            {new Date(x.due_at) < new Date() && x.status === "pending" ? "Overdue — " : ""}
            {fdate(x.due_at)}
          </span>,
          <span key="s" className="chip">{x.status}</span>,
          x.assignee_name,
          x.status === "pending" || x.status === "snoozed" ? (
            <span key="b" className="flex gap-2 text-xs">
              <button className="text-emerald-700" onClick={() => act(x.id, "complete")}>Done</button>
              <button onClick={() => act(x.id, "snooze")}>Snooze</button>
              <button className="text-red-600" onClick={() => act(x.id, "cancel")}>Cancel</button>
            </span>
          ) : (
            <button key="b" className="text-xs" onClick={() => act(x.id, "reopen")}>Reopen</button>
          ),
        ])}
      />
      <Pager page={page} total={r.data?.total || 0} per={15} set={setPage} />

      <Modal open={m} onClose={() => setM(false)} title="New Reminder">
        <ErrorBox msg={err} />
        <Field label="Title *">
          <input className="input" placeholder="Call to confirm intake…" onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
        <Field label="Description">
          <textarea className="input" placeholder="Notes for this follow-up…" onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Due *">
            <input type="datetime-local" className="input" onChange={(e) => setF({ ...f, due_at: e.target.value ? new Date(e.target.value).toISOString() : "" })} />
          </Field>
          <Field label="Type">
            <select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
              {["follow_up", "callback", "meeting", "payment", "general"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Assign to">
          <select className="input" onChange={(e) => setF({ ...f, assigned_to: e.target.value || undefined })}>
            <option value="">Me</option>
            {team.data?.data?.map((u: any) => (
              <option key={u.id} value={u.id}>{u.full_name}</option>
            ))}
          </select>
        </Field>
        <button
          className="btn btn-brand"
          onClick={async () => {
            try {
              await api("/reminders", { method: "POST", body: f });
              setM(false);
              r.reload();
              setStripKey((k) => k + 1);
              window.dispatchEvent(new Event("naume-reminders-changed"));
            } catch (e: any) {
              setErr(e.message);
            }
          }}
        >
          Save
        </button>
      </Modal>
    </>
  );
}
export default function P() { return <Suspense><Tasks /></Suspense>; }
