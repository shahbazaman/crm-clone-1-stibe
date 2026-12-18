import { z } from "zod";
import { getIntegration, platform, getSetting, q, one } from "../util.js";
import {
  withRetry,
  CALL1_SYSTEM_PROMPT,
  CALL1_USER_PROMPT,
  parseVerbatimTranscriptOutput,
  CALL2_SCHEMA,
  normalizeCall2Raw,
  sanitizeSchemaForGemini,
  buildCall2SystemPrompt,
  verifyPerformanceEvidence,
} from "../intelligence.js";
import {
  DEFAULT_AUDIO_POLICY,
  PROVIDER_PRICING_USD,
  estimateOperationCostUsd,
  resolveAudioPolicy,
  normalizeSttLanguage,
  detectTranscriptLanguage,
  isWhisperHallucination,
  recordUsageEvent,
  transcribeWithProviders,
  translateWithProviders,
} from "./audioProviders.js";

export {
  DEFAULT_AUDIO_POLICY,
  PROVIDER_PRICING_USD,
  estimateOperationCostUsd,
  resolveAudioPolicy,
  normalizeSttLanguage,
  detectTranscriptLanguage,
  isWhisperHallucination,
  recordUsageEvent,
};

const PLAN_AI_LIMITS = {
  basic: { soft_calls_day: 250, hard_calls_day: 400, soft_stt_sec_day: 1800, hard_stt_sec_day: 3600 },
  pro: { soft_calls_day: 1500, hard_calls_day: 2500, soft_stt_sec_day: 7200, hard_stt_sec_day: 14400 },
  premium: { soft_calls_day: 1500, hard_calls_day: 2500, soft_stt_sec_day: 7200, hard_stt_sec_day: 14400 },
  enterprise: { soft_calls_day: 10000, hard_calls_day: 20000, soft_stt_sec_day: 36000, hard_stt_sec_day: 72000 },
};

export async function getTenantAiLimits(tid) {
  const t = await one("SELECT plan FROM tenants WHERE id=$1", [tid]);
  const defaults = PLAN_AI_LIMITS[t?.plan || "basic"] || PLAN_AI_LIMITS.basic;
  const custom = await getSetting(tid, "ai_limits", {});
  return { ...defaults, ...custom };
}

async function checkAndNotifyAiCap(tid, isByok, kind = "ai") {
  if (!tid || isByok) return;
  const limits = await getTenantAiLimits(tid);
  const today = await one(
    "SELECT ai_calls, ai_tokens, stt_calls, stt_seconds FROM tenant_usage_daily WHERE tenant_id=$1 AND day=(now() AT TIME ZONE 'Asia/Kolkata')::date",
    [tid]
  );
  const used = kind === "stt" ? today?.stt_seconds || 0 : today?.ai_calls || 0;
  const hard = kind === "stt" ? limits.hard_stt_sec_day : limits.hard_calls_day;
  const soft = kind === "stt" ? limits.soft_stt_sec_day : limits.soft_calls_day;

  if (hard > 0 && used >= hard) {
    throw Object.assign(
      new Error(
        kind === "stt"
          ? "Daily transcription limit reached for your plan. Upgrade or configure your own Groq/OpenAI key in Settings."
          : "Daily AI assistant limit reached for your plan. Upgrade or configure your own AI key in Settings."
      ),
      { status: 429, isPlanCap: true, nonRetryable: true }
    );
  }
  if (soft > 0 && used >= soft) {
    const title = kind === "stt" ? "Daily STT usage nearing plan limit" : "Daily AI usage nearing plan limit";
    const exists = await one(
      "SELECT 1 FROM notifications WHERE tenant_id=$1 AND title=$2 AND created_at > now() - interval '12 hours'",
      [tid, title]
    ).catch(() => null);
    if (!exists) {
      await q(
        "INSERT INTO notifications(tenant_id,title,body,link) VALUES($1,$2,$3,'/settings')",
        [tid, title, `Reached ${used} of ${hard} daily quota (${kind.toUpperCase()}). Upgrade or add your own AI key (BYOK).`]
      ).catch(() => {});
    }
  }
}

async function recordAiUsage(tid, { aiCalls = 0, aiTokens = 0, sttCalls = 0, sttSeconds = 0, meta = {} }) {
  if (!tid) return;
  await q(
    `INSERT INTO tenant_usage_daily(tenant_id, day, ai_calls, ai_tokens, stt_calls, stt_seconds)
     VALUES($1, (now() AT TIME ZONE 'Asia/Kolkata')::date, $2, $3, $4, $5)
     ON CONFLICT (tenant_id, day) DO UPDATE SET
       ai_calls = tenant_usage_daily.ai_calls + EXCLUDED.ai_calls,
       ai_tokens = tenant_usage_daily.ai_tokens + EXCLUDED.ai_tokens,
       stt_calls = tenant_usage_daily.stt_calls + EXCLUDED.stt_calls,
       stt_seconds = tenant_usage_daily.stt_seconds + EXCLUDED.stt_seconds`,
    [tid, aiCalls, aiTokens, sttCalls, sttSeconds]
  ).catch(() => {});
  if (process.env.NODE_ENV !== "test") {
    const { model = null, prov = null, ...restMeta } = meta || {};
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        type: "ai_usage",
        tenantId: tid,
        model,
        provider: prov,
        tokens: aiTokens,
        audioSeconds: sttSeconds,
        aiCalls,
        sttCalls,
        ...restMeta,
      })
    );
  }
}

