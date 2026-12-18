"use client";
import { useEffect, useState } from "react";
import { BookOpen, Plus, Search, Trash2, GitBranch, Workflow, RefreshCw, Bot } from "lucide-react";
import { Field, Loading, Table } from "@/components/ui";
import { useApi, api, fdate } from "@/lib/api";
import { playSound } from "@/lib/sound";

export function KnowledgeBasePanel() {
  const docs = useApi<any[]>("/knowledge");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("courses_fees");
  const [content, setContent] = useState("");
  const [testQ, setTestQ] = useState("");
  const [hits, setHits] = useState<any[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const addDoc = async () => {
    setBusy(true);
    setMsg("");
    try {
      await api("/knowledge", { method: "POST", body: { title, category, source_type: "text", content } });
      playSound("save");
      setTitle("");
      setContent("");
      setMsg("Document indexed into RAG Knowledge Base ✓");
      docs.reload();
    } catch (e: any) {
      setMsg("⚠ " + e.message);
    } finally {
      setBusy(false);
    }
  };

  const runSearch = async () => {
    if (!testQ.trim()) return;
    try {
      const r = await api<{ results: any[] }>("/knowledge/search", { method: "POST", body: { query: testQ } });
      setHits(r.results || []);
    } catch (e: any) {
      setMsg("⚠ " + e.message);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <BookOpen size={15} className="text-brand" /> Add Document / FAQ / Brochure Text
        </div>
        <p className="text-muted">
          Documents added here are chunked, indexed, and retrieved automatically by <b>Naume Bot AI</b> and <b>WhatsApp AI Auto-Reply</b>.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input className="input sm:col-span-2" placeholder="Title (e.g. Fee Structure & Batches 2026)" value={title} onChange={(e) => setTitle(e.target.value)} />
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="courses_fees">Courses &amp; Fees</option>
            <option value="sales_scripts">Sales Scripts</option>
            <option value="policies">Policies &amp; FAQ</option>
            <option value="general">General</option>
          </select>
        </div>
        <textarea className="input" rows={4} placeholder="Paste brochure text, FAQ answers, fee slabs, branch timings…" value={content} onChange={(e) => setContent(e.target.value)} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="btn btn-ghost cursor-pointer">
            Upload .txt / .md / .csv
            <input
              hidden
              type="file"
              accept=".txt,.md,.csv,.json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (!title) setTitle(f.name);
                setContent(await f.text());
              }}
            />
          </label>
          <button type="button" disabled={busy || !title.trim() || !content.trim()} className="btn btn-brand" onClick={addDoc}>
            <Plus size={13} /> {busy ? "Indexing…" : "Add to Knowledge Base"}
          </button>
        </div>
        {msg && <p className="text-xs text-muted">{msg}</p>}
      </div>

      <div className="rounded-2xl border border-border bg-card p-4 space-y-2.5">
        <div className="text-sm font-bold">Test RAG Retrieval</div>
        <div className="flex gap-2">
          <input className="input flex-1" placeholder="Ask a test question (e.g. Tourist visa processing fee?)" value={testQ} onChange={(e) => setTestQ(e.target.value)} />
          <button type="button" className="btn btn-ghost" onClick={runSearch}>
            <Search size={13} /> Search
          </button>
        </div>
        {hits && (
          <div className="space-y-2 pt-1">
            {hits.length ? (
              hits.map((h) => (
                <div key={h.chunkId} className="rounded-xl border border-border bg-subtle/40 p-2.5">
                  <div className="mb-1 flex items-center justify-between font-semibold">
                    <span>{h.title} ({h.category})</span>
                    <span className="font-mono text-[10px] text-muted">score {h.score}</span>
                  </div>
                  <p className="text-muted">{h.snippet}</p>
                </div>
              ))
            ) : (
              <p className="text-muted">No matching chunks found.</p>
            )}
          </div>
        )}
      </div>

      <Table
        cols={["Title", "Category", "Chunks", "Added", ""]}
        empty="No knowledge base documents yet."
        rows={(docs.data || []).map((d) => [
          <span key="t"><b>{d.title}</b><span className="block max-w-md truncate text-[11px] text-muted">{d.preview}</span></span>,
          <span key="c" className="chip">{d.category}</span>,
          `${d.chunk_count} (${d.embedded_chunks} vec)`,
          fdate(d.created_at),
          <button key="del" className="text-red-600 hover:underline" onClick={() => api("/knowledge/" + d.id, { method: "DELETE" }).then(() => docs.reload())}>
            <Trash2 size={13} />
          </button>,
        ])}
      />
    </div>
  );
}

