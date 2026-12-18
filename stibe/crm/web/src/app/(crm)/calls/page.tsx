"use client";
import { useState } from "react";
import Link from "next/link";
import { Phone, PhoneCall, PhoneMissed, Clock, Mic, Users, Plus, Headphones, Smartphone, Sparkles, FileText, Trash2 } from "lucide-react";
import { PageHeader, Kpi, Card, RangeBar, rq, Table, Pager, Loading, Modal, Field, ErrorBox, Tabs } from "@/components/ui";
import { useApi, api, dur, fdate, download } from "@/lib/api";
import dynamic from "next/dynamic";
import { playSound } from "@/lib/sound";
import AudioPlayer from "@/components/AudioPlayer";
import CallButton from "@/components/CallButton";
const CallTranscriptModal = dynamic(() => import("@/components/CallTranscriptModal"), { ssr: false });

const CallsTrendLine = dynamic(() => import("@/components/AnalyticsCharts").then((m) => m.CallsTrendLine), { ssr: false, loading: () => <div className="h-64 animate-pulse rounded-2xl bg-subtle/60" /> });

const METHOD_LABEL: Record<string, string> = {
  exotel: "Exotel Cloud",
  webrtc: "Browser WebRTC",
  android_sim: "Android SIM",
};

const OUTCOME_BADGE: Record<string, string> = {
  connected: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  answered: "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  "no answer": "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  no_answer: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  busy: "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300",
  missed: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  failed: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  voicemail: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
};