/** Merge platform-level and tenant-level AI configuration, resolving OpenRouter or xAI keys in Groq slot. */
export async function resolveAiConfig(tid) {
  const plat = await platform("ai");
  const over = await getIntegration(tid, "ai");
  const hasTenantKey = Boolean(over.groq_key || over.openrouter_key || over.gemini_key || over.openai_key);
  const p = { ...plat, ...Object.fromEntries(Object.entries(over).filter(([, v]) => v)) };
  const rawGroqKey = typeof p.groq_key === "string" ? p.groq_key.trim() : "";
  const groqIsOpenRouter = rawGroqKey.startsWith("sk-or-");
  const groqIsXai = rawGroqKey.startsWith("xai-");
  return {
    byok: hasTenantKey,
    provider: p.provider || (groqIsOpenRouter ? "openrouter" : groqIsXai ? "xai" : "groq"),
    openrouterKey: p.openrouter_key || (groqIsOpenRouter ? rawGroqKey : ""),
    openrouterModel: p.openrouter_model || (groqIsOpenRouter ? p.groq_model : "") || "openai/gpt-4o-mini",
    xaiKey: p.xai_key || (groqIsXai ? rawGroqKey : ""),
    xaiModel: p.xai_model || (groqIsXai ? p.groq_model : "") || "grok-3-mini",
    groqKey: groqIsOpenRouter || groqIsXai ? "" : rawGroqKey,
    groqModel: p.groq_model || "llama-3.3-70b-versatile",
    groqFastModel: p.groq_fast_model || "llama-3.1-8b-instant",
    geminiKey: p.gemini_key || "",
    geminiModel: p.gemini_model || "gemini-2.5-flash",
    geminiFastModel: p.gemini_fast_model || "gemini-2.5-flash",
    openaiKey: p.openai_key || process.env.OPENAI_API_KEY || "",
    sttModel: p.stt_model || "whisper-large-v3-turbo",
  };
}

const groqModelCache = new Map();
const GROQ_PREF_ORDER = [
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-20b",
  "llama-3.1-8b-instant",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "qwen/qwen3-32b",
  "openai/gpt-oss-120b",
  "gemma2-9b-it",
];

function isModelAccessErr(err) {
  return /does not exist|do not have access|model_not_found|decommissioned|not_found|no longer available/i.test(String(err?.message || ""));
}