export function LeadRoutingPanel() {
  const routing = useApi<any>("/settings/routing");
  const team = useApi<any>("/team");
  const [f, setF] = useState<any>({ user_id: "", campaign: "", source: "", form_name: "", priority: 10 });
  const [msg, setMsg] = useState("");

  if (!routing.data) return <Loading />;
  const cfg = routing.data.config || {};

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <GitBranch size={15} className="text-brand" /> Automatic Lead Assignment
        </div>
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-subtle/40 px-3 py-2 font-semibold">
          <input
            type="checkbox"
            checked={Boolean(cfg.auto_round_robin)}
            onChange={(e) =>
              api("/settings/routing/config", { method: "PUT", body: { ...cfg, auto_round_robin: e.target.checked } }).then(() => {
                playSound("save");
                routing.reload();
              })
            }
          />
          <span>Enable fair Round-Robin fallback for unassigned inbound leads (Web Forms, WhatsApp, Meta, Calls)</span>
        </label>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select className="input" value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })}>
            <option value="">Select counselor *</option>
            {(team.data?.data || []).map((u: any) => (
              <option key={u.id} value={u.id}>{u.full_name} ({u.role})</option>
            ))}
          </select>
          <input className="input" placeholder="Source (e.g. web_form, facebook, whatsapp)" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
          <input className="input" placeholder="Campaign name (exact, optional)" value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })} />
          <input className="input" placeholder="Form name (optional)" value={f.form_name} onChange={(e) => setF({ ...f, form_name: e.target.value })} />
        </div>
        <button
          type="button"
          disabled={!f.user_id}
          className="btn btn-brand"
          onClick={async () => {
            setMsg("");
            try {
              await api("/settings/routing", { method: "POST", body: f });
              playSound("save");
              setF({ user_id: "", campaign: "", source: "", form_name: "", priority: 10 });
              routing.reload();
            } catch (e: any) {
              setMsg("⚠ " + e.message);
            }
          }}
        >
          <Plus size={13} /> Add Routing Rule
        </button>
        {msg && <p className="text-red-600">{msg}</p>}
      </div>

      <Table
        cols={["Counselor", "Source", "Campaign", "Form", "Priority", ""]}
        empty="No routing rules yet."
        rows={(routing.data.rules || []).map((r: any) => [
          <b>{r.user_name || r.user_id}</b>,
          r.source || "Any",
          r.campaign || "Any",
          r.form_name || "Any",
          r.priority,
          <button key="d" className="text-red-600" onClick={() => api("/settings/routing/" + r.id, { method: "DELETE" }).then(() => routing.reload())}>Remove</button>,
        ])}
      />
    </div>
  );
}

