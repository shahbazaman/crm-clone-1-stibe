"use client";
import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Modal, Field, ErrorBox } from "./ui";
import { api, useApi } from "@/lib/api";

export default function AddLead({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<any>({ source: "manual", priority: "medium" });
  const [err, setErr] = useState("");
  const [dups, setDups] = useState<any[]>([]);
  const team = useApi<any>(open ? "/team" : null);
  const catDefs = useApi<any[]>(open ? "/settings/lead-categories" : null);
  const categories = Array.from(new Set((catDefs.data || []).map((d) => d.category).filter(Boolean)));
  const subCategories = Array.from(
    new Set((catDefs.data || []).filter((d) => !f.category || d.category === f.category).map((d) => d.sub_category).filter(Boolean))
  );
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    const ph = String(f.phone || "").replace(/\D/g, "");
    if (!open || ph.length < 6) {
      setDups([]);
      return;
    }
    const t = setTimeout(() => {
      api<{ duplicate: boolean; matches: any[] }>("/leads/check-duplicate?phone=" + encodeURIComponent(f.phone))
        .then((r) => setDups(r.matches || []))
        .catch(() => setDups([]));
    }, 250);
    return () => clearTimeout(t);
  }, [f.phone, open]);

  return (
    <Modal open={open} onClose={onClose} title="Create New Lead">
      <ErrorBox msg={err} />
      <Field label="Full name *">
        <input className="input" placeholder="e.g. Aarav Nair" value={f.name || ""} onChange={set("name")} />
      </Field>
      {dups.length > 0 && (
        <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50/70 p-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle size={13} /> Possible duplicate phone detected ({dups.length})
          </div>
          <div className="mt-1 space-y-0.5 text-[11px]">
            {dups.slice(0, 3).map((d) => (
              <div key={d.id}>
                • <b>{d.name || d.phone}</b> ({d.stage})
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Phone">
          <input className="input" placeholder="+91 98765 43210" value={f.phone || ""} onChange={set("phone")} />
        </Field>
        <Field label="Email">
          <input className="input" placeholder="lead@example.com" value={f.email || ""} onChange={set("email")} />
        </Field>
        <div className="col-span-2">
          <Field label="Address">
            <input className="input" placeholder="Street, apartment, landmark…" value={f.address || ""} onChange={set("address")} />
          </Field>
        </div>
        <Field label="City">
          <input className="input" placeholder="e.g. Kochi / Dubai" value={f.city || ""} onChange={set("city")} />
        </Field>
        <Field label="State / Region">
          <input className="input" placeholder="e.g. Kerala / UAE" value={f.state || ""} onChange={set("state")} />
        </Field>
        <Field label="Department / Category">
          <input list="lead-cat-list" className="input" placeholder="e.g. Global Visa" value={f.category || ""} onChange={set("category")} />
          <datalist id="lead-cat-list">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Sub-category">
          <input list="lead-subcat-list" className="input" placeholder="e.g. Tourist Visa" value={f.sub_category || ""} onChange={set("sub_category")} />
          <datalist id="lead-subcat-list">{subCategories.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Campaign">
          <input className="input" placeholder="e.g. Europe Summer 2026" value={f.campaign || ""} onChange={set("campaign")} />
        </Field>
        <Field label="Priority">
          <select className="input" value={f.priority} onChange={set("priority")}>
            {["low", "medium", "high", "urgent"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Field>
        <Field label="Assign to">
          <select className="input" value={f.assigned_to || ""} onChange={set("assigned_to")}>
            <option value="">Auto-route / Unassigned</option>
            {team.data?.data?.map((u: any) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <button
        className="btn btn-brand"
        onClick={async () => {
          try {
            await api("/leads", { method: "POST", body: { ...f, assigned_to: f.assigned_to || undefined } });
            setF({ source: "manual", priority: "medium" });
            setDups([]);
            onClose();
            onDone();
          } catch (e: any) {
            setErr(e.message);
          }
        }}
      >
        Create Lead
      </button>
    </Modal>
  );
}
