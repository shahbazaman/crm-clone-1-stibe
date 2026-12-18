"use client";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, RefreshCw, ShieldAlert } from "lucide-react";
import { Card, Empty, Field, Kpi, Loading, PasswordInput } from "@/components/ui";
import { api, useApi } from "@/lib/api";

const PROVIDER_LABELS: Record<string, string> = {
  groq: "Groq Whisper (Default Batch)",
  openai: "OpenAI Whisper-1",
  gemini: "Google Gemini Multimodal",
  openrouter: "OpenRouter Gemini/GPT",
  self_hosted: "Self-Hosted Faster-Whisper / whisper.cpp",
  libretranslate: "Self-Hosted LibreTranslate",
};

const PLAN_LIMIT_DEFAULTS: Record<string, { soft_calls_day: number; hard_calls_day: number; soft_stt_sec_day: number; hard_stt_sec_day: number }> = {
  basic: { soft_calls_day: 250, hard_calls_day: 400, soft_stt_sec_day: 1800, hard_stt_sec_day: 3600 },
  pro: { soft_calls_day: 1500, hard_calls_day: 2500, soft_stt_sec_day: 7200, hard_stt_sec_day: 14400 },
  premium: { soft_calls_day: 1500, hard_calls_day: 2500, soft_stt_sec_day: 7200, hard_stt_sec_day: 14400 },
  enterprise: { soft_calls_day: 10000, hard_calls_day: 20000, soft_stt_sec_day: 36000, hard_stt_sec_day: 72000 },
};