export function WhatsAppFlowsPanel() {
  const flows = useApi<any[]>("/whatsapp/flows");
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState("");
  const [steps, setSteps] = useState([{ prompt: "Hi! Which course or service are you looking for?", field_key: "course", media_url: "" }]);
  const [msg, setMsg] = useState("");

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Workflow size={15} className="text-brand" /> Visual WhatsApp Drip Flow Builder
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input className="input" placeholder="Flow name (e.g. Admissions Qualifier)" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input" placeholder="Trigger keyword (blank = first message from new lead)" value={trigger} onChange={(e) => setTrigger(e.target.value)} />
        </div>
        <div className="space-y-2">
          {steps.map((s, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-subtle/40 p-2.5 sm:grid-cols-3">
              <input className="input sm:col-span-2" placeholder={`Step ${idx + 1} message / question`} value={s.prompt} onChange={(e) => setSteps(steps.map((x, i) => (i === idx ? { ...x, prompt: e.target.value } : x)))} />
              <input className="input" placeholder="Save answer to field (e.g. course)" value={s.field_key} onChange={(e) => setSteps(steps.map((x, i) => (i === idx ? { ...x, field_key: e.target.value } : x)))} />
              <input className="input sm:col-span-3" placeholder="Optional PDF/Image URL to attach on this step" value={s.media_url} onChange={(e) => setSteps(steps.map((x, i) => (i === idx ? { ...x, media_url: e.target.value } : x)))} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setSteps([...steps, { prompt: "", field_key: `field_${steps.length + 1}`, media_url: "" }])}>
            <Plus size={13} /> Add Step
          </button>
          <button
            type="button"
            disabled={!name.trim()}
            className="btn btn-brand"
            onClick={async () => {
              setMsg("");
              try {
                await api("/whatsapp/flows", { method: "POST", body: { name, trigger, active: true, steps } });
                playSound("save");
                setName("");
                setTrigger("");
                setSteps([{ prompt: "Hi! Which course or service are you looking for?", field_key: "course", media_url: "" }]);
                flows.reload();
              } catch (e: any) {
                setMsg("⚠ " + e.message);
              }
            }}
          >
            Save Flow
          </button>
        </div>
        {msg && <p className="text-red-600">{msg}</p>}
      </div>

      <Table
        cols={["Flow", "Trigger", "Steps", "Status", ""]}
        empty="No WhatsApp flows yet."
        rows={(flows.data || []).map((f) => [
          <b>{f.name}</b>,
          f.trigger || "First inbound chat",
          (f.steps || []).length,
          <button key="a" className="chip" onClick={() => api("/whatsapp/flows/" + f.id, { method: "PATCH", body: { active: !f.active } }).then(() => flows.reload())}>{f.active ? "Active" : "Paused"}</button>,
          <button key="d" className="text-red-600" onClick={() => api("/whatsapp/flows/" + f.id, { method: "DELETE" }).then(() => flows.reload())}>Delete</button>,
        ])}
      />
    </div>
  );
}

export function AutomationsPanel() {
  const { data, reload } = useApi<any>("/settings/automation");
  const [f, setF] = useState<any>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (data) setF(data);
  }, [data]);
  if (!f) return <Loading />;

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-4 text-xs">
      <div className="flex items-center gap-2 text-sm font-bold">
        <Bot size={15} className="text-brand" /> Scheduled Automations &amp; Call Pipeline
      </div>
      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-subtle/40 px-3 py-2 font-semibold">
        <input type="checkbox" checked={Boolean(f.inactive_nudge_enabled)} onChange={(e) => setF({ ...f, inactive_nudge_enabled: e.target.checked })} />
        <span>Send inactivity alerts when open leads sit untouched</span>
      </label>
      <Field label="Inactive alert threshold (hours)">
        <input type="number" className="input max-w-44" placeholder="72" value={f.inactive_hours ?? 72} onChange={(e) => setF({ ...f, inactive_hours: Number(e.target.value) || 72 })} />
      </Field>
      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-subtle/40 px-3 py-2 font-semibold">
        <input type="checkbox" checked={Boolean(f.auto_transcribe_calls)} onChange={(e) => setF({ ...f, auto_transcribe_calls: e.target.checked })} />
        <span>Auto Speech-to-Text + AI Coaching when Android call audio is uploaded without a transcript</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Default Call Transcription Language">
          <select
            className="input"
            value={f.default_call_language || "auto"}
            onChange={(e) => setF({ ...f, default_call_language: e.target.value })}
          >
            <option value="auto">Auto-detect (Malayalam / English / others)</option>
            <option value="ml">Malayalam (ml)</option>
            <option value="en">English (en)</option>
            <option value="hi">Hindi (hi)</option>
            <option value="ta">Tamil (ta)</option>
            <option value="ar">Arabic (ar)</option>
          </select>
        </Field>
        <Field label="Default Auto-Translation Language">
          <select
            className="input"
            value={f.default_translation_language || ""}
            onChange={(e) => setF({ ...f, default_translation_language: e.target.value })}
          >
            <option value="">Off (Keep spoken language only)</option>
            <option value="English">English</option>
            <option value="Malayalam">Malayalam</option>
            <option value="Hindi">Hindi</option>
            <option value="Tamil">Tamil</option>
            <option value="Arabic">Arabic</option>
          </select>
        </Field>
        <Field label="Short-Call Skip Threshold (seconds)">
          <input
            type="number"
            className="input"
            placeholder="10"
            value={f.min_ai_duration_sec ?? 10}
            onChange={(e) => setF({ ...f, min_ai_duration_sec: Math.max(0, Number(e.target.value) || 0) })}
          />
        </Field>
      </div>
      <Field label="Organization AI Coaching Prompt Enhancement (optional, max 4,000 chars)">
        <textarea
          className="input"
          rows={2}
          maxLength={4000}
          placeholder="Optional domain context (e.g. Study abroad consultancy: emphasize university eligibility, scholarship rules, and fee transparency)."
          value={f.default_prompt_enhancement || ""}
          onChange={(e) => setF({ ...f, default_prompt_enhancement: e.target.value })}
        />
      </Field>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="btn btn-brand"
          onClick={async () => {
            await api("/settings/automation", { method: "PUT", body: f });
            playSound("save");
            setMsg("Saved ✓");
            reload();
          }}
        >
          Save Automations
        </button>
        {msg && <span className="text-muted">{msg}</span>}
      </div>
    </div>
  );
}