export default function Calls() {
  const [range, setRange] = useState("30d");
  const [page, setPage] = useState(0);
  const [out, setOut] = useState("");
  const [dir, setDir] = useState("");
  const [method, setMethod] = useState("");
  const [logTab, setLogTab] = useState("logs");
  const [dialPage, setDialPage] = useState(0);
  const [quickNum, setQuickNum] = useState("");
  const [logModal, setLogModal] = useState(false);
  const [viewCall, setViewCall] = useState<any>(null);
  const [sttBusy, setSttBusy] = useState("");
  const [err, setErr] = useState("");
  const [form, setForm] = useState({ phone: "", name: "", call_method: "android_sim", direction: "outbound", outcome: "connected", duration_sec: "60", notes: "", transcript: "", translated_text: "" });
  const r = rq(range);
  const s = useApi<any>("/calls/summary?" + r);
  const methods = useApi<any>("/calls/methods");
  const dialHist = useApi<any>(logTab === "dial_history" ? `/calls/dial?page=${dialPage}&limit=15` : null);
  const l = useApi<any>(
    `/calls?${r}&page=${page}&limit=15${out ? "&outcome=" + encodeURIComponent(out) : ""}${dir ? "&direction=" + encodeURIComponent(dir) : ""}${method ? "&method=" + encodeURIComponent(method) : ""}`
  );

  const sd = s.data || { total: "—", outbound: 0, inbound: 0, connected: "—", connectRate: 0, missed: "—", talk: 0, recordings: "—", leads_called: "—", trend: [], agents: [], geo: [] };
  const days: any = {};
  (sd.trend || []).forEach((t: any) => {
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
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50/50 px-3 py-1 dark:border-emerald-800 dark:bg-emerald-950/30">
            <Smartphone size={12} className="text-emerald-600" />
            <span>Android Click-to-Call:</span>
            <b>
              {!methods.data
                ? "Checking…"
                : methods.data.push_dial?.enabled
                ? `${methods.data.push_dial.dialable_devices} phone(s) ready`
                : "Disabled"}
            </b>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1">
            <span>R2 Storage:</span>
            <b>{!methods.data ? "…" : methods.data.android_sim?.r2_ready ? "Connected" : "Setup"}</b>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1">
            <PhoneCall size={12} className="text-blue-600" />
            <span>Exotel:</span>
            <b>{!methods.data ? "…" : methods.data.exotel?.enabled ? "Active" : "Off"}</b>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1">
            <Headphones size={12} className="text-violet-600" />
            <span>WebRTC:</span>
            <b>{!methods.data ? "…" : methods.data.webrtc?.enabled ? "Active" : "Off"}</b>
          </span>
        </div>
        <div className="flex w-full items-start gap-2 sm:w-auto">
          <input
            className="input h-9 w-full sm:w-44 text-xs"
            placeholder="Quick dial (+91...)"
            value={quickNum}
            onChange={(e) => setQuickNum(e.target.value)}
          />
          {quickNum.trim().length >= 3 && (
            <div className="w-48">
              <CallButton number={quickNum.trim()} knownLead={false} compact onStateChange={() => dialHist.reload()} />
            </div>
          )}
        </div>
      </div>
      <RangeBar value={range} onChange={setRange} options={["today", "yesterday", "7d", "30d", "month", "90d", "all"]} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi dark idx={0} icon={<Phone size={15} />} label="Total Calls" value={sd.total} hint={`${sd.outbound} out · ${sd.inbound} in`} />
        <Kpi idx={1} icon={<PhoneCall size={15} />} iconClass="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300" label="Connected" value={sd.connected} hint={`${sd.connectRate}% rate`} />
        <Kpi idx={2} icon={<PhoneMissed size={15} />} iconClass="bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300" label="Missed / Busy" value={sd.missed} />
        <Kpi idx={3} icon={<Clock size={15} />} iconClass="bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300" label="Total Talk Time" value={s.data ? dur(sd.talk) : "—"} />
        <Kpi idx={4} icon={<Mic size={15} />} iconClass="bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300" label="Recordings" value={sd.recordings} />
        <Kpi idx={5} icon={<Users size={15} />} label="Leads Called" value={sd.leads_called} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card idx={1} title="Call Trend (30 days)" className="lg:col-span-2">
          {!s.data ? (
            <div className="h-64 animate-pulse rounded-2xl bg-subtle/60" />
          ) : sd.trend.length ? (
            <CallsTrendLine data={Object.values(days)} />
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-muted">No calls in this period.</div>
          )}
        </Card>

        <Card idx={2} title="Agent Performance">
          {(sd.agents || []).length ? (
            <div className="h-64 space-y-2 overflow-y-auto pr-1">
              {sd.agents.map((a: any) => (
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
          ) : !s.data ? (
            <div className="h-64 animate-pulse rounded-2xl bg-subtle/60" />
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-muted">No agent call activity yet.</div>
          )}
        </Card>
      </div>

      <Card idx={3} title="Domestic / GCC / International">
        <Table
          cols={["Region", "Calls", "Connected", "Talk Time"]}
          empty="No calls."
          rows={sd.geo.map((g: any) => [g.g, g.total, g.connected, dur(g.talk)])}
        />
      </Card>

      <div className="space-y-3">
        <Tabs
          value={logTab}
          onChange={setLogTab}
          tabs={[
            { id: "logs", label: "Call Log" },
            { id: "dial_history", label: "Dial History" },
          ]}
        />
        {logTab === "logs" ? (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:max-w-lg sm:ml-auto">
              <select className="input h-9 !py-1.5 text-xs" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">All methods</option>
                <option value="exotel">Exotel Cloud</option>
                <option value="webrtc">Browser WebRTC</option>
                <option value="android_sim">Android SIM</option>
              </select>
              <select className="input h-9 !py-1.5 text-xs" value={out} onChange={(e) => setOut(e.target.value)}>
                <option value="">All outcomes</option>
                {["connected", "no answer", "busy", "failed"].map((o) => <option key={o}>{o}</option>)}
              </select>
              <select className="input h-9 !py-1.5 text-xs" value={dir} onChange={(e) => setDir(e.target.value)}>
                <option value="">In + out</option>
                <option value="inbound">Inbound</option>
                <option value="outbound">Outbound</option>
              </select>
            </div>
            <Table
              serverPaginated
              pageKey={page}
              cols={["Time", "Lead", "Agent", "Method", "Direction", "Outcome", "Duration", "Recording / AI"]}
              empty="No calls match. Click Call on any lead or sync from your Android app."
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
                <div key="m" className="flex flex-wrap gap-1">
                  <span className="chip text-[11px]">{METHOD_LABEL[c.call_method] || c.call_method || "Exotel"}</span>
                  {c.dial_requested_by && (
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                      Started from website by {c.dial_requested_by}
                    </span>
                  )}
                </div>,
                c.direction,
                <span key="o" className={`chip capitalize ${OUTCOME_BADGE[String(c.outcome || "").toLowerCase()] || ""}`}>{c.outcome}</span>,
                dur(c.duration_sec),
                <div key="rec" className="flex min-w-[200px] flex-wrap items-center gap-1.5">
                  {c.has_recording ? <AudioPlayer id={c.id} /> : null}
                  {c.has_recording && !c.has_transcript && (
                    <button
                      type="button"
                      disabled={sttBusy === c.id}
                      className="btn btn-brand h-8 shrink-0 whitespace-nowrap px-2.5 text-xs"
                      onClick={async () => {
                        setSttBusy(c.id);
                        setErr("");
                        try {
                          await api(`/calls/${c.id}/transcribe`, { method: "POST", body: { force: true, score: true } });
                          playSound("save");
                          l.reload();
                        } catch (e: any) {
                          setErr(e.message);
                        } finally {
                          setSttBusy("");
                        }
                      }}
                    >
                      <Sparkles size={12} />
                      <span className="hidden sm:inline">{sttBusy === c.id ? "Transcribing…" : "Transcribe & Score"}</span>
                      <span className="sm:hidden">{sttBusy === c.id ? "…" : "Transcribe"}</span>
                    </button>
                  )}
                  {c.analysis?.score !== undefined && (
                    <span className="chip text-[10px] font-bold">
                      {c.analysis.score} · P:{c.analysis.professional ?? c.analysis.score} H:{c.analysis.happiness ?? c.analysis.score} S:{c.analysis.service ?? c.analysis.score}
                    </span>
                  )}
                  {(c.has_transcript || c.has_recording) && (
                    <button
                      type="button"
                      title="Open Transcript, Translate & Scores"
                      aria-label="Open Transcript, Translate & Scores"
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-muted transition hover:bg-subtle hover:text-foreground"
                      onClick={() => setViewCall(c)}
                    >
                      <FileText size={14} />
                    </button>
                  )}
                  {(c.has_recording || c.has_transcript || c.call_method === "android_sim") && (
                    <button
                      type="button"
                      title={c.has_recording ? "Delete recording audio file from storage" : "Delete call record"}
                      aria-label={c.has_recording ? "Delete recording audio" : "Delete call record"}
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-muted transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      onClick={async () => {
                        const msg = c.has_recording
                          ? "Delete this recording audio file permanently from storage?"
                          : "Delete this call record permanently?";
                        if (!confirm(msg)) return;
                        setErr("");
                        try {
                          await api(c.has_recording ? `/calls/${c.id}/recording` : `/calls/${c.id}`, { method: "DELETE" });
                          playSound("click");
                          l.reload();
                          s.reload();
                        } catch (e: any) {
                          setErr(e.message);
                        }
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                  {!c.has_recording && !c.has_transcript && "—"}
                </div>,
              ])}
            />
            <Pager page={page} total={l.data?.total || 0} per={15} set={setPage} />
          </>
        ) : (
          <>
            <Table
              serverPaginated
              pageKey={dialPage}
              cols={["Time", "Number", "Contact", "Device", "Requested By", "Status", "Reason"]}
              empty="No Click-to-Call commands sent yet."
              rows={(dialHist.data?.data || []).map((c: any) => [
                fdate(c.createdAt),
                <span key="num" className="font-mono text-xs">{c.number}</span>,
                c.contactName || "—",
                c.deviceName,
                c.requesterName,
                <span key="st" className="chip text-[11px] capitalize">{c.status}</span>,
                <span key="rs" className="text-xs text-muted">{c.reason || "—"}</span>,
              ])}
            />
            <Pager page={dialPage} total={dialHist.data?.total || 0} per={15} set={setDialPage} />
          </>
        )}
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

      <CallTranscriptModal
        call={viewCall}
        open={!!viewCall}
        onClose={() => setViewCall(null)}
        onUpdated={(updated) => {
          setViewCall(updated);
          l.reload();
        }}
      />
    </div>
  );
}
