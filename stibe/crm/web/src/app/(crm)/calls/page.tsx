"use client";
import { useState } from "react";
import Link from "next/link";
import { Phone, PhoneCall, PhoneMissed, Clock, Mic, Users, Plus, Headphones, Smartphone } from "lucide-react";
import { PageHeader, Kpi, Card, RangeBar, rq, Table, Pager, Loading, Modal, Field, ErrorBox } from "@/components/ui";
import { useApi, api, dur, fdate, download } from "@/lib/api";
import { playSound } from "@/lib/sound";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from "recharts";
import AudioPlayer from "@/components/AudioPlayer";

const METHOD_LABEL: Record<string, string> = {
  exotel: "Exotel Cloud",
  webrtc: "Browser WebRTC",
  android_sim: "Android SIM",
};

export default function Calls() {
  const [range, setRange] = useState("30d");
  const [page, setPage] = useState(0);
  const [out, setOut] = useState("");
  const [dir, setDir] = useState("");
  const [method, setMethod] = useState("");
  const [logModal, setLogModal] = useState(false);
  const [viewCall, setViewCall] = useState<any>(null);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({ phone: "", name: "", call_method: "android_sim", direction: "outbound", outcome: "connected", duration_sec: "60", notes: "", transcript: "", translated_text: "" });
  const r = rq(range);
  const s = useApi<any>("/calls/summary?" + r);
  const methods = useApi<any>("/calls/methods");
  const l = useApi<any>(
    `/calls?${r}&page=${page}${out ? "&outcome=" + encodeURIComponent(out) : ""}${dir ? "&direction=" + encodeURIComponent(dir) : ""}${method ? "&method=" + encodeURIComponent(method) : ""}`
  );

  if (!s.data) return <Loading />;
  const days: any = {};
  s.data.trend.forEach((t: any) => {
    const d = t.d.slice(5, 10);
    days[d] = { d, ...(days[d] || {}), [t.outcome]: t.n };
  });

  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="Call Analytics"
        sub="Unified cloud telephony (Exotel), Browser WebRTC, and Android SIM call tracking"
        actions={
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-brand" onClick={() => { playSound("click"); setLogModal(true); }}>
              <Plus size={14} /> Log / Sync Call
            </button>
            <button className="btn btn-ghost" onClick={() => download("/calls/export?" + r, "calls.csv")}>
              Export CSV
            </button>
          </div>
        }
      />
      <ErrorBox msg={err} />
      {methods.data && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1">
            <PhoneCall size={12} className="text-blue-600" />
            <span>Exotel:</span>
            <b>{methods.data.exotel?.enabled ? "Active" : "Not configured"}</b>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1">
            <Headphones size={12} className="text-violet-600" />
            <span>WebRTC:</span>
            <b>{methods.data.webrtc?.enabled ? "Active" : "Setup in Settings"}</b>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50/50 px-3 py-1 dark:border-emerald-800 dark:bg-emerald-950/30">
            <Smartphone size={12} className="text-emerald-600" />
            <span>Android SIM Sync:</span>
            <b>Ready ({methods.data.android_sim?.r2_ready ? "R2 connected" : "API ready"})</b>
          </span>
          {(s.data.methods || []).map((m: any) => (
            <span key={m.method} className="rounded-full bg-subtle px-2.5 py-1 font-mono text-[11px] text-muted">
              {METHOD_LABEL[m.method] || m.method}: {m.total}
            </span>
          ))}
        </div>
      )}
      <RangeBar value={range} onChange={setRange} options={["today", "yesterday", "7d", "30d", "month", "90d", "all"]} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi dark idx={0} icon={<Phone size={15} />} label="Total Calls" value={s.data.total} hint={`${s.data.outbound} out · ${s.data.inbound} in`} />
        <Kpi idx={1} icon={<PhoneCall size={15} />} iconClass="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300" label="Connected" value={s.data.connected} hint={`${s.data.connectRate}% rate`} />
        <Kpi idx={2} icon={<PhoneMissed size={15} />} iconClass="bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300" label="Missed / Busy" value={s.data.missed} />
        <Kpi idx={3} icon={<Clock size={15} />} iconClass="bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300" label="Total Talk Time" value={dur(s.data.talk)} />
        <Kpi idx={4} icon={<Mic size={15} />} iconClass="bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300" label="Recordings" value={s.data.recordings} />
        <Kpi idx={5} icon={<Users size={15} />} label="Leads Called" value={s.data.leads_called} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card idx={1} title="Call Trend (30 days)" className="lg:col-span-2">
          {s.data.trend.length ? (
            <div className="h-64">
              <ResponsiveContainer>
                <LineChart data={Object.values(days)}>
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
          ) : (
            <p className="py-14 text-center text-sm text-muted">No calls in this period.</p>
          )}
        </Card>

        <Card idx={2} title="Agent Performance">
          {(s.data.agents || []).length ? (
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {s.data.agents.map((a: any) => (
                <div key={a.name} className="flex items-center justify-between border-b border-border/60 py-2 last:border-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{a.name}</p>
                    <p className="text-xs text-muted">
                      {a.total} calls · {a.connected} connected · {dur(a.talk)}
                    </p>
                  </div>
                  <div className="ml-2 text-right">
                    <span className="font-mono text-sm font-bold">{a.total ? Math.round((a.connected * 100) / a.total) : 0}%</span>
                    <p className="text-[10px] text-muted">rate</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-14 text-center text-sm text-muted">No agent call activity yet.</p>
          )}
        </Card>
      </div>

      <Card idx={3} title="Domestic / GCC / International">
        <Table
          cols={["Region", "Calls", "Connected", "Talk Time"]}
          empty="No calls."
          rows={s.data.geo.map((g: any) => [g.g, g.total, g.connected, dur(g.talk)])}
        />
      </Card>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">Call Log</h3>
          <div className="flex flex-wrap gap-2">
            <select className="input w-full sm:max-w-40" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">All methods</option>
              <option value="exotel">Exotel Cloud</option>
              <option value="webrtc">Browser WebRTC</option>
              <option value="android_sim">Android SIM</option>
            </select>
            <select className="input w-full sm:max-w-40" value={out} onChange={(e) => setOut(e.target.value)}>
              <option value="">All outcomes</option>
              {["connected", "no answer", "busy", "failed"].map((o) => <option key={o}>{o}</option>)}
            </select>
            <select className="input w-full sm:max-w-40" value={dir} onChange={(e) => setDir(e.target.value)}>
              <option value="">In + out</option>
              <option value="inbound">Inbound</option>
              <option value="outbound">Outbound</option>
            </select>
          </div>
        </div>
        <Table
          cols={["Time", "Lead", "Agent", "Method", "Direction", "Outcome", "Duration", "Recording / AI"]}
          empty="No calls match. Log calls from Lead Details, connect Exotel/WebRTC, or sync from your Android app."
          rows={(l.data?.data || []).map((c: any) => [
            fdate(c.started_at),
            c.lead_id ? (
              <Link key="ln" href={`/leads?lead=${c.lead_id}`} className="font-semibold text-brand hover:underline">
                {c.lead_name || c.to_number}
              </Link>
            ) : (
              c.lead_name || c.to_number
            ),
            c.agent_name || "—",
            <span key="m" className="chip text-[11px]">{METHOD_LABEL[c.call_method] || c.call_method || "Exotel"}</span>,
            c.direction,
            <span key="o" className="chip">{c.outcome}</span>,
            dur(c.duration_sec),
            <div key="rec" className="flex flex-wrap items-center gap-1.5">
              {c.has_recording ? <AudioPlayer id={c.id} /> : null}
              {c.has_transcript && (
                <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setViewCall(c)}>
                  Transcript
                </button>
              )}
              {!c.has_recording && !c.has_transcript && "—"}
            </div>,
          ])}
        />
        <Pager page={page} total={l.data?.total || 0} per={50} set={setPage} />
      </div>

      <Modal open={logModal} onClose={() => setLogModal(false)} title="Log WebRTC / Android SIM Call">
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Lead Phone *"><input className="input" placeholder="+9198..." value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="Lead Name"><input className="input" placeholder="Optional" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Method">
              <select className="input" value={form.call_method} onChange={(e) => setForm({ ...form, call_method: e.target.value })}>
                <option value="android_sim">Android SIM</option>
                <option value="webrtc">Browser WebRTC</option>
              </select>
            </Field>
            <Field label="Direction">
              <select className="input" value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}>
                <option value="outbound">Outbound</option>
                <option value="inbound">Inbound</option>
              </select>
            </Field>
            <Field label="Outcome">
              <select className="input" value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })}>
                <option value="connected">Connected</option>
                <option value="no answer">No answer</option>
                <option value="busy">Busy</option>
                <option value="failed">Failed</option>
              </select>
            </Field>
          </div>
          <Field label="Duration (seconds)">
            <input type="number" className="input" value={form.duration_sec} onChange={(e) => setForm({ ...form, duration_sec: e.target.value })} />
          </Field>
          <Field label="Notes"><textarea className="input" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <Field label="Transcript (optional)"><textarea className="input" rows={2} value={form.transcript} onChange={(e) => setForm({ ...form, transcript: e.target.value })} /></Field>
          <button
            className="btn btn-brand w-full justify-center"
            onClick={async () => {
              setErr("");
              try {
                await api(form.call_method === "webrtc" ? "/calls/webrtc-log" : "/calls/mobile-ingest", {
                  method: "POST",
                  body: { ...form, duration_sec: Number(form.duration_sec) || 0 },
                });
                playSound("save");
                setLogModal(false);
                s.reload();
                l.reload();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            Save Call Record
          </button>
        </div>
      </Modal>

      <Modal open={!!viewCall} onClose={() => setViewCall(null)} title={`Transcript · ${viewCall?.lead_name || viewCall?.to_number || ""}`} wide>
        {viewCall && (
          <div className="space-y-3 text-sm">
            {viewCall.translated_text && (
              <div>
                <h4 className="mb-1 text-xs font-bold uppercase text-muted">AI Translation</h4>
                <div className="whitespace-pre-wrap rounded-xl border border-border bg-subtle/50 p-3 text-xs">{viewCall.translated_text}</div>
              </div>
            )}
            {viewCall.transcript && (
              <div>
                <h4 className="mb-1 text-xs font-bold uppercase text-muted">Original Transcript</h4>
                <div className="whitespace-pre-wrap rounded-xl border border-border bg-subtle/50 p-3 text-xs">{viewCall.transcript}</div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
