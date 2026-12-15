import { getIntegration, platform, getSetting, q, one } from "../util.js";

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
      { status: 429 }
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
    console.log(JSON.stringify({ ts: new Date().toISOString(), type: "ai_usage", tid, aiCalls, aiTokens, sttCalls, sttSeconds, ...meta }));
  }
}

/** Merge platform-level and tenant-level AI configuration, resolving OpenRouter keys in Groq slot. */
export async function resolveAiConfig(tid) {
  const plat = await platform("ai");
  const over = await getIntegration(tid, "ai");
  const hasTenantKey = Boolean(over.groq_key || over.openrouter_key || over.gemini_key || over.openai_key);
  const p = { ...plat, ...Object.fromEntries(Object.entries(over).filter(([, v]) => v)) };
  const groqIsOpenRouter = typeof p.groq_key === "string" && p.groq_key.trim().startsWith("sk-or-");
  return {
    byok: hasTenantKey,
    provider: p.provider || "groq",
    openrouterKey: p.openrouter_key || (groqIsOpenRouter ? p.groq_key : ""),
    openrouterModel: p.openrouter_model || (groqIsOpenRouter ? p.groq_model : "") || "openai/gpt-4o-mini",
    groqKey: groqIsOpenRouter ? "" : p.groq_key || "",
    groqModel: p.groq_model || "llama-3.3-70b-versatile",
    groqFastModel: p.groq_fast_model || "llama-3.1-8b-instant",
    geminiKey: p.gemini_key || "",
    geminiModel: p.gemini_model || "gemini-2.5-flash",
    geminiFastModel: p.gemini_fast_model || "gemini-2.5-flash-lite",
    openaiKey: p.openai_key || process.env.OPENAI_API_KEY || "",
    sttModel: p.stt_model || "whisper-large-v3-turbo",
  };
}

async function callOpenAiCompat(url, apiKey, model, messages, { json, max, extraHeaders = {} }) {
  const r = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(25_000),
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: max,
      response_format: json ? { type: "json_object" } : undefined,
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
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
      ? ["gemini", "openrouter", "groq"]
      : c.provider === "openrouter"
      ? ["openrouter", "gemini", "groq"]
      : ["groq", "openrouter", "gemini"];

  const t0 = Date.now();
  let err;
  for (const prov of order) {
    try {
      if (prov === "groq" && c.groqKey) {
        const model = tier === "fast" ? c.groqFastModel : c.groqModel;
        const out = await callOpenAiCompat(
          "https://api.groq.com/openai/v1/chat/completions",
          c.groqKey,
          model,
          messages,
          { json, max }
        );
        await recordAiUsage(tid, { aiCalls: 1, aiTokens: out.tokens, meta: { prov, model, tier, byok: c.byok, ms: Date.now() - t0 } });
        return out.text;
      }
      if (prov === "openrouter" && c.openrouterKey) {
        const model = c.openrouterModel;
        const out = await callOpenAiCompat(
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
        await recordAiUsage(tid, { aiCalls: 1, aiTokens: out.tokens, meta: { prov, model, tier, byok: c.byok, ms: Date.now() - t0 } });
        return out.text;
      }
      if (prov === "gemini" && c.geminiKey) {
        const model = tier === "fast" ? c.geminiFastModel : c.geminiModel;
        const sys = messages
          .filter((m) => m.role === "system")
          .map((m) => m.content)
          .join("\n");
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
        if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
        const text = j.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const tokens = Number(j.usageMetadata?.totalTokenCount || 0) || Math.ceil((JSON.stringify(messages).length + text.length) / 4);
        await recordAiUsage(tid, { aiCalls: 1, aiTokens: tokens, meta: { prov, model, tier, byok: c.byok, ms: Date.now() - t0 } });
        return text;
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

/** Transcribe audio buffer via Groq Whisper or OpenAI Whisper (returns { text, provider }). */
export async function transcribeAudio(tid, { buffer, filename = "call.m4a", mimeType = "audio/mp4", durationSec = 0 }) {
  const c = await resolveAiConfig(tid);
  await checkAndNotifyAiCap(tid, c.byok, "stt");

  const endpoints = [
    c.groqKey && {
      provider: "groq-whisper",
      url: "https://api.groq.com/openai/v1/audio/transcriptions",
      key: c.groqKey,
      model: c.sttModel,
    },
    c.openaiKey && {
      provider: "openai-whisper",
      url: "https://api.openai.com/v1/audio/transcriptions",
      key: c.openaiKey,
      model: "whisper-1",
    },
  ].filter(Boolean);

  if (!endpoints.length) {
    throw Object.assign(
      new Error("Speech-to-text requires a Groq API key (Whisper) or OPENAI_API_KEY in AI Settings"),
      { status: 412 }
    );
  }

  const t0 = Date.now();
  let lastErr;
  for (const ep of endpoints) {
    try {
      const fd = new FormData();
      fd.append("file", new Blob([buffer], { type: mimeType }), filename);
      fd.append("model", ep.model);
      fd.append("response_format", "json");
      const r = await fetch(ep.url, {
        method: "POST",
        signal: AbortSignal.timeout(45_000),
        headers: { Authorization: "Bearer " + ep.key },
        body: fd,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error?.message || `STT HTTP ${r.status}`);
      if (!j.text) throw new Error("Empty transcript returned");
      const estSec = Math.max(1, Math.round(Number(durationSec) || buffer.length / 4000));
      await recordAiUsage(tid, { sttCalls: 1, sttSeconds: estSec, meta: { prov: ep.provider, model: ep.model, byok: c.byok, ms: Date.now() - t0 } });
      return { text: j.text, provider: ep.provider };
    } catch (e) {
      lastErr = e;
    }
  }
  throw Object.assign(new Error(lastErr?.message || "Transcription failed"), { status: 502 });
}