function moveItem(arr: string[], index: number, dir: -1 | 1): string[] {
  const next = [...arr];
  const target = index + dir;
  if (target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Platform admin panel for pluggable STT/translation provider order, safeguards, self-hosted endpoints, usage & tenant daily caps. */
export default function AudioPolicyPanel() {
  const { data: policyData, reload: reloadPolicy } = useApi<any>("/settings/audio_policy");
  const [days, setDays] = useState(30);
  const { data: usage, reload: reloadUsage } = useApi<any>(`/ai-usage?days=${days}`);

  const [policy, setPolicy] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [capEdits, setCapEdits] = useState<Record<string, any>>({});
  const [capSavingId, setCapSavingId] = useState<string | null>(null);
  const [capMsg, setCapMsg] = useState("");

  useEffect(() => {
    if (policyData) setPolicy(policyData);
  }, [policyData]);

  useEffect(() => {
    if (!usage?.tenants) return;
    const next: Record<string, any> = {};
    for (const t of usage.tenants) {
      const def = PLAN_LIMIT_DEFAULTS[t.plan || "basic"] || PLAN_LIMIT_DEFAULTS.basic;
      next[t.tenant_id] = {
        soft_calls_day: String(t.custom_limits?.soft_calls_day ?? def.soft_calls_day),
        hard_calls_day: String(t.custom_limits?.hard_calls_day ?? def.hard_calls_day),
        soft_stt_sec_day: String(t.custom_limits?.soft_stt_sec_day ?? def.soft_stt_sec_day),
        hard_stt_sec_day: String(t.custom_limits?.hard_stt_sec_day ?? def.hard_stt_sec_day),
      };
    }
    setCapEdits(next);
  }, [usage]);

  const toggleProvider = (pid: string) => {
    setPolicy((p: any) => ({
      ...p,
      enabled_providers: { ...(p?.enabled_providers || {}), [pid]: !p?.enabled_providers?.[pid] },
    }));
  };

  const savePolicy = async () => {
    if (!policy) return;
    setSaving(true);
    setMsg("");
    try {
      await api("/settings/audio_policy", {
        method: "PUT",
        body: {
          ...policy,
          timeout_ms: Number(policy.timeout_ms) || 90000,
          max_retries: Number(policy.max_retries) || 2,
          min_duration_sec: Number(policy.min_duration_sec) || 10,
        },
      });
      setMsg("Saved audio routing policy ✓ (API propagates within 30s)");
      reloadPolicy();
    } catch (e: any) {
      setMsg("⚠ " + (e?.message || "Save failed"));
    } finally {
      setSaving(false);
    }
  };

  const saveTenantCaps = async (tenantId: string) => {
    const ed = capEdits[tenantId];
    if (!ed) return;
    setCapSavingId(tenantId);
    setCapMsg("");
    try {
      await api("/ai-usage/caps", {
        method: "PUT",
        body: {
          tenant_id: tenantId,
          soft_calls_day: Number(ed.soft_calls_day) || 250,
          hard_calls_day: Number(ed.hard_calls_day) || 400,
          soft_stt_sec_day: Number(ed.soft_stt_sec_day) || 1800,
          hard_stt_sec_day: Number(ed.hard_stt_sec_day) || 3600,
        },
      });
      setCapMsg("Updated tenant daily AI/STT caps ✓");
      reloadUsage();
    } catch (e: any) {
      setCapMsg("⚠ " + (e?.message || "Failed to update caps"));
    } finally {
      setCapSavingId(null);
    }
  };

  if (!policy) return <Loading />;

  const renderOrderList = (title: string, field: "transcription_order" | "translation_order") => {
    const list: string[] = Array.isArray(policy[field]) ? policy[field] : [];
    return (
      <div className="rounded-xl border border-border bg-subtle/40 p-3">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</div>
        <div className="space-y-1.5">
          {list.map((pid, idx) => {
            const enabled = !!policy.enabled_providers?.[pid];
            return (
              <div
                key={pid}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-subtle font-mono text-[11px] font-bold">
                    {idx + 1}
                  </span>
                  <span className={`font-medium ${enabled ? "text-foreground" : "text-muted line-through"}`}>
                    {PROVIDER_LABELS[pid] || pid}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleProvider(pid)}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                      enabled
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-zinc-500/15 text-muted"
                    }`}
                  >
                    {enabled ? "Enabled" : "Disabled"}
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => setPolicy((p: any) => ({ ...p, [field]: moveItem(list, idx, -1) }))}
                    aria-label={`Move ${pid} up`}
                    className="rounded-md border border-border p-1 text-muted hover:bg-subtle disabled:opacity-35"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === list.length - 1}
                    onClick={() => setPolicy((p: any) => ({ ...p, [field]: moveItem(list, idx, 1) }))}
                    aria-label={`Move ${pid} down`}
                    className="rounded-md border border-border p-1 text-muted hover:bg-subtle disabled:opacity-35"
                  >
                    <ArrowDown size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <Card title="Audio Transcription & Translation Routing Policy">
        <p className="mb-4 text-xs text-muted">
          Set fallback priority order and provider enable switches. Groq Whisper remains the default STT provider; disabled providers are never invoked.
        </p>

        <div className="grid gap-4 lg:grid-cols-2">
          {renderOrderList("Transcription Fallback Order (STT)", "transcription_order")}
          {renderOrderList("Translation Fallback Order", "translation_order")}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Groq Default STT Model">
            <input
              type="text"
              className="input"
              placeholder="whisper-large-v3-turbo"
              value={policy.groq_stt_model ?? ""}
              onChange={(e) => setPolicy({ ...policy, groq_stt_model: e.target.value })}
            />
          </Field>
          <Field label="Groq Indic / Malayalam Model">
            <input
              type="text"
              className="input"
              placeholder="whisper-large-v3"
              value={policy.groq_indic_model ?? ""}
              onChange={(e) => setPolicy({ ...policy, groq_indic_model: e.target.value })}
            />
          </Field>
          <Field label="Min Duration Gate (sec)">
            <input
              type="text"
              inputMode="numeric"
              className="input"
              placeholder="10"
              value={String(policy.min_duration_sec ?? 10)}
              onChange={(e) => setPolicy({ ...policy, min_duration_sec: e.target.value.replace(/[^\d]/g, "") })}
            />
          </Field>
          <Field label="Provider Timeout (ms)">
            <input
              type="text"
              inputMode="numeric"
              className="input"
              placeholder="90000"
              value={String(policy.timeout_ms ?? 90000)}
              onChange={(e) => setPolicy({ ...policy, timeout_ms: e.target.value.replace(/[^\d]/g, "") })}
            />
          </Field>
          <Field label="Max Retries per Provider">
            <input
              type="text"
              inputMode="numeric"
              className="input"
              placeholder="2"
              value={String(policy.max_retries ?? 2)}
              onChange={(e) => setPolicy({ ...policy, max_retries: e.target.value.replace(/[^\d]/g, "") })}
            />
          </Field>
        </div>

        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Self-Hosted Whisper URL (optional)">
            <input
              type="text"
              className="input"
              placeholder="https://stt.internal.example/v1/audio/transcriptions"
              value={policy.whisper_url ?? ""}
              onChange={(e) => setPolicy({ ...policy, whisper_url: e.target.value })}
            />
          </Field>
          <Field label="Self-Hosted Whisper Model ID">
            <input
              type="text"
              className="input"
              placeholder="Systran/faster-whisper-large-v3"
              value={policy.whisper_model ?? ""}
              onChange={(e) => setPolicy({ ...policy, whisper_model: e.target.value })}
            />
          </Field>
          <Field label="Self-Hosted Whisper Bearer Key">
            <PasswordInput
              placeholder="Optional encrypted bearer token"
              value={policy.whisper_api_key ?? ""}
              onChange={(e) => setPolicy({ ...policy, whisper_api_key: e.target.value })}
            />
          </Field>
          <Field label="LibreTranslate URL (optional)">
            <input
              type="text"
              className="input"
              placeholder="https://translate.internal.example"
              value={policy.libretranslate_url ?? ""}
              onChange={(e) => setPolicy({ ...policy, libretranslate_url: e.target.value })}
            />
          </Field>
          <Field label="LibreTranslate API Key">
            <PasswordInput
              placeholder="Optional encrypted API key"
              value={policy.libretranslate_api_key ?? ""}
              onChange={(e) => setPolicy({ ...policy, libretranslate_api_key: e.target.value })}
            />
          </Field>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={savePolicy}>
            {saving ? "Saving…" : "Save Audio Policy"}
          </button>
          {msg && <span className="text-xs font-medium text-muted">{msg}</span>}
        </div>
      </Card>

      <Card title="AI & Speech Usage Telemetry and Daily Tenant Caps">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">
            Per-call provider usage & estimated USD cost (no transcripts or phone numbers stored here). Adjust daily soft/hard limits per tenant.
          </p>
          <div className="flex items-center gap-1.5">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                className={`btn text-xs ${days === d ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setDays(d)}
              >
                {d}d
              </button>
            ))}
            <button
              type="button"
              className="btn btn-ghost text-xs"
              onClick={() => reloadUsage()}
              aria-label="Refresh telemetry"
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        {!usage ? (
          <Loading />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi
                label={`Estimated Cost (${days}d)`}
                value={`$${Number(usage.summary?.total_cost_usd || 0).toFixed(4)}`}
                hint={`${usage.summary?.total_events || 0} logged operations`}
              />
              <Kpi
                label={`Audio Transcribed (${days}d)`}
                value={`${usage.summary?.total_audio_minutes || 0} min`}
                hint={`${usage.summary?.skipped_events || 0} short/cached skipped`}
              />
              <Kpi
                label={`LLM Tokens (${days}d)`}
                value={Number(usage.summary?.total_tokens || 0).toLocaleString()}
                hint="Translation + scoring prompts"
              />
              <Kpi
                label={`Failed Attempts (${days}d)`}
                value={usage.summary?.failed_events || 0}
                hint="Includes provider failover retries"
              />
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Provider & Model Breakdown ({days}d)</h4>
              {!usage.by_provider?.length ? (
                <Empty text="No AI/STT usage events recorded in this window yet." />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr>
                        <th className="th">Op</th>
                        <th className="th">Provider</th>
                        <th className="th">Model</th>
                        <th className="th">Calls (OK / Fail / Skip)</th>
                        <th className="th">Audio Min</th>
                        <th className="th">Tokens (In / Out)</th>
                        <th className="th">Avg Latency</th>
                        <th className="th">Est. Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usage.by_provider.map((r: any, idx: number) => (
                        <tr key={`${r.operation}-${r.provider}-${r.model}-${idx}`} className="hover:bg-subtle/40">
                          <td className="td font-medium">{r.operation}</td>
                          <td className="td">{r.provider}</td>
                          <td className="td font-mono">{r.model}</td>
                          <td className="td tabular-nums">
                            {r.calls} ({r.succeeded} / {r.failed} / {r.skipped})
                          </td>
                          <td className="td tabular-nums">{(Number(r.audio_seconds || 0) / 60).toFixed(1)}</td>
                          <td className="td tabular-nums">
                            {Number(r.input_tokens || 0).toLocaleString()} / {Number(r.output_tokens || 0).toLocaleString()}
                          </td>
                          <td className="td tabular-nums">{r.avg_ms} ms</td>
                          <td className="td font-mono tabular-nums">${Number(r.cost_usd || 0).toFixed(4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Per-Tenant Usage & Daily Caps</h4>
                {capMsg && <span className="text-xs font-medium text-muted">{capMsg}</span>}
              </div>
              {!usage.tenants?.length ? (
                <Empty text="No tenants found." />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr>
                        <th className="th">Tenant</th>
                        <th className="th">Plan</th>
                        <th className="th">Today AI / STT</th>
                        <th className="th">{days}d Cost / Min</th>
                        <th className="th">Soft / Hard AI Calls Day</th>
                        <th className="th">Soft / Hard STT Sec Day</th>
                        <th className="th">Save</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usage.tenants.map((t: any) => {
                        const ed = capEdits[t.tenant_id] || {};
                        const sttMinHard = Math.round((Number(ed.hard_stt_sec_day || 3600) / 60) * 10) / 10;
                        return (
                          <tr key={t.tenant_id} className="hover:bg-subtle/40">
                            <td className="td">
                              <div className="font-medium">{t.company_name}</div>
                              <div className="text-[11px] text-muted">{t.slug}</div>
                            </td>
                            <td className="td capitalize">{t.plan}</td>
                            <td className="td tabular-nums">
                              {t.today_ai_calls} calls · {(Number(t.today_stt_seconds || 0) / 60).toFixed(1)}m
                            </td>
                            <td className="td tabular-nums">
                              ${Number(t.window_cost_usd || 0).toFixed(4)} · {t.window_audio_minutes}m
                              {t.failed_calls > 0 && (
                                <span className="ml-1 inline-flex items-center gap-0.5 text-amber-600">
                                  <ShieldAlert size={11} /> {t.failed_calls}
                                </span>
                              )}
                            </td>
                            <td className="td">
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="Soft"
                                  className="input !w-20 !py-1 text-xs"
                                  value={ed.soft_calls_day ?? ""}
                                  onChange={(e) =>
                                    setCapEdits((prev) => ({
                                      ...prev,
                                      [t.tenant_id]: { ...prev[t.tenant_id], soft_calls_day: e.target.value.replace(/[^\d]/g, "") },
                                    }))
                                  }
                                />
                                <span>/</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="Hard"
                                  className="input !w-20 !py-1 text-xs"
                                  value={ed.hard_calls_day ?? ""}
                                  onChange={(e) =>
                                    setCapEdits((prev) => ({
                                      ...prev,
                                      [t.tenant_id]: { ...prev[t.tenant_id], hard_calls_day: e.target.value.replace(/[^\d]/g, "") },
                                    }))
                                  }
                                />
                              </div>
                            </td>
                            <td className="td">
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="Soft sec"
                                  className="input !w-20 !py-1 text-xs"
                                  value={ed.soft_stt_sec_day ?? ""}
                                  onChange={(e) =>
                                    setCapEdits((prev) => ({
                                      ...prev,
                                      [t.tenant_id]: { ...prev[t.tenant_id], soft_stt_sec_day: e.target.value.replace(/[^\d]/g, "") },
                                    }))
                                  }
                                />
                                <span>/</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="Hard sec"
                                  className="input !w-20 !py-1 text-xs"
                                  value={ed.hard_stt_sec_day ?? ""}
                                  onChange={(e) =>
                                    setCapEdits((prev) => ({
                                      ...prev,
                                      [t.tenant_id]: { ...prev[t.tenant_id], hard_stt_sec_day: e.target.value.replace(/[^\d]/g, "") },
                                    }))
                                  }
                                />
                                <span className="text-[11px] text-muted">({sttMinHard}m)</span>
                              </div>
                            </td>
                            <td className="td">
                              <button
                                type="button"
                                disabled={capSavingId === t.tenant_id}
                                onClick={() => saveTenantCaps(t.tenant_id)}
                                className="btn btn-ghost !px-2.5 !py-1 text-xs"
                              >
                                <Check size={13} />
                                {capSavingId === t.tenant_id ? "…" : "Save"}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