const geminiModelCache = new Map();
async function listGeminiChatModels(apiKey) {
  const ck = apiKey.slice(0, 10) + ":" + apiKey.slice(-6);
  const hit = geminiModelCache.get(ck);
  if (hit && hit.exp > Date.now()) return hit.models;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`, {
    signal: AbortSignal.timeout(10_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(j.models)) return [];
  const PREF = ["gemini-2.5-flash", "gemini-flash-latest", "gemini-2.5-pro", "gemini-flash-lite-latest", "gemini-pro-latest"];
  const ids = j.models
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
    .map((m) => String(m.name || "").replace(/^models\//, ""))
    .filter((id) => id && !/tts|embedding|imagen|veo/i.test(id));
  ids.sort((a, b) => {
    const ia = PREF.indexOf(a);
    const ib = PREF.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });
  geminiModelCache.set(ck, { exp: Date.now() + 10 * 60_000, models: ids });
  return ids;
}

async function listGroqChatModels(apiKey) {
  const cacheKey = apiKey.slice(0, 14) + ":" + apiKey.slice(-6);
  const hit = groqModelCache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.models;
  const r = await fetch("https://api.groq.com/openai/v1/models", {
    signal: AbortSignal.timeout(10_000),
    headers: { Authorization: "Bearer " + apiKey },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(j.data)) return [];
  const chatIds = j.data
    .map((m) => String(m?.id || ""))
    .filter((id) => id && !/whisper|guard|orpheus|playai|tts/i.test(id));
  chatIds.sort((a, b) => {
    const ia = GROQ_PREF_ORDER.indexOf(a);
    const ib = GROQ_PREF_ORDER.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });
  groqModelCache.set(cacheKey, { exp: Date.now() + 10 * 60_000, models: chatIds });
  return chatIds;
}

const groqWorkingCache = new Map();

export function buildGroqCandidateModels(cfg, tier = "default") {
  const list =
    tier === "fast"
      ? [cfg.groqFastModel, cfg.groqModel, "llama-3.3-70b-versatile", "openai/gpt-oss-20b", "qwen/qwen3-32b"]
      : [cfg.groqModel, "llama-3.3-70b-versatile", "openai/gpt-oss-120b", "meta-llama/llama-4-scout-17b-16e-instruct", cfg.groqFastModel];
  return [...new Set(list.filter(Boolean))];
}

async function callOpenAiCompat(url, apiKey, model, messages, { json, max, extraHeaders = {}, timeoutMs = 20_000 }) {
  const safeMessages =
    json && !messages.some((m) => /json/i.test(String(m?.content || "")))
      ? [{ role: "system", content: "Respond in valid JSON." }, ...messages]
      : messages;
  const r = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages: safeMessages,
      max_tokens: max,
      response_format: json ? { type: "json_object" } : undefined,
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw Object.assign(new Error(j.error?.message || `HTTP ${r.status}`), {
      status: r.status,
      nonRetryable: [400, 401, 402, 403, 404, 412, 413, 422].includes(r.status),
    });
  }
  const text = j.choices?.[0]?.message?.content || "";
  const tokens = Number(j.usage?.total_tokens || 0) || Math.ceil((JSON.stringify(messages).length + text.length) / 4);
  return { text, tokens };
}

/** Chat completion across Groq, OpenRouter, and Gemini with tier routing, token logging, & plan caps. */
export async function ai(tid, messages, { json = false, max = 1200, tier = "default" } = {}) {
  const c = await resolveAiConfig(tid);
  await checkAndNotifyAiCap(tid, c.byok, "ai");

  const order =
    c.provider === "gemini"
      ? ["gemini", "openrouter", "groq", "xai"]
      : c.provider === "openrouter"
      ? ["openrouter", "gemini", "groq", "xai"]
      : c.provider === "xai"
      ? ["xai", "openrouter", "groq", "gemini"]
      : ["groq", "openrouter", "gemini", "xai"];

  const t0 = Date.now();
  let err;
  for (const prov of order) {
    try {
      if (prov === "groq" && c.groqKey) {
        const keySig = c.groqKey.slice(0, 14) + ":" + c.groqKey.slice(-6) + ":" + tier;
        const cachedModel = groqWorkingCache.get(keySig);
        const candidates = [...new Set([cachedModel, ...buildGroqCandidateModels(c, tier)].filter(Boolean))];
        let groqErr;
        let resolvedText = null;
        const tryGroqModel = async (m) => {
          const out = await callOpenAiCompat("https://api.groq.com/openai/v1/chat/completions", c.groqKey, m, messages, { json, max });
          groqWorkingCache.set(keySig, m);
          await recordAiUsage(tid, { aiCalls: 1, aiTokens: out.tokens, meta: { prov, model: m, tier, byok: c.byok, ms: Date.now() - t0 } });
          return out.text;
        };
        for (const model of candidates) {
          try {
            resolvedText = await tryGroqModel(model);
            break;
          } catch (e) {
            groqErr = e;
            if (!isModelAccessErr(e)) throw e;
          }
        }
        if (resolvedText === null && isModelAccessErr(groqErr)) {
          const allowedModels = await listGroqChatModels(c.groqKey);
          for (const model of allowedModels) {
            if (candidates.includes(model)) continue;
            try {
              resolvedText = await tryGroqModel(model);
              break;
            } catch (e) {
              groqErr = e;
              if (!isModelAccessErr(e)) throw e;
            }
          }
        }
        if (resolvedText !== null) return resolvedText;
        if (groqErr) throw groqErr;
      }
      if (prov === "xai" && c.xaiKey) {
        const out = await callOpenAiCompat("https://api.x.ai/v1/chat/completions", c.xaiKey, c.xaiModel, messages, { json, max });
        await recordAiUsage(tid, { aiCalls: 1, aiTokens: out.tokens, meta: { prov, model: c.xaiModel, tier, byok: c.byok, ms: Date.now() - t0 } });
        return out.text;
      }
      if (prov === "openrouter" && c.openrouterKey) {
        const model = c.openrouterModel;
        let out;
        try {
          out = await callOpenAiCompat(
            "https://openrouter.ai/api/v1/chat/completions",
            c.openrouterKey,
            model,
            messages,
            {
              json,
              max,
              extraHeaders: {
                "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
                "X-Title": "Naume CRM",
              },
            }
          );
        } catch (orErr) {
          if (max > 1024 && /more credits|max_tokens|afford|402/i.test(String(orErr?.message || ""))) {
            out = await callOpenAiCompat(
              "https://openrouter.ai/api/v1/chat/completions",
              c.openrouterKey,
              model,
              messages,
              {
                json,
                max: 1024,
                extraHeaders: {
                  "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
                  "X-Title": "Naume CRM",
                },
              }
            );
          } else {
            throw orErr;
          }
        }
        await recordAiUsage(tid, { aiCalls: 1, aiTokens: out.tokens, meta: { prov, model, tier, byok: c.byok, ms: Date.now() - t0 } });
        return out.text;
      }
      if (prov === "gemini" && c.geminiKey) {
        const gemModels = [...new Set([tier === "fast" ? c.geminiFastModel : c.geminiModel, "gemini-2.5-flash", "gemini-flash-latest", "gemini-2.5-pro"].filter(Boolean))];
        const sys = messages
          .filter((m) => m.role === "system")
          .map((m) => m.content)
          .join("\n");
        const tryGem = async (model) => {
          const r = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${c.geminiKey}`,
            {
              method: "POST",
              signal: AbortSignal.timeout(25_000),
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: sys ? { parts: [{ text: sys }] } : undefined,
                contents: messages
                  .filter((m) => m.role !== "system")
                  .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
                generationConfig: {
                  maxOutputTokens: max,
                  responseMimeType: json ? "application/json" : undefined,
                },
              }),
            }
          );
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw Object.assign(new Error(j.error?.message || `HTTP ${r.status}`), { status: r.status });
          const text = j.candidates?.[0]?.content?.parts?.[0]?.text || "";
          const tokens = Number(j.usageMetadata?.totalTokenCount || 0) || Math.ceil((JSON.stringify(messages).length + text.length) / 4);
          await recordAiUsage(tid, { aiCalls: 1, aiTokens: tokens, meta: { prov, model, tier, byok: c.byok, ms: Date.now() - t0 } });
          return text;
        };
        let gemErr;
        for (const model of gemModels) {
          try {
            return await tryGem(model);
          } catch (ge) {
            gemErr = ge;
            if (!isModelAccessErr(ge)) throw ge;
          }
        }
        if (isModelAccessErr(gemErr)) {
          const avail = await listGeminiChatModels(c.geminiKey);
          for (const model of avail) {
            if (gemModels.includes(model)) continue;
            try {
              return await tryGem(model);
            } catch (ge) {
              gemErr = ge;
              if (!isModelAccessErr(ge)) throw ge;
            }
          }
        }
        if (gemErr) throw gemErr;
      }
    } catch (e) {
      err = e;
    }
  }
  throw Object.assign(
    new Error(
      err?.message || "No AI provider key configured (Admin → Settings → AI, or Settings → Integrations → AI keys)"
    ),
    { status: err ? 502 : 412 }
  );
}

