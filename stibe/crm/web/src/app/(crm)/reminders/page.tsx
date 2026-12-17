"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader, Tabs, Modal, Field, Table, Pager, ErrorBox } from "@/components/ui";
import { useApi, api, fdate } from "@/lib/api";

function Tasks() {
  const sp = useSearchParams();
  const [status, setStatus] = useState("pending");
  const [overdue, setOverdue] = useState(sp.get("filter") === "overdue");
  const [type, setType] = useState("");
  const [assigned, setAssigned] = useState("");
  const [qs, setQs] = useState("");
  const [page, setPage] = useState(0);
  const [m, setM] = useState(false);
  const [f, setF] = useState<any>({ type: "follow_up" });
  const [err, setErr] = useState("");
  const [optItems, setOptItems] = useState<any[] | null>(null);

  const query = new URLSearchParams({
    status,
    page: String(page),
    limit: "25",
    ...(overdue && { filter: "overdue" }),
    ...(type && { type }),
    ...(assigned && { assigned }),
    ...(qs && { q: qs }),
  }).toString();
  const r = useApi<any>("/reminders?" + query);
  const team = useApi<any>("/team");

  useEffect(() => {
    setPage(0);
  }, [status, overdue, type, assigned, qs]);

  useEffect(() => {
    if (r.data?.data) setOptItems(r.data.data);
  }, [r.data]);

  const act = async (id: string, action: string) => {
    const prev = optItems || r.data?.data || [];
    const nextStatusMap: Record<string, string> = { complete: "completed", snooze: "snoozed", cancel: "cancelled", reopen: "pending" };
    const nextStatus = nextStatusMap[action];
    const updated =
      status !== "all" && nextStatus && nextStatus !== status
        ? prev.filter((x: any) => x.id !== id)
        : prev.map((x: any) => (x.id === id && nextStatus ? { ...x, status: nextStatus } : x));
    setOptItems(updated);
    setErr("");
    try {
      await api("/reminders/" + id, { method: "PATCH", body: { action } });
      r.reload();
    } catch (e: any) {
      setOptItems(prev);
      setErr(e?.message || "Failed to update reminder");
    }
  };

  const list = optItems ?? r.data?.data ?? [];

  return (
    <>
      <PageHeader title="Reminders" sub={`${r.data?.total ?? 0} reminders`} actions={<button className="btn btn-brand" onClick={() => setM(true)}>Add Reminder</button>} />
      <ErrorBox msg={err} />
      <Tabs
        value={status}
        onChange={(v) => {
          setStatus(v);
          setOverdue(false);
        }}
        tabs={["pending", "snoozed", "completed", "cancelled", "all"].map((x) => ({ id: x, label: x[0].toUpperCase() + x.slice(1) }))}
      />
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-12">
        <input className="input h-9 !py-1.5 text-xs lg:col-span-5" placeholder="Search reminders..." value={qs} onChange={(e) => setQs(e.target.value)} />
        <select className="input h-9 !py-1.5 text-xs lg:col-span-3" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {["follow_up", "callback", "meeting", "payment", "general"].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select className="input h-9 !py-1.5 text-xs lg:col-span-3" value={assigned} onChange={(e) => setAssigned(e.target.value)}>
          <option value="">Anyone</option>
          {team.data?.data?.map((u: any) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
        <button className={`btn min-h-[36px] justify-center lg:col-span-1 ${overdue ? "btn-primary" : "btn-ghost"}`} onClick={() => setOverdue(!overdue)}>
          Overdue
        </button>
      </div>
      <Table
        cols={["Reminder", "Related To", "Due", "Status", "Assigned", ""]}
        empty="No reminders."
        rows={list.map((x: any) => [
          <span key="a">
            <b>{x.title}</b>
            {x.description && <span className="block text-xs text-muted">{x.description}</span>}
          </span>,
          x.lead_name || "—",
          <span key="d" className={x.status === "pending" && new Date(x.due_at) < new Date() ? "text-red-600" : ""}>
            {new Date(x.due_at) < new Date() && x.status === "pending" ? "Overdue — " : ""}
            {fdate(x.due_at)}
          </span>,
          <span key="s" className="chip">
            {x.status}
          </span>,
          x.assignee_name || "—",
          x.status === "pending" || x.status === "snoozed" ? (
            <span key="b" className="flex gap-2 text-xs">
              <button className="font-semibold text-emerald-600 hover:underline" onClick={() => act(x.id, "complete")}>
                Done
              </button>
              <button className="hover:underline" onClick={() => act(x.id, "snooze")}>
                Snooze
              </button>
              <button className="text-red-600 hover:underline" onClick={() => act(x.id, "cancel")}>
                Cancel
              </button>
            </span>
          ) : (
            <button key="b" className="text-xs hover:underline" onClick={() => act(x.id, "reopen")}>
              Reopen
            </button>
          ),
        ])}
      />
      <Pager page={page} total={r.data?.total || 0} per={25} set={setPage} />
      <Modal open={m} onClose={() => setM(false)} title="New Reminder">
        <ErrorBox msg={err} />
        <Field label="Title *">
          <input className="input" placeholder="e.g. Call parent regarding admission" onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
        <Field label="Description">
          <textarea className="input" placeholder="Notes for this follow-up" onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Due *">
            <input type="datetime-local" className="input" onChange={(e) => setF({ ...f, due_at: new Date(e.target.value).toISOString() })} />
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
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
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

export default function P() {
  return (
    <Suspense>
      <Tasks />
    </Suspense>
  );
}
