import { getIntegration, platform, getSetting, q, one } from "../util.js";
import { enhanceCallAudio } from "../audio.js";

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
    geminiFastModel: p.gemini_fast_model || "gemini-2.5-flash-lite",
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
  return /does not exist|do not have access|model_not_found|decommissioned|not_found/i.test(String(err?.message || ""));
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

const LANG_MAP = {
  auto: { iso: "", label: "Auto-detect" },
  ml: { iso: "ml", label: "Malayalam" },
  malayalam: { iso: "ml", label: "Malayalam" },
  en: { iso: "en", label: "English" },
  english: { iso: "en", label: "English" },
  hi: { iso: "hi", label: "Hindi" },
  hindi: { iso: "hi", label: "Hindi" },
  ta: { iso: "ta", label: "Tamil" },
  tamil: { iso: "ta", label: "Tamil" },
  ar: { iso: "ar", label: "Arabic" },
  arabic: { iso: "ar", label: "Arabic" },
  kn: { iso: "kn", label: "Kannada" },
  kannada: { iso: "kn", label: "Kannada" },
  te: { iso: "te", label: "Telugu" },
  telugu: { iso: "te", label: "Telugu" },
};

export function normalizeSttLanguage(lang = "auto") {
  const key = String(lang || "auto").trim().toLowerCase();
  if (!key || key === "auto") return { iso: "", label: "Auto-detect" };
  return LANG_MAP[key] || { iso: key.slice(0, 5), label: key.charAt(0).toUpperCase() + key.slice(1) };
}

function titleCaseLang(raw) {
  if (!raw) return "Unknown";
  const mapped = LANG_MAP[String(raw).trim().toLowerCase()];
  if (mapped && mapped.label !== "Auto-detect") return mapped.label;
  const s = String(raw).trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const WHISPER_HALLUCINATION_RE =
  /calls are mainly malayalam|verbatim phone call transcript|do not substitute tamil script|malayalam phone call transcript|thank you for watching|thanks for watching|please subscribe|subtitles by|amara\.org/i;

const MALAYALAM_ANCHOR = "ഹലോ, നമസ്കാരം.";

/** Detect known Whisper silence/prompt hallucinations or pathological repetition loops. */
export function isWhisperHallucination(text = "") {
  const s = String(text || "").trim();
  if (!s) return true;
  if (WHISPER_HALLUCINATION_RE.test(s)) return true;
  const cleaned = s.replace(/[.,!?।\s]+/g, "");
  if (cleaned === MALAYALAM_ANCHOR.replace(/[.,!?।\s]+/g, "")) return true;
  const words = s.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 10) {
    const uniq = new Set(words);
    if (uniq.size <= 2) return true;
  }
  return false;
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
  if (m.includes("wav")) return "wav";
  if (m.includes("mp3") || m.includes("mpeg")) return "mp3";
  if (m.includes("ogg") || m.includes("opus")) return "ogg";
  return "m4a";
}