function buildStreamSignal(timeoutMs, externalSignal) {
  const timer = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timer;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([timer, externalSignal]);
  const ac = new AbortController();
  const abort = () => ac.abort();
  timer.addEventListener("abort", abort, { once: true });
  externalSignal.addEventListener("abort", abort, { once: true });
  return ac.signal;
}

async function readSseLines(body, onDataLine) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith("data:")) {
        onDataLine(line.slice(5).trim());
      }
    }
  }
  const tail = buf.trim();
  if (tail.startsWith("data:")) onDataLine(tail.slice(5).trim());
}

async function streamOpenAiCompat(url, apiKey, model, messages, { max, extraHeaders = {}, onDelta, signal, timeoutMs = 20_000 }) {
  const r = await fetch(url, {
    method: "POST",
    signal: buildStreamSignal(timeoutMs, signal),
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify({ model, messages, max_tokens: max, stream: true }),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw Object.assign(new Error(j.error?.message || `HTTP ${r.status}`), { status: r.status });
  }
  const ctype = r.headers.get("content-type") || "";
  if (!r.body || !ctype.includes("text/event-stream")) {
    const j = await r.json().catch(() => ({}));
    const text = j.choices?.[0]?.message?.content || "";
    if (text && onDelta) onDelta(text);
    const tokens = Number(j.usage?.total_tokens || 0) || Math.ceil((JSON.stringify(messages).length + text.length) / 4);
    return { text, tokens };
  }
  let text = "";
  let tokens = 0;
  await readSseLines(r.body, (payload) => {
    if (!payload || payload === "[DONE]") return;
    try {
      const evt = JSON.parse(payload);
      const delta = evt.choices?.[0]?.delta?.content;
      if (delta) {
        text += delta;
        onDelta?.(delta);
      }
      if (evt.usage?.total_tokens) tokens = Number(evt.usage.total_tokens);
    } catch {
      // ignore partial/keepalive JSON
    }
  });
  if (!tokens) tokens = Math.ceil((JSON.stringify(messages).length + text.length) / 4);
  return { text, tokens };
}

/** Stream chat completion token-by-token across configured providers with 20s timeout & fast-tier routing. */
export async function aiStream(tid, messages, { max = 500, tier = "fast", onDelta, signal, timeoutMs = 20_000 } = {}) {
  const c = await resolveAiConfig(tid);
  await checkAndNotifyAiCap(tid, c.byok, "ai");

  const order =
    c.provider === "gemini"
      ? ["gemini", "openrouter", "groq", "xai"]
      : c.provider === "openrouter"
      ? ["openrouter", "gemini", "groq", "xai"]
      : c.provider === "xai"
      ? ["xai", "openrouter", "groq", "gemini"]
      : ["groq", "openrouter", "gemini", "xai"];

  const t0 = Date.now();
  let err;
  for (const prov of order) {
    if (signal?.aborted) throw new Error("Request aborted");
    try {
      if (prov === "groq" && c.groqKey) {
        const keySig = c.groqKey.slice(0, 14) + ":" + c.groqKey.slice(-6) + ":" + tier;
        const cachedModel = groqWorkingCache.get(keySig);
        const candidates = [...new Set([cachedModel, ...buildGroqCandidateModels(c, tier)].filter(Boolean))];
        for (const model of candidates) {
          try {
            const out = await streamOpenAiCompat("https://api.groq.com/openai/v1/chat/completions", c.groqKey, model, messages, { max, onDelta, signal, timeoutMs });
            groqWorkingCache.set(keySig, model);
            await recordAiUsage(tid, { aiCalls: 1, aiTokens: out.tokens, meta: { prov, model, tier, stream: true, byok: c.byok, ms: Date.now() - t0 } });
            return out.text;
          } catch (e) {
            err = e;
            if (!isModelAccessErr(e)) throw e;
          }
        }
        if (isModelAccessErr(err)) throw err;
      }
      if (prov === "xai" && c.xaiKey) {
        const out = await streamOpenAiCompat("https://api.x.ai/v1/chat/completions", c.xaiKey, c.xaiModel, messages, { max, onDelta, signal, timeoutMs });
        await recordAiUsage(tid, { aiCalls: 1, aiTokens: out.tokens, meta: { prov, model: c.xaiModel, tier, stream: true, byok: c.byok, ms: Date.now() - t0 } });
        return out.text;
      }
      if (prov === "openrouter" && c.openrouterKey) {
        const model = c.openrouterModel;
        const out = await streamOpenAiCompat("https://openrouter.ai/api/v1/chat/completions", c.openrouterKey, model, messages, {
          max,
          onDelta,
          signal,
          timeoutMs,
          extraHeaders: { "HTTP-Referer": process.env.APP_URL || "http://localhost:3000", "X-Title": "Naume CRM" },
        });
        await recordAiUsage(tid, { aiCalls: 1, aiTokens: out.tokens, meta: { prov, model, tier, stream: true, byok: c.byok, ms: Date.now() - t0 } });
        return out.text;
      }
      if (prov === "gemini" && c.geminiKey) {
        const gemModels = [...new Set([tier === "fast" ? c.geminiFastModel : c.geminiModel, "gemini-2.5-flash", "gemini-flash-latest"].filter(Boolean))];
        const sys = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
        for (const model of gemModels) {
          try {
            const r = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${c.geminiKey}`,
              {
                method: "POST",
                signal: buildStreamSignal(timeoutMs, signal),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  systemInstruction: sys ? { parts: [{ text: sys }] } : undefined,
                  contents: messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
                  generationConfig: { maxOutputTokens: max },
                }),
              }
            );
            if (!r.ok) {
              const j = await r.json().catch(() => ({}));
              throw Object.assign(new Error(j.error?.message || `HTTP ${r.status}`), { status: r.status });
            }
            let text = "";
            let tokens = 0;
            if (r.body) {
              await readSseLines(r.body, (payload) => {
                if (!payload || payload === "[DONE]") return;
                try {
                  const evt = JSON.parse(payload);
                  const delta = evt.candidates?.[0]?.content?.parts?.[0]?.text || "";
                  if (delta) {
                    text += delta;
                    onDelta?.(delta);
                  }
                  if (evt.usageMetadata?.totalTokenCount) tokens = Number(evt.usageMetadata.totalTokenCount);
                } catch {
                  // ignore malformed sse frame
                }
              });
            }
            if (!tokens) tokens = Math.ceil((JSON.stringify(messages).length + text.length) / 4);
            await recordAiUsage(tid, { aiCalls: 1, aiTokens: tokens, meta: { prov, model, tier, stream: true, byok: c.byok, ms: Date.now() - t0 } });
            return text;
          } catch (ge) {
            err = ge;
            if (!isModelAccessErr(ge)) throw ge;
          }
        }
      }
    } catch (e) {
      err = e;
    }
  }
  throw Object.assign(
    new Error(err?.message || "No AI provider key configured (Admin → Settings → AI, or Settings → Integrations → AI keys)"),
    { status: err?.status || (err ? 502 : 412) }
  );
}

/** Generate text embeddings for RAG when Gemini or OpenRouter key is configured; returns null if unavailable. */
export async function embedTexts(tid, texts = []) {
  if (!texts.length) return [];
  const c = await resolveAiConfig(tid);
  if (c.geminiKey) {
    try {
      const out = [];
      for (const text of texts) {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${c.geminiKey}`,
          {
            method: "POST",
            signal: AbortSignal.timeout(15_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: { parts: [{ text: String(text).slice(0, 4000) }] } }),
          }
        );
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !Array.isArray(j.embedding?.values)) return null;
        out.push(j.embedding.values);
      }
      return out;
    } catch {
      return null;
    }
  }
  if (c.openrouterKey) {
    try {
      const r = await fetch("https://openrouter.ai/api/v1/embeddings", {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: {
          Authorization: "Bearer " + c.openrouterKey,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
          "X-Title": "Naume CRM",
        },
        body: JSON.stringify({
          model: "openai/text-embedding-3-small",
          input: texts.map((t) => String(t).slice(0, 4000)),
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(j.data)) return j.data.map((d) => d.embedding);
    } catch {
      // fall back to PostgreSQL FTS ranking
    }
  }
  return null;
}

function extractJsonObject(raw = "{}") {
  const s = String(raw || "{}").trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  const first = candidate.indexOf("{");
  const last = candidate.lastIndexOf("}");
  if (first >= 0 && last > first) return JSON.parse(candidate.slice(first, last + 1));
  return JSON.parse(candidate);
}

function openRouterAudioFormat(mimeType = "", filename = "") {
  const m = `${mimeType} ${filename}`.toLowerCase();
  if (m.includes("flac")) return "flac";
  if (m.includes("wav")) return "wav";
  if (m.includes("mp3") || m.includes("mpeg")) return "mp3";
  if (m.includes("ogg") || m.includes("opus")) return "ogg";
  return "m4a";
}

const unsupportedThinkingModels = new Set();
const INLINE_AUDIO_CUTOFF_BYTES = 8 * 1024 * 1024;

function buildThinkingConfig(model = "") {
  if (!model || unsupportedThinkingModels.has(model)) return undefined;
  const budget = Number(process.env.GEMINI_THINKING_BUDGET ?? 0);
  if (/gemini-3/i.test(model)) {
    return budget === 0 ? { thinkingLevel: "MINIMAL" } : undefined;
  }
  if (/gemini-2/i.test(model)) {
    return { thinkingBudget: Math.max(0, Number.isFinite(budget) ? budget : 0) };
  }
  return undefined;
}

function extractGeminiTokens(meta = {}) {
  const promptTokens = Number(meta.promptTokenCount || 0);
  const candidatesTokens = Number(meta.candidatesTokenCount || 0);
  const thoughtsTokens = Number(meta.thoughtsTokenCount || 0);
  return {
    promptTokens,
    outputTokens: candidatesTokens + thoughtsTokens,
    candidatesTokens,
    thoughtsTokens,
    totalTokens: promptTokens + candidatesTokens + thoughtsTokens,
  };
}

/** Call Gemini generateContent with thinkingConfig budget control & HTTP 400 fallback cache. */
async function callGeminiWithThinkingGuard(apiKey, model, payloadBuilder, timeoutMs = 90_000) {
  const runOnce = async (useThinking) => {
    const tc = useThinking ? buildThinkingConfig(model) : undefined;
    const body = payloadBuilder(tc);
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw Object.assign(new Error(j.error?.message || `Gemini HTTP ${r.status}`), { status: r.status });
    }
    return j;
  };

  try {
    return await runOnce(true);
  } catch (err) {
    const msg = String(err?.message || "");
    if (err.status === 400 && /thinking|budget|level/i.test(msg)) {
      unsupportedThinkingModels.add(model);
      return await runOnce(false);
    }
    throw err;
  }
}

async function uploadAndPollGeminiFile(apiKey, buffer, mimeType, displayName = "call.flac") {
  const startRes = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${apiKey}`, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: {
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(buffer.length),
      "X-Goog-Upload-Header-Content-Type": mimeType,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
  });
  if (!startRes.ok) {
    const j = await startRes.json().catch(() => ({}));
    throw Object.assign(new Error(j.error?.message || `Gemini Files start HTTP ${startRes.status}`), { status: startRes.status });
  }
  const uploadUrl = startRes.headers.get("x-goog-upload-url");
  if (!uploadUrl) throw new Error("Gemini Files API did not return upload URL");

  const upRes = await fetch(uploadUrl, {
    method: "POST",
    signal: AbortSignal.timeout(120_000),
    headers: {
      "Content-Length": String(buffer.length),
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize",
    },
    body: buffer,
  });
  const upJson = await upRes.json().catch(() => ({}));
  if (!upRes.ok || !upJson.file?.uri) {
    throw Object.assign(new Error(upJson.error?.message || `Gemini Files upload HTTP ${upRes.status}`), { status: upRes.status });
  }
  let fileObj = upJson.file;
  const deadline = Date.now() + 300_000;
  while (fileObj.state === "PROCESSING") {
    if (Date.now() > deadline) throw Object.assign(new Error("Gemini File processing timed out"), { status: 504 });
    await new Promise((r) => setTimeout(r, 2000));
    const pollRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileObj.name}?key=${apiKey}`, {
      signal: AbortSignal.timeout(15_000),
    });
    const pollJson = await pollRes.json().catch(() => ({}));
    if (pollRes.ok && pollJson.name) fileObj = pollJson;
  }
  if (fileObj.state === "FAILED") {
    throw Object.assign(new Error(fileObj.error?.message || "Gemini File processing failed"), { status: 400, nonRetryable: true, code: "bad_audio" });
  }
  return fileObj;
}

