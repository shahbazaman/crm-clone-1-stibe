"use client";
import { useState } from "react";
import { PageHeader, Tabs, Kpi, Modal, Field, Table, ErrorBox } from "@/components/ui";
import { useApi, api, fdate, download } from "@/lib/api";

export default function Promo() {
  const [t, setT] = useState("b");
  const [qs, setQs] = useState("");
  const [m, setM] = useState(false);
  const [f, setF] = useState<any>({});
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [tpl, setTpl] = useState("");
  const [schedAt, setSchedAt] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [rFilter, setRFilter] = useState("all");

  const st = useApi<any>("/promotions/stats");
  const camps = useApi<any[]>("/promotions/campaigns" + (qs ? "?q=" + encodeURIComponent(qs) : ""));
  const aud = useApi<any[]>("/promotions/audience" + (qs ? "?q=" + encodeURIComponent(qs) : ""));
  const templates = useApi<any[]>(m && t === "b" ? "/whatsapp/templates" : null);
  const detail = useApi<any>(detailId ? "/promotions/campaigns/" + detailId : null);

  const s = st.data || {};
  const pct = (n: number) => (s.messages ? Math.round((100 * n) / s.messages) + "%" : "—");
  const recips: any[] = detail.data?.recipients || [];
  const filteredRecips = recips.filter((r) =>
    rFilter === "all"
      ? true
      : rFilter === "delivered"
      ? r.status === "delivered" || r.status === "read"
      : r.status === rFilter
  );

  return (
    <>
      <PageHeader
        title="Promotions"
        sub="WhatsApp broadcasts & audience"
        actions={
          <button className="btn btn-brand" onClick={() => setM(true)}>
            {t === "b" ? "New Broadcast" : "Add Contact"}
          </button>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Kpi dark idx={0} label="Campaigns" value={s.campaigns ?? 0} />
        <Kpi idx={1} label="Messages" value={s.messages ?? 0} />
        <Kpi idx={2} label="Delivery" value={pct(s.delivered)} />
        <Kpi idx={3} label="Read rate" value={pct(s.read)} />
        <Kpi idx={4} label="Failure" value={pct(s.failed)} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="input w-full sm:max-w-xs" placeholder="Search…" value={qs} onChange={(e) => setQs(e.target.value)} />
        <Tabs
          value={t}
          onChange={setT}
          tabs={[
            { id: "b", label: `Broadcasts (${camps.data?.length ?? 0})` },
            { id: "a", label: `Audience (${aud.data?.length ?? 0})` },
          ]}
        />
        {t === "a" && (
          <>
            <label className="btn btn-ghost cursor-pointer">
              Import CSV
              <input
                hidden
                type="file"
                accept=".csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const L = (await file.text()).split(/\r?\n/).filter(Boolean);
                  const h = L[0].split(",").map((x) => x.trim().toLowerCase());
                  await api("/promotions/audience/import", {
                    method: "POST",
                    body: { rows: L.slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [h[i], v.trim()]))) },
                  });
                  aud.reload();
                }}
              />
            </label>
            <button className="btn btn-ghost" onClick={() => download("/promotions/audience/export", "audience.csv")}>
              Export
            </button>
          </>
        )}
      </div>

      {t === "b" ? (
        <Table
          cols={["Campaign", "Template", "Status", "Recipients", "Delivered", "Read", "Failed", "Sent by", "Date"]}
          empty="No broadcasts yet. Connect WhatsApp, build an audience, then click New Broadcast."
          onRow={(i) => {
            setRFilter("all");
            setDetailId(camps.data?.[i]?.id || null);
          }}
          rows={(camps.data || []).map((c) => [
            <b key="n">{c.name}</b>,
            c.template_name,
            <span key="s" className="chip">{c.status}</span>,
            c.recipients,
            c.delivered,
            c.read,
            c.failed,
            c.created_by_name || "—",
            fdate(c.created_at),
          ])}
        />
      ) : (
        <Table
          cols={["", "Name", "WhatsApp", "Phone", "Email", "Sent", ""]}
          empty="No contacts in your audience yet."
          rows={(aud.data || []).map((c) => [
            <input
              key="c"
              type="checkbox"
              checked={sel.includes(c.id)}
              onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((x) => x !== c.id))}
            />,
            c.full_name,
            c.whatsapp || "—",
            c.phone || "—",
            c.email || "—",
            c.sent,
            <button
              key="d"
              className="text-xs text-red-600"
              onClick={() => api("/promotions/audience/" + c.id, { method: "DELETE" }).then(aud.reload)}
            >
              Remove
            </button>,
          ])}
        />
      )}

      {/* Broadcast Detail Modal */}
      <Modal
        open={!!detailId}
        onClose={() => setDetailId(null)}
        title={detail.data?.campaign?.name || "Broadcast Details"}
        wide
      >
        {detail.data?.campaign && (
          <>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {[
                ["all", `All ${recips.length}`],
                ["read", `Read ${recips.filter((x) => x.status === "read").length}`],
                ["delivered", `Delivered ${recips.filter((x) => x.status === "delivered" || x.status === "read").length}`],
                ["sent", `Sent only ${recips.filter((x) => x.status === "sent").length}`],
                ["failed", `Failed ${recips.filter((x) => x.status === "failed").length}`],
              ].map(([id, lbl]) => (
                <button
                  key={id}
                  className={`btn ${rFilter === id ? "btn-primary" : "btn-ghost"}`}
                  onClick={() => setRFilter(id)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <Table
              cols={["Contact", "WhatsApp", "Status", "Error", "Updated"]}
              empty="No recipients in this filter."
              rows={filteredRecips.map((r) => [
                r.full_name || "—",
                <span key="w" className="font-mono text-xs">{r.wa_number}</span>,
                <span key="s" className="chip">{r.status}</span>,
                r.error_text || "—",
                fdate(r.updated_at),
              ])}
            />
          </>
        )}
      </Modal>

      <Modal open={m} onClose={() => setM(false)} title={t === "b" ? "New Broadcast" : "Add Contact to Audience"}>
        <ErrorBox msg={err} />
        {t === "b" ? (
          <>
            <p className="mb-3 text-sm text-muted">Sends to the {sel.length} contacts ticked in Audience.</p>
            <Field label="Approved WhatsApp template">
              <select className="input" value={tpl} onChange={(e) => setTpl(e.target.value)}>
                <option value="">Select…</option>
                {templates.data?.filter((x) => x.status === "APPROVED").map((x) => (
                  <option key={x.name} value={x.name}>{x.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Schedule for later (optional — blank = send now)">
              <input
                type="datetime-local"
                className="input"
                value={schedAt}
                onChange={(e) => setSchedAt(e.target.value)}
              />
            </Field>
            <button
              className="btn btn-brand"
              disabled={!tpl || !sel.length}
              onClick={async () => {
                try {
                  const r = await api("/promotions/campaigns", {
                    method: "POST",
                    body: {
                      template_name: tpl,
                      contact_ids: sel,
                      ...(schedAt ? { scheduled_at: new Date(schedAt).toISOString() } : {}),
                    },
                  });
                  alert(r.scheduled ? `Scheduled for ${r.recipients} contacts` : `Sent ${r.sent ?? sel.length}, failed ${r.failed ?? 0}`);
                  setM(false);
                  setSchedAt("");
                  camps.reload();
                  st.reload();
                } catch (e: any) {
                  setErr(e.message);
                }
              }}
            >
              {schedAt ? `Schedule for ${sel.length}` : `Send to ${sel.length}`}
            </button>
          </>
        ) : (
          <>
            <Field label="Full Name *"><input className="input" onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
            <Field label="WhatsApp Number"><input className="input" onChange={(e) => setF({ ...f, whatsapp: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="Email"><input className="input" onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <p className="mb-3 text-xs text-muted">At least one of WhatsApp, phone or email required.</p>
            <button
              className="btn btn-brand"
              onClick={async () => {
                try {
                  await api("/promotions/audience", { method: "POST", body: f });
                  setM(false);
                  aud.reload();
                } catch (e: any) {
                  setErr(e.message);
                }
              }}
            >
              Save
            </button>
          </>
        )}
      </Modal>
    </>
  );
}