export function GoogleSyncPanel({ mode }: { mode: "sheets" | "calendar" }) {
  const sheetsCfg = useApi<any>(mode === "sheets" ? "/settings/integrations/google_sheets" : null);
  const sheetsStatus = useApi<any>(mode === "sheets" ? "/settings/google-sheets/status" : null);
  const calStatus = useApi<any>(mode === "calendar" ? "/reminders/calendar/sync-status" : null);
  const [f, setF] = useState<any>({});
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (mode === "sheets" && sheetsCfg.data) setF(sheetsCfg.data);
  }, [mode, sheetsCfg.data]);

  if (mode === "sheets") {
    return (
      <div className="space-y-3 text-xs">
        <Field label="Google Sheet ID"><input className="input" placeholder="e.g. 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms" value={f.sheet_id || ""} onChange={(e) => setF({ ...f, sheet_id: e.target.value })} /></Field>
        <Field label="Service Account JSON"><textarea className="input font-mono" rows={4} placeholder='Paste Google Service Account JSON ({"type":"service_account",...})' value={f.service_account_json || ""} onChange={(e) => setF({ ...f, service_account_json: e.target.value })} /></Field>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-brand" onClick={() => api("/settings/integrations/google_sheets", { method: "PUT", body: f }).then(() => { playSound("save"); setMsg("Saved ✓"); })}>
            Save Credentials
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={async () => {
              setMsg("Syncing…");
              try {
                const r = await api("/settings/google-sheets/sync", { method: "POST", body: { direction: "both" } });
                setMsg(`Synced ✓ (${r.imported} imported, ${r.pushed} pushed)`);
                sheetsStatus.reload();
              } catch (e: any) {
                setMsg("⚠ " + e.message);
              }
            }}
          >
            <RefreshCw size={13} /> Two-Way Sync Now
          </button>
        </div>
        {msg && <p className="text-muted">{msg}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3 text-xs">
      <p className="text-muted">Connect a Google Service Account JSON (or OAuth Client ID, Secret &amp; Refresh Token) for 2-way Calendar sync.</p>
      <Field label="Calendar ID (default: primary)"><input className="input" placeholder="primary" value={f.calendar_id || ""} onChange={(e) => setF({ ...f, calendar_id: e.target.value })} /></Field>
      <Field label="Service Account JSON (optional if using OAuth)"><textarea className="input font-mono" rows={4} placeholder='Paste Google Service Account JSON ({"type":"service_account",...})' value={f.service_account_json || ""} onChange={(e) => setF({ ...f, service_account_json: e.target.value })} /></Field>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input className="input" placeholder="OAuth Client ID (optional)" value={f.client_id || ""} onChange={(e) => setF({ ...f, client_id: e.target.value })} />
        <input className="input" placeholder="OAuth Client Secret" value={f.client_secret || ""} onChange={(e) => setF({ ...f, client_secret: e.target.value })} />
        <input className="input" placeholder="OAuth Refresh Token" value={f.refresh_token || ""} onChange={(e) => setF({ ...f, refresh_token: e.target.value })} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-brand" onClick={() => api("/reminders/calendar/connect", { method: "PUT", body: f }).then(() => { playSound("save"); setMsg("Connected ✓"); calStatus.reload(); })}>
          Save Google Calendar
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={async () => {
            setMsg("Syncing…");
            try {
              const r = await api("/reminders/calendar/sync", { method: "POST" });
              setMsg(`Synced ✓ (${r.pushed} pushed, ${r.pulled} pulled)`);
            } catch (e: any) {
              setMsg("⚠ " + e.message);
            }
          }}
        >
          <RefreshCw size={13} /> Sync Calendar Now
        </button>
      </div>
      {calStatus.data?.connected && <p className="text-emerald-700 dark:text-emerald-300">Connected ({calStatus.data.connection?.calendar_id})</p>}
      {msg && <p className="text-muted">{msg}</p>}
    </div>
  );
}

export function UsageRetentionPanel() {
  const { data, reload } = useApi<any>("/settings/usage");
  const [days, setDays] = useState(90);
  const [optIn, setOptIn] = useState(false);
  const [notifyDays, setNotifyDays] = useState(7);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data?.retention) {
      setDays(Number(data.retention.recording_retention_days ?? 90));
      setOptIn(Boolean(data.retention.opt_in_purge));
      setNotifyDays(Number(data.retention.notify_days_before ?? 7));
    }
  }, [data]);

  const saveRetention = async () => {
    setBusy(true);
    setMsg("");
    try {
      await api("/settings/retention", {
        method: "PUT",
        body: {
          recording_retention_days: days,
          opt_in_purge: optIn,
          notify_days_before: notifyDays,
        },
      });
      playSound("save");
      setMsg("Retention policy saved ✓");
      reload();
    } catch (e: any) {
      setMsg("⚠ " + e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <Loading />;

  const today = data.today || {};
  const limits = data.limits || {};
  const callsPct = limits.dailyCalls > 0 ? Math.min(100, Math.round(((today.ai_calls || 0) / limits.dailyCalls) * 100)) : 0;

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-bold">Daily AI &amp; Transcription Meter</div>
            <p className="text-muted">
              Key mode: <b>{limits.byok ? "Bring Your Own Key (BYOK)" : "Pooled Workspace Quota"}</b>
              {limits.plan ? ` · Plan: ${limits.plan}` : ""}
            </p>
          </div>
          <span className="pill font-mono text-[11px]">
            ${Number(today.est_cost_usd || 0).toFixed(4)} est. today
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-subtle/40 p-3">
            <div className="text-[11px] text-muted">AI Calls Today</div>
            <div className="mt-1 text-base font-bold">
              {today.ai_calls || 0} <span className="text-[11px] font-normal text-muted">/ {limits.byok ? "∞" : limits.dailyCalls}</span>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-subtle/40 p-3">
            <div className="text-[11px] text-muted">Tokens Used Today</div>
            <div className="mt-1 text-base font-bold">
              {((today.prompt_tokens || 0) + (today.completion_tokens || 0)).toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-subtle/40 p-3">
            <div className="text-[11px] text-muted">Whisper STT (sec)</div>
            <div className="mt-1 text-base font-bold">
              {today.stt_seconds || 0}s <span className="text-[11px] font-normal text-muted">/ {limits.byok ? "∞" : `${limits.dailySttSeconds || 0}s`}</span>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-subtle/40 p-3">
            <div className="text-[11px] text-muted">Quota Utilization</div>
            <div className="mt-1 text-base font-bold">{limits.byok ? "BYOK" : `${callsPct}%`}</div>
          </div>
        </div>

        {!limits.byok && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className={`h-full transition-all ${callsPct >= 90 ? "bg-red-500" : callsPct >= 80 ? "bg-amber-500" : "bg-brand"}`}
              style={{ width: `${callsPct}%` }}
            />
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="text-sm font-bold">Call Recording Retention Policy</div>
        <p className="text-muted">
          Purging is strictly opt-in. When enabled, recordings older than the retention window trigger an admin warning{" "}
          <b>{notifyDays} days</b> before automatic deletion from storage.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Retention Window (days)">
            <input
              type="number"
              min={7}
              max={3650}
              className="input"
              placeholder="90"
              value={days}
              onChange={(e) => setDays(Math.max(7, Math.min(3650, Number(e.target.value) || 90)))}
            />
          </Field>
          <Field label="Advance Warning (days before delete)">
            <input
              type="number"
              min={1}
              max={30}
              className="input"
              placeholder="7"
              value={notifyDays}
              onChange={(e) => setNotifyDays(Math.max(1, Math.min(30, Number(e.target.value) || 7)))}
            />
          </Field>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-subtle/30 p-3">
          <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} />
          <span>
            <b>Enable scheduled purge</b> — permanently delete expired call audio files after the {notifyDays}-day warning window.
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy} className="btn btn-brand" onClick={saveRetention}>
            {busy ? "Saving…" : "Save Retention Policy"}
          </button>
          {msg && <span className="text-muted">{msg}</span>}
        </div>
      </div>

      {Array.isArray(data.days) && data.days.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 space-y-2">
          <div className="text-sm font-bold">Recent Daily AI Usage</div>
          <Table
            cols={["Date", "Calls", "Tokens", "STT (s)", "Est. Cost"]}
            rows={data.days.slice(0, 14).map((d: any) => [
              fdate(d.usage_date),
              d.ai_calls || 0,
              ((d.prompt_tokens || 0) + (d.completion_tokens || 0)).toLocaleString(),
              d.stt_seconds || 0,
              `$${Number(d.est_cost_usd || 0).toFixed(4)}`,
            ])}
          />
        </div>
      )}
    </div>
  );
}