async function deleteGeminiFile(apiKey, fileName) {
  if (!apiKey || !fileName) return;
  await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${apiKey}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
}

/** Run a single-provider structured JSON call strictly against the specified provider (no cross-provider leak). */
async function callStructuredProviderJson(tid, { provider, model, apiKey, systemPrompt, userPrompt, zodSchema, geminiSchema, maxTokens = 4096, temperature = 0.2, timeoutMs = 30_000, maxRetries = 2 }) {
  if (provider === "gemini") {
    const candidates = [...new Set([model, "gemini-2.5-flash", "gemini-flash-latest"].filter(Boolean))];
    let gemErr;
    for (const gm of candidates) {
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          const suffix = attempt === 1 ? "\nReturn ONLY valid JSON matching the schema." : "";
          const j = await withRetry(
            () =>
              callGeminiWithThinkingGuard(
                apiKey,
                gm,
                (thinkingConfig) => ({
                  systemInstruction: { parts: [{ text: systemPrompt + suffix }] },
                  contents: [{ role: "user", parts: [{ text: userPrompt }] }],
                  generationConfig: {
                    responseMimeType: "application/json",
                    ...(attempt === 0 && geminiSchema ? { responseJsonSchema: geminiSchema } : {}),
                    temperature,
                    maxOutputTokens: maxTokens,
                    ...(thinkingConfig ? { thinkingConfig } : {}),
                  },
                }),
                timeoutMs
              ),
            { maxAttempts: Math.max(1, Number(maxRetries || 2)) }
          );
          const raw = j.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
          const tokens = extractGeminiTokens(j.usageMetadata);
          try {
            return { parsed: zodSchema.parse(extractJsonObject(raw)), tokens };
          } catch (err) {
            if (attempt === 1) throw err;
          }
        }
      } catch (e) {
        gemErr = e;
        if (!isModelAccessErr(e) && e?.status !== 400) throw e;
      }
    }
    throw gemErr;
  }

  const endpoint =
    provider === "openrouter"
      ? "https://openrouter.ai/api/v1/chat/completions"
      : "https://api.groq.com/openai/v1/chat/completions";
  const extraHeaders =
    provider === "openrouter"
      ? { "HTTP-Referer": process.env.APP_URL || "https://naume-crm.vercel.app", "X-Title": "Naume CRM" }
      : {};

  for (let attempt = 0; attempt < 2; attempt++) {
    const suffix = attempt === 1 ? "\nReturn ONLY valid JSON matching the schema." : "";
    const reqMessages = [
      { role: "system", content: systemPrompt + suffix },
      { role: "user", content: userPrompt },
    ];
    let out;
    const retryOpts = { maxAttempts: Math.max(1, Number(maxRetries || 2)) };
    try {
      out = await withRetry(
        () => callOpenAiCompat(endpoint, apiKey, model, reqMessages, { json: true, max: maxTokens, extraHeaders, timeoutMs }),
        retryOpts
      );
    } catch (e) {
      if (provider === "openrouter" && maxTokens > 450 && /more credits|max_tokens|afford|402/i.test(String(e?.message || ""))) {
        out = await withRetry(
          () => callOpenAiCompat(endpoint, apiKey, model, reqMessages, { json: true, max: Math.min(450, maxTokens), extraHeaders, timeoutMs }),
          retryOpts
        );
      } else {
        throw e;
      }
    }
    const approxIn = Math.ceil((systemPrompt.length + userPrompt.length) / 4);
    const approxOut = Math.ceil(String(out.text || "").length / 4);
    const tokens = { promptTokens: approxIn, outputTokens: approxOut, thoughtsTokens: 0, totalTokens: approxIn + approxOut };
    try {
      return { parsed: zodSchema.parse(extractJsonObject(out.text)), tokens };
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }
}