/** Transcribe audio buffer (with ffmpeg denoising & boost) via Gemini, OpenRouter Gemini, Groq Whisper v3, or OpenAI Whisper. */
export async function transcribeAudio(tid, { buffer, filename = "call.m4a", mimeType = "audio/mp4", durationSec = 0, language = "auto" }) {
  const c = await resolveAiConfig(tid);
  await checkAndNotifyAiCap(tid, c.byok, "stt");

  const langInfo = normalizeSttLanguage(language);
  const endpoints = [];

  if (c.geminiKey) {
    endpoints.push({ provider: "gemini-audio", type: "gemini", key: c.geminiKey, model: c.geminiModel || "gemini-2.5-flash" });
  }
  if (c.openrouterKey) {
    endpoints.push({ provider: "openrouter-audio", type: "openrouter", key: c.openrouterKey, model: "google/gemini-2.5-flash" });
  }
  if (c.groqKey) {
    // Use full whisper-large-v3 when language is auto or Malayalam/Hindi for higher script accuracy vs -turbo
    const groqSttModel = !langInfo.iso || langInfo.iso === "ml" || langInfo.iso === "hi" ? "whisper-large-v3" : c.sttModel || "whisper-large-v3";
    endpoints.push({
      provider: "groq-whisper",
      type: "whisper",
      url: "https://api.groq.com/openai/v1/audio/transcriptions",
      key: c.groqKey,
      model: groqSttModel,
    });
  }
  if (c.openaiKey) {
    endpoints.push({
      provider: "openai-whisper",
      type: "whisper",
      url: "https://api.openai.com/v1/audio/transcriptions",
      key: c.openaiKey,
      model: "whisper-1",
    });
  }

  if (!endpoints.length) {
    throw Object.assign(
      new Error("Speech-to-text requires a Gemini API key, OpenRouter API key, Groq API key (Whisper), or OPENAI_API_KEY in AI Settings"),
      { status: 412 }
    );
  }

  // Clean background noise & amplify quiet speaker voices via ffmpeg before calling STT providers.
  const audio = await enhanceCallAudio(buffer, { filename, mimeType });
  const audioBuf = audio.buffer;
  const audioName = audio.filename;
  const audioMime = audio.mimeType;

  const langHint = langInfo.iso
    ? `The spoken language is ${langInfo.label} (${langInfo.iso}). Transcribe strictly in natural ${langInfo.label} script.`
    : `Identify the primary spoken language accurately (most calls are Malayalam or English, sometimes mixed Malayalam-English). Write Malayalam words strictly in Malayalam Unicode script (മലയാളം), NEVER Tamil script.`;
  const verbatimPrompt =
    `Listen carefully to the entire phone call recording from start to finish and transcribe EVERY SINGLE SPOKEN WORD verbatim in the exact order spoken, including short replies ('hello', 'okay', 'ഹലോ', 'ആ', 'ശരി'), names, numbers, dates, and pauses. Do NOT skip, condense, summarize, or omit any phrase. Separate Speaker 1 and Speaker 2 accurately with start_sec and end_sec timestamps. ${langHint} Return strict JSON: {"language":"Malayalam|English|Hindi|Tamil|Arabic|...","turns":[{"speaker":"Speaker 1"|"Speaker 2","text":"verbatim utterance","start_sec":number,"end_sec":number}]}`;

  const t0 = Date.now();
  let lastErr;
  for (const ep of endpoints) {
    try {
      if (ep.type === "gemini") {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${ep.model}:generateContent?key=${ep.key}`,
          {
            method: "POST",
            signal: AbortSignal.timeout(90_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    { text: verbatimPrompt },
                    { inlineData: { mimeType: audioMime || "audio/mp4", data: audioBuf.toString("base64") } },
                  ],
                },
              ],
              generationConfig: { responseMimeType: "application/json", temperature: 0, maxOutputTokens: 8192 },
            }),
          }
        );
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error?.message || `Gemini STT HTTP ${r.status}`);
        const rawJson = j.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        const parsed = extractJsonObject(rawJson);
        const turns = Array.isArray(parsed.turns) ? parsed.turns.filter((t) => t?.text && !isWhisperHallucination(t.text)) : [];
        const text = turns.map((t) => t.text).join("\n") || String(parsed.text || "");
        if (!text.trim()) throw new Error("Empty transcript returned");
        const estSec = Math.max(1, Math.round(Number(durationSec) || buffer.length / 4000));
        await recordAiUsage(tid, {
          sttCalls: 1,
          sttSeconds: estSec,
          meta: { prov: ep.provider, model: ep.model, enhanced: audio.enhanced, byok: c.byok, ms: Date.now() - t0 },
        });
        return { text, language: titleCaseLang(parsed.language || langInfo.label), turns, segments: [], provider: ep.provider };
      }

      if (ep.type === "openrouter") {
        const fmt = openRouterAudioFormat(audioMime, audioName);
        const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          signal: AbortSignal.timeout(90_000),
          headers: {
            Authorization: "Bearer " + ep.key,
            "Content-Type": "application/json",
            "HTTP-Referer": process.env.APP_URL || "https://naume-crm.vercel.app",
            "X-Title": "Naume CRM",
          },
          body: JSON.stringify({
            model: ep.model,
            temperature: 0,
            max_tokens: 8192,
            response_format: { type: "json_object" },
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: verbatimPrompt },
                  { type: "input_audio", input_audio: { data: audioBuf.toString("base64"), format: fmt } },
                ],
              },
            ],
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error?.message || `OpenRouter STT HTTP ${r.status}`);
        const rawJson = j.choices?.[0]?.message?.content || "{}";
        const parsed = extractJsonObject(rawJson);
        const turns = Array.isArray(parsed.turns) ? parsed.turns.filter((t) => t?.text && !isWhisperHallucination(t.text)) : [];
        const text = turns.map((t) => t.text).join("\n") || String(parsed.text || "");
        if (!text.trim()) throw new Error("Empty transcript returned");
        const estSec = Math.max(1, Math.round(Number(durationSec) || buffer.length / 4000));
        await recordAiUsage(tid, {
          sttCalls: 1,
          sttSeconds: estSec,
          meta: { prov: ep.provider, model: ep.model, enhanced: audio.enhanced, byok: c.byok, ms: Date.now() - t0 },
        });
        return { text, language: titleCaseLang(parsed.language || langInfo.label), turns, segments: [], provider: ep.provider };
      }

      const sendWhisper = async (forcedIso = "") => {
        const fd = new FormData();
        fd.append("file", new Blob([audioBuf], { type: audioMime }), audioName);
        fd.append("model", forcedIso === "ml" && ep.provider === "groq-whisper" ? "whisper-large-v3" : ep.model);
        fd.append("response_format", "verbose_json");
        fd.append("temperature", "0");
        if (forcedIso) fd.append("language", forcedIso);
        // Never put English meta-instructions in Whisper `prompt`; Whisper echoes meta-instructions during pauses.
        if (forcedIso === "ml") fd.append("prompt", MALAYALAM_ANCHOR);
        const r = await fetch(ep.url, {
          method: "POST",
          signal: AbortSignal.timeout(60_000),
          headers: { Authorization: "Bearer " + ep.key },
          body: fd,
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error?.message || `STT HTTP ${r.status}`);
        return j;
      };

      let finalJson = await sendWhisper(langInfo.iso);
      const initialText = String(finalJson.text || "").trim();

      // In auto-detect, if Whisper echoed noise/hallucination or mistook Malayalam for Tamil/another Indic script, retry explicitly with ml.
      const needsMlRetry =
        !langInfo.iso &&
        (isWhisperHallucination(initialText) ||
          /[\u0B80-\u0BFF\u0900-\u097F\u0C80-\u0CFF\u0C00-\u0C7F]/.test(initialText));
      if (needsMlRetry) {
        const mlJson = await sendWhisper("ml").catch(() => null);
        const mlText = String(mlJson?.text || "").trim();
        if (mlText && !isWhisperHallucination(mlText) && (/[\u0D00-\u0D7F]/.test(mlText) || mlText.length > initialText.length)) {
          finalJson = { ...mlJson, language: "Malayalam" };
        }
      }

      const finalText = String(finalJson.text || "").trim();
      if (!finalText || isWhisperHallucination(finalText)) {
        throw new Error("Audio contained no recognizable speech or was drowned in background noise");
      }

      const segments = Array.isArray(finalJson.segments)
        ? finalJson.segments
            .map((s) => ({
              start_sec: Number(s.start || 0),
              end_sec: Number(s.end || 0),
              text: String(s.text || "").trim(),
            }))
            .filter((s) => s.text && !isWhisperHallucination(s.text))
        : [];
      const estSec = Math.max(1, Math.round(Number(durationSec) || Number(finalJson.duration || 0) || buffer.length / 4000));
      await recordAiUsage(tid, {
        sttCalls: 1,
        sttSeconds: estSec,
        meta: { prov: ep.provider, model: ep.model, enhanced: audio.enhanced, byok: c.byok, ms: Date.now() - t0 },
      });
      return {
        text: finalText,
        language: titleCaseLang(langInfo.iso ? langInfo.label : finalJson.language || "Unknown"),
        segments,
        turns: [],
        provider: ep.provider,
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw Object.assign(new Error(lastErr?.message || "Transcription failed"), { status: 502 });
}
