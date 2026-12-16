"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Download, Printer, Sparkles, FileText, Trash2 } from "lucide-react";
import { PageHeader, Tabs, Card, Kpi, Table, RangeBar, rq, Empty, Loading } from "@/components/ui";
import { useApi, api, dur, fdate, download, inr } from "@/lib/api";
const AudioPlayer = dynamic(() => import("@/components/AudioPlayer"), { ssr: false });
const CallTranscriptModal = dynamic(() => import("@/components/CallTranscriptModal"), { ssr: false });

const TABS = [
  ["pulse", "Pulse"],
  ["conversion", "Conversion"],
  ["calls", "Calls"],
  ["call-analysis", "Call Analysis"],
  ["agent-analysis", "Agent Analysis"],
  ["work-activity", "Work activity"],
  ["team", "Team"],
  ["audit", "Audit"],
].map(([id, label]) => ({ id, label }));

function R() {
  const sp = useSearchParams();
  const [t, setT] = useState(sp.get("tab") || "pulse");
  const [range, setRange] = useState("30d");
  const [busyCall, setBusyCall] = useState("");
  const [viewCall, setViewCall] = useState<any>(null);
  const r = rq(range);

  useEffect(() => {
    const qTab = sp.get("tab");
    if (qTab && TABS.some((x) => x.id === qTab)) setT(qTab);
  }, [sp]);

  const pulse = useApi<any>(t === "pulse" ? "/reports/pulse?" + r : null);
  const conv = useApi<any>(t === "conversion" ? "/dashboards/sales?" + r : null);
  const calls = useApi<any>(t === "calls" ? "/calls/summary?" + r : null);
  const queue = useApi<any>(t === "call-analysis" ? "/calls/analysis/queue?" + r : null);
  const aa = useApi<any[]>(t === "agent-analysis" ? "/reports/agent-analysis?" + r : null);
  const wa = useApi<any>(t === "work-activity" ? "/reports/work-activity?" + r : null);
  const team = useApi<any[]>(t === "team" ? "/reports/team?" + r : null);
  const audit = useApi<any[]>(t === "audit" ? "/reports/audit?" + r : null);

  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="Reports"
        sub="Pulse, calls, AI analysis, team and audit"
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => download("/reports/pulse.csv?" + r, "pulse-report.csv")}>
              <Download size={14} /> CSV
            </button>
            <button className="btn btn-ghost" onClick={() => window.print()}>
              <Printer size={14} /> Print
            </button>
          </>
        }
      />
      <Tabs tabs={TABS} value={t} onChange={setT} />
      <RangeBar value={range} onChange={setRange} options={["today", "yesterday", "7d", "30d", "month", "90d", "all"]} />

      {t === "pulse" &&
        (pulse.data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <Kpi dark idx={0} label="Won" value={pulse.data.leads.won} />
              <Kpi idx={1} label="Lost" value={pulse.data.leads.lost} />
              <Kpi idx={2} label="Active" value={pulse.data.leads.active} />
              <Kpi idx={3} label="Call Pulse" value={pulse.data.calls.total} hint={`${pulse.data.calls.connected} connected · ${dur(pulse.data.calls.talk)}`} />
              <Kpi idx={4} label="WhatsApp Pulse" value={pulse.data.whatsapp.received} hint={`${pulse.data.whatsapp.sent} sent`} />
              <Kpi idx={5} label="Avg Close Time" value={pulse.data.avgCloseDays ? pulse.data.avgCloseDays + "d" : "—"} hint={`${pulse.data.overdue} overdue tasks`} />
            </div>

            <Card idx={2} title={`⚠ At-Risk Leads (${pulse.data.atRisk.length}) — Silent 3+ days`}>
              <Table
                cols={["Lead", "Phone", "Stage", "Owner", "Silent"]}
                empty="No at-risk leads."
                rows={pulse.data.atRisk.map((l: any) => [
                  <Link key="n" href={`/leads?lead=${l.id}`} className="font-semibold text-brand hover:underline">
                    {l.name || l.phone}
                  </Link>,
                  <span key="p" className="font-mono text-xs">{l.phone || "—"}</span>,
                  <span key="s" className="chip">{l.stage}</span>,
                  l.owner || "Unassigned",
                  <span key="d" className="font-mono font-semibold text-amber-700 dark:text-amber-300">{l.silent_days}d</span>,
                ])}
              />
            </Card>
          </div>
        ) : (
          <Loading />
        ))}

      {t === "conversion" &&
        (conv.data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Kpi dark label="Leads" value={conv.data.cur?.leads ?? 0} />
              <Kpi label="Admissions" value={conv.data.cur?.admissions ?? 0} />
              <Kpi
                label="Conversion Rate"
                value={conv.data.cur?.leads ? ((100 * (conv.data.cur?.admissions || 0)) / conv.data.cur.leads).toFixed(1) + "%" : "0%"}
              />
              <Kpi label="Realized Revenue" value={inr(conv.data.cur?.revenue ?? 0)} />
            </div>
            <Card title="Channel Conversion Attribution">
              <Table
                cols={["Source", "Leads", "Chats", "Conversions", "Conv %"]}
                empty="No channel conversions yet."
                rows={(conv.data.channels || []).map((c: any) => [
                  c.source || "unknown",
                  c.leads,
                  c.chats,
                  c.conv,
                  c.leads ? ((100 * c.conv) / c.leads).toFixed(1) + "%" : "0%",
                ])}
              />
            </Card>
          </div>
        ) : (
          <Loading />
        ))}

      {t === "calls" &&
        (calls.data ? (
          calls.data.total ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Kpi dark label="Total calls" value={calls.data.total} />
                <Kpi label="Connected" value={`${calls.data.connected} (${calls.data.connectRate}%)`} />
                <Kpi label="Missed / no answer" value={calls.data.missed} />
                <Kpi label="Talk time" value={dur(calls.data.talk)} />
              </div>
              <Card title="Domestic / GCC / International Summary">
                <Table
                  cols={["Region", "Calls", "Connected", "Talk time"]}
                  rows={(calls.data.geo || []).map((g: any) => [g.g, g.total, g.connected, dur(g.talk)])}
                />
              </Card>
              <Card title="By Agent">
                <Table
                  cols={["Agent", "Calls", "Connected", "Talk time"]}
                  rows={(calls.data.agents || []).map((a: any) => [a.name, a.total, a.connected, dur(a.talk)])}
                />
              </Card>
            </div>
          ) : (
            <Card>
              <Empty text="No calls in this period." cta="Connect Exotel in Settings → Exotel" />
            </Card>
          )
        ) : (
          <Loading />
        ))}

      {t === "call-analysis" &&
        (queue.data ? (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              {queue.data.completed} analysed · {queue.data.queued} queued
            </p>
            <Table
              cols={["Time", "Lead", "Agent", "Method", "Duration", "Status", "Transcript", "Recording"]}
              empty="No recorded or transcribed calls in this period."
              rows={queue.data.data.map((c: any) => [
                fdate(c.started_at),
                c.lead_name || c.phone,
                c.agent_name || "—",
                <span key="m" className="chip text-[11px]">{c.call_method === "android_sim" ? "Android SIM" : c.call_method === "webrtc" ? "WebRTC" : "Exotel"}</span>,
                dur(c.duration_sec),
                c.status === "done" ? (
                  <div key="st" className="space-y-0.5 text-[11px]">
                    <div className="font-bold">Score {c.analysis?.score ?? "—"}</div>
                    <div className="text-muted">
                      P:{c.analysis?.professional ?? c.analysis?.score ?? "—"} · H:{c.analysis?.happiness ?? c.analysis?.score ?? "—"} · S:{c.analysis?.service ?? c.analysis?.score ?? "—"}
                    </div>
                  </div>
                ) : (
                  c.status
                ),
                <button
                  key="tr"
                  type="button"
                  onClick={() => setViewCall(c)}
                  className="block max-w-56 cursor-pointer text-left text-xs text-muted hover:text-foreground"
                >
                  <span className="block truncate">{c.translated_text || c.transcript || "Open transcript / translate"}</span>
                  {c.transcript_language && (
                    <span className="text-[10px] font-semibold text-brand">{c.transcript_language} · View full →</span>
                  )}
                </button>,
                <div key="a" className="flex min-w-[200px] flex-wrap items-center gap-1.5">
                  <AudioPlayer id={c.id} />
                  <button
                    type="button"
                    title="Open Transcript, Translate & Scores"
                    aria-label="Open Transcript, Translate & Scores"
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-muted transition hover:bg-subtle hover:text-foreground"
                    onClick={() => setViewCall(c)}
                  >
                    <FileText size={14} />
                  </button>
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
                      try {
                        await api(c.has_recording ? `/calls/${c.id}/recording` : `/calls/${c.id}`, { method: "DELETE" });
                        queue.reload();
                      } catch (e: any) {
                        alert(e.message);
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                  {c.status !== "done" && (
                    <button
                      type="button"
                      disabled={busyCall === c.id}
                      className="btn btn-brand h-8 shrink-0 whitespace-nowrap px-2.5 text-xs"
                      onClick={async () => {
                        setBusyCall(c.id);
                        try {
                          await api(`/calls/${c.id}/transcribe`, { method: "POST", body: { force: true, score: true } });
                          queue.reload();
                        } catch (e: any) {
                          alert(e.message);
                        } finally {
                          setBusyCall("");
                        }
                      }}
                    >
                      <Sparkles size={12} />
                      <span className="hidden sm:inline">{busyCall === c.id ? "Transcribing…" : "Transcribe & Score"}</span>
                      <span className="sm:hidden">{busyCall === c.id ? "…" : "Transcribe"}</span>
                    </button>
                  )}
                </div>,
              ])}
            />
          </div>
        ) : (
          <Loading />
        ))}

      {t === "agent-analysis" && (
        <Table
          cols={["Agent", "Score", "Calls analysed", "Avg conversion %", "Positive %"]}
          empty="No agents."
          rows={(aa.data || []).map((a) => [a.full_name, a.score ?? "—", a.analyzed, a.avg_conversion ?? "—", a.positive_pct ?? "—"])}
        />
      )}

      {t === "work-activity" &&
        wa.data && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Kpi
                dark
                label="Online now"
                value={wa.data.online?.length || 0}
                hint={(wa.data.online || []).map((o: any) => `${o.full_name}${o.break_kind ? ` (${o.break_kind} break)` : ""}`).join(", ")}
              />
              <Kpi label="Active Time" value={dur(wa.data.totals?.active || 0)} />
              <Kpi label="Break Time" value={dur(wa.data.totals?.breaks || 0)} />
              <Kpi label="Idle / Away" value={`${dur(wa.data.totals?.idle || 0)} / ${dur(wa.data.totals?.away || 0)}`} />
              <Kpi
                label="Over-1h Breaks"
                value={(wa.data.breaks || []).filter((b: any) => b.over_1h).length}
                hint={`${wa.data.totals?.tabs || 0} tab switches`}
              />
            </div>

            <Card title="Employee Time, Breaks &amp; Performance">
              <Table
                cols={["Member", "Role", "Status", "Active", "Break", "Idle / Away", "Leads", "Calls (Conn.)", "Talk", "Won", "WA Sent", "AI Score"]}
                empty="No active team members."
                rows={(wa.data.teamPerformance || []).map((u: any) => [
                  <b key="n">{u.full_name}</b>,
                  <span key="r" className="capitalize text-muted">{String(u.role || "").replace("_", " ")}</span>,
                  u.current_break_kind ? (
                    <span key="st" className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold capitalize text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                      On {u.current_break_kind} break
                    </span>
                  ) : u.current_state ? (
                    <span key="st" className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold capitalize text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                      {u.current_state}
                    </span>
                  ) : (
                    <span key="st" className="text-xs text-muted">Offline</span>
                  ),
                  dur(u.active_sec || 0),
                  dur(u.break_sec || 0),
                  `${dur(u.idle_sec || 0)} / ${dur(u.away_sec || 0)}`,
                  u.leads ?? 0,
                  `${u.calls ?? 0} (${u.connected ?? 0})`,
                  dur(u.talk_sec || 0),
                  u.won ?? 0,
                  u.wa_sent ?? 0,
                  u.ai_score != null ? `${u.ai_score}` : "—",
                ])}
              />
            </Card>

            <Card title="Break Log (Food · Break · Other)">
              <Table
                cols={["Member", "Break Type", "Started", "Ended", "Duration", "Alert"]}
                empty="No breaks logged in this period."
                rows={(wa.data.breaks || []).map((b: any) => [
                  b.full_name,
                  <span key="bk" className="chip capitalize text-[11px]">{b.break_kind || "break"}</span>,
                  fdate(b.started_at),
                  b.ended_at ? fdate(b.ended_at) : <span key="on" className="font-semibold text-amber-600">Ongoing</span>,
                  dur(b.duration_sec || 0),
                  b.over_1h ? (
                    <span key="ov" className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-950/50 dark:text-red-300">
                      &gt; 1 hour
                    </span>
                  ) : (
                    "—"
                  ),
                ])}
              />
            </Card>

            <Card title="Daily Time Breakdown">
              <Table
                cols={["Day", "Member", "Active", "Break", "Idle", "Away", "Tab switches"]}
                empty="No work-activity data yet."
                rows={(wa.data.daily || []).map((d: any) => [
                  new Date(d.day).toLocaleDateString("en-IN"),
                  d.full_name,
                  dur(d.active_sec || 0),
                  dur(d.break_sec || 0),
                  dur(d.idle_sec || 0),
                  dur(d.away_sec || 0),
                  d.tab_switches ?? 0,
                ])}
              />
            </Card>
          </div>
        )}

      {t === "team" && (
        <Table
          cols={["Member", "Leads", "Won", "Calls", "Connected", "Talk", "WA sent", "Tasks done", "Overdue"]}
          empty="No data."
          rows={(team.data || []).map((u) => [u.full_name, u.leads, u.won, u.calls, u.connected, dur(u.talk_sec), u.wa_sent, u.tasks_done, u.overdue])}
        />
      )}

      {t === "audit" && (
        <Table
          cols={["When", "User", "Action", "Entity", "Details"]}
          empty="No audit entries."
          rows={(audit.data || []).map((a) => [
            fdate(a.created_at),
            a.user_name || "system",
            a.action,
            a.entity || "—",
            a.changed_fields ? JSON.stringify(a.changed_fields).slice(0, 60) : "—",
          ])}
        />
      )}
      <CallTranscriptModal
        call={viewCall}
        open={!!viewCall}
        onClose={() => setViewCall(null)}
        onUpdated={(updated) => {
          setViewCall(updated);
          queue.reload();
        }}
      />
    </div>
  );
}

export default function P() {
  return (
    <Suspense>
      <R />
    </Suspense>
  );
}