async function runGeminiAudioChunk({ apiKey, model, chunk, langInfo, timeoutMs = 120_000 }) {
  const audioBuf = chunk.buffer;
  const audioMime = chunk.mimeType || "audio/flac";
  const audioName = chunk.filename || "call.flac";
  const userLangHint = langInfo.iso
    ? `\nHint: Caller selected ${langInfo.label} (${langInfo.iso}). Keep words strictly in spoken script.`
    : "";
  let uploadedFile = null;
  try {
    const audioPart =
      audioBuf.length <= INLINE_AUDIO_CUTOFF_BYTES
        ? { inlineData: { mimeType: audioMime, data: audioBuf.toString("base64") } }
        : await (async () => {
            uploadedFile = await uploadAndPollGeminiFile(apiKey, audioBuf, audioMime, audioName);
            return { fileData: { mimeType: audioMime, fileUri: uploadedFile.uri } };
          })();

    const j = await callGeminiWithThinkingGuard(
      apiKey,
      model,
      (thinkingConfig) => ({
        systemInstruction: { parts: [{ text: CALL1_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: CALL1_USER_PROMPT + userLangHint }, audioPart] }],
        generationConfig: {
          responseMimeType: "text/plain",
          temperature: 0,
          maxOutputTokens: 65536,
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      }),
      timeoutMs
    );
    const rawText = String(j.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    const parsed = parseVerbatimTranscriptOutput(rawText);
    if (!parsed.text.trim()) throw new Error("Empty transcript returned");
    return {
      offsetSec: chunk.offsetSec || 0,
      text: parsed.text,
      isoLanguage: langInfo.iso || parsed.isoLanguage,
      segments: [],
      turns: parsed.turns,
      tokens: extractGeminiTokens(j.usageMetadata),
    };
  } finally {
    if (uploadedFile?.name) await deleteGeminiFile(apiKey, uploadedFile.name);
  }
}

async function runOpenRouterAudioChunk({ apiKey, model, chunk, langInfo, timeoutMs = 120_000 }) {
  const fmt = openRouterAudioFormat(chunk.mimeType, chunk.filename);
  const userLangHint = langInfo.iso
    ? `\nHint: Caller selected ${langInfo.label} (${langInfo.iso}). Keep words strictly in spoken script.`
    : "";
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.APP_URL || "https://naume-crm.vercel.app",
      "X-Title": "Naume CRM",
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 16384,
      messages: [
        { role: "system", content: CALL1_SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: CALL1_USER_PROMPT + userLangHint },
            { type: "input_audio", input_audio: { data: chunk.buffer.toString("base64"), format: fmt } },
          ],
        },
      ],
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw Object.assign(new Error(j.error?.message || `OpenRouter STT HTTP ${r.status}`), {
      status: r.status,
      nonRetryable: [400, 401, 403, 404, 412, 413, 422].includes(r.status),
    });
  }
  const parsed = parseVerbatimTranscriptOutput(String(j.choices?.[0]?.message?.content || "").trim());
  if (!parsed.text.trim()) throw new Error("Empty transcript returned");
  const promptTokens = Number(j.usage?.prompt_tokens || 0);
  const outputTokens = Number(j.usage?.completion_tokens || 0);
  return {
    offsetSec: chunk.offsetSec || 0,
    text: parsed.text,
    isoLanguage: langInfo.iso || parsed.isoLanguage,
    segments: [],
    turns: parsed.turns,
    tokens: { promptTokens, outputTokens, thoughtsTokens: 0, totalTokens: promptTokens + outputTokens },
  };
}

