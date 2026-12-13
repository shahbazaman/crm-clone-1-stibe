"use client";
import { useState } from "react"; import { Modal, Field, ErrorBox } from "./ui"; import { api, useApi } from "@/lib/api";
export default function AddLead({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<any>({ source: "manual", priority: "medium" }); const [err, setErr] = useState(""); const team = useApi<any>(open ? "/team" : null); const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return <Modal open={open} onClose={onClose} title="Create New Lead"><ErrorBox msg={err} />
    <Field label="Full name *"><input className="input" value={f.name || ""} onChange={set("name")} /></Field><div className="grid grid-cols-2 gap-3"><Field label="Phone"><input className="input" value={f.phone || ""} onChange={set("phone")} /></Field><Field label="Email"><input className="input" value={f.email || ""} onChange={set("email")} /></Field>
      <Field label="Board"><input className="input" value={f.board || ""} onChange={set("board")} /></Field><Field label="Class"><input className="input" value={f.class_grade || ""} onChange={set("class_grade")} /></Field>
      <Field label="Priority"><select className="input" value={f.priority} onChange={set("priority")}>{["low", "medium", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</select></Field>
      <Field label="Assign to"><select className="input" value={f.assigned_to || ""} onChange={set("assigned_to")}><option value="">Unassigned</option>{team.data?.data?.map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></Field></div>
    <button className="btn btn-brand" onClick={async () => { try { await api("/leads", { method: "POST", body: { ...f, assigned_to: f.assigned_to || undefined } }); setF({ source: "manual", priority: "medium" }); onClose(); onDone(); } catch (e: any) { setErr(e.message); } }}>Create Lead</button></Modal>;
}