/** Transcribe audio via Pluggable Provider Layer (Groq Whisper default + configured fallbacks). */
export async function transcribeAudio(tid, opts) {
  return transcribeWithProviders(tid, opts, {
    resolveAiConfig,
    checkAndNotifyAiCap,
    recordAiUsage,
    runGeminiAudioChunk,
    runOpenRouterAudioChunk,
  });
}

/** Run single JSON AI call returning parsed JSON + token accounting across Gemini/OpenRouter/Groq/xAI. */
async function callStructuredJsonWithUsage(tid, { systemPrompt, userPrompt, zodSchema, geminiSchema, normalizeRaw = (x) => x, maxTokens = 4096, temperature = 0.2 }) {
  const c = await resolveAiConfig(tid);
  const runGeminiDirect = async (promptSuffix = "") => {
    const candidates = [...new Set([process.env.GEMINI_ANALYSIS_MODEL, c.geminiFastModel, c.geminiModel, "gemini-2.5-flash", "gemini-flash-latest"].filter(Boolean))];
    let gemErr;
    for (const model of candidates) {
      try {
        const j = await withRetry(() =>
          callGeminiWithThinkingGuard(
            c.geminiKey,
            model,
            (thinkingConfig) => ({
              systemInstruction: { parts: [{ text: systemPrompt + promptSuffix }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig: {
                responseMimeType: "application/json",
                responseJsonSchema: geminiSchema,
                temperature,
                maxOutputTokens: maxTokens,
                ...(thinkingConfig ? { thinkingConfig } : {}),
              },
            }),
            45_000
          )
        );
        const raw = j.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        return { raw, tokens: extractGeminiTokens(j.usageMetadata), prov: "gemini", model };
      } catch (ge) {
        gemErr = ge;
        if (!isModelAccessErr(ge)) throw ge;
      }
    }
    throw gemErr;
  };

  if (c.geminiKey && c.provider === "gemini") {
    let totalTok = { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 };
    for (let attempt = 0; attempt < 2; attempt++) {
      const suffix = attempt === 1 ? "\nReturn ONLY valid JSON that matches the schema exactly." : "";
      const out = await runGeminiDirect(suffix);
      totalTok = {
        promptTokens: totalTok.promptTokens + out.tokens.promptTokens,
        outputTokens: totalTok.outputTokens + out.tokens.outputTokens,
        thoughtsTokens: totalTok.thoughtsTokens + out.tokens.thoughtsTokens,
        totalTokens: totalTok.totalTokens + out.tokens.totalTokens,
      };
      try {
        const parsed = zodSchema.parse(normalizeRaw(extractJsonObject(out.raw)));
        return { parsed, tokens: totalTok, prov: out.prov, model: out.model, byok: c.byok };
      } catch (err) {
        if (attempt === 1) throw err;
      }
    }
  }

  let lastRawTokens = { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const suffix = attempt === 1 ? "\nReturn ONLY valid JSON that matches the schema exactly." : "";
    const outText = await withRetry(() =>
      ai(
        tid,
        [
          { role: "system", content: systemPrompt + suffix },
          { role: "user", content: userPrompt },
        ],
        { json: true, max: maxTokens, tier: "fast" }
      )
    );
    const approxIn = Math.ceil((systemPrompt.length + userPrompt.length) / 4);
    const approxOut = Math.ceil(String(outText || "").length / 4);
    lastRawTokens = {
      promptTokens: lastRawTokens.promptTokens + approxIn,
      outputTokens: lastRawTokens.outputTokens + approxOut,
      thoughtsTokens: 0,
      totalTokens: lastRawTokens.totalTokens + approxIn + approxOut,
    };
    try {
      const parsed = zodSchema.parse(normalizeRaw(extractJsonObject(outText)));
      return { parsed, tokens: lastRawTokens, prov: c.provider, model: c.openrouterModel || c.groqModel, byok: c.byok };
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }
}

/** Stage 3 Merged Call-2: Summary + Insights + Evidence-Verified Agent Performance in ONE JSON call. */
export async function runCall2Analysis(tid, { callId = null, compactTranscript, customEnhancement = "", turns = [], rawTranscript = "" }) {
  const t0 = Date.now();
  const systemPrompt = buildCall2SystemPrompt(customEnhancement);
  const geminiSchema = sanitizeSchemaForGemini(z.toJSONSchema(CALL2_SCHEMA));
  const userPrompt = `Analyze this call concisely.\n${compactTranscript}`;
  const res = await callStructuredJsonWithUsage(tid, {
    systemPrompt,
    userPrompt,
    zodSchema: CALL2_SCHEMA,
    geminiSchema,
    normalizeRaw: normalizeCall2Raw,
    maxTokens: 2048,
    temperature: 0.2,
  });
  const verifiedPerformance = verifyPerformanceEvidence(res.parsed.performance, turns, rawTranscript);
  const costEstimateUsd = await recordUsageEvent(tid, {
    callId,
    operation: "analysis",
    provider: res.prov,
    model: res.model,
    inputTokens: res.tokens.promptTokens,
    outputTokens: res.tokens.outputTokens,
    status: "success",
    durationMs: Date.now() - t0,
  });
  await recordAiUsage(tid, {
    aiCalls: 1,
    aiTokens: res.tokens.totalTokens,
    meta: { stage: "call2", prov: res.prov, model: res.model, byok: res.byok, costUsd: costEstimateUsd },
  });
  return {
    summary: res.parsed.summary,
    insights: res.parsed.insights,
    performance: verifiedPerformance,
    costEstimateUsd,
    tokens: res.tokens,
  };
}

/** Stage 3G: Pluggable chunked translation preserving original segments & provider isolation. */
export async function translateSegmentsBatch(tid, turns = [], targetLanguage = "English", opts = {}) {
  return translateWithProviders(tid, turns, targetLanguage, opts, {
    resolveAiConfig,
    checkAndNotifyAiCap,
    recordAiUsage,
    callStructuredProviderJson,
  });
}
