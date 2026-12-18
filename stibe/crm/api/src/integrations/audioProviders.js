import { z } from "zod";
import { getIntegration, platform, getSetting, q } from "../util.js";
import {
  PROVIDER_AUDIO_LIMITS,
  normalizeAudioFilename,
  prepareAudioForTranscription,
  mergeChunkTranscripts,
} from "../audio.js";
import {
  withRetry,
  scrubSecrets,
  CALL1_SYSTEM_PROMPT,
  CALL1_USER_PROMPT,
  parseVerbatimTranscriptOutput,
  normalizeIsoLang,
  langLabelFromIso,
  TRANSLATION_SCHEMA,
  sanitizeSchemaForGemini,
  chunkSegmentsForTranslation,
} from "../intelligence.js";

export const TRANSCRIPTION_PROVIDER_IDS = ["groq", "openai", "gemini", "openrouter", "self_hosted"];
export const TRANSLATION_PROVIDER_IDS = ["groq", "gemini", "openrouter", "libretranslate"];

/** Default platform policy: Groq Whisper stays #1 default for STT and translation. */
export const DEFAULT_AUDIO_POLICY = {
  transcription_order: ["groq", "openai", "gemini", "openrouter"],
  translation_order: ["groq", "gemini", "openrouter"],
  enabled_providers: {
    groq: true,
    openai: true,
    gemini: true,
    openrouter: true,
    self_hosted: false,
    libretranslate: false,
  },
  groq_stt_model: "whisper-large-v3-turbo",
  groq_indic_model: "whisper-large-v3",
  timeout_ms: 90_000,
  max_retries: 2,
  min_duration_sec: 10,
  whisper_url: "",
  whisper_model: "Systran/faster-whisper-large-v3",
  libretranslate_url: "",
};

/** Published approximate USD pricing table for cost estimation & Admin dashboards. */
export const PROVIDER_PRICING_USD = {
  groq: {
    "whisper-large-v3-turbo": { audioPerHour: 0.04 },
    "whisper-large-v3": { audioPerHour: 0.111 },
    default: { audioPerHour: 0.04, inputPer1M: 0.59, outputPer1M: 0.79 },
  },
  openai: {
    "whisper-1": { audioPerHour: 0.36 },
    default: { audioPerHour: 0.36, inputPer1M: 0.15, outputPer1M: 0.6 },
  },
  gemini: {
    default: { audioPerHour: 0.0, inputPer1M: 0.3, outputPer1M: 2.5 },
  },
  openrouter: {
    default: { audioPerHour: 0.0, inputPer1M: 0.3, outputPer1M: 2.5 },
  },
  self_hosted: {
    default: { audioPerHour: 0, inputPer1M: 0, outputPer1M: 0 },
  },
  libretranslate: {
    default: { audioPerHour: 0, inputPer1M: 0, outputPer1M: 0 },
  },
};

export function estimateOperationCostUsd({
  provider = "groq",
  model = "",
  audioSeconds = 0,
  inputTokens = 0,
  outputTokens = 0,
} = {}) {
  const provTable = PROVIDER_PRICING_USD[provider] || PROVIDER_PRICING_USD.groq;
  const spec = (model && provTable[model]) || provTable.default || {};
  const audioCost = spec.audioPerHour ? (Math.max(0, Number(audioSeconds) || 0) / 3600) * spec.audioPerHour : 0;
  const inCost = spec.inputPer1M ? (Math.max(0, Number(inputTokens) || 0) / 1_000_000) * spec.inputPer1M : 0;
  const outCost = spec.outputPer1M ? (Math.max(0, Number(outputTokens) || 0) / 1_000_000) * spec.outputPer1M : 0;
  // Estimate multimodal audio token cost (~32 tokens/sec) if LLM audio model returned 0 token metadata
  const impliedAudioTok = !spec.audioPerHour && spec.inputPer1M && audioSeconds > 0 && inputTokens === 0
    ? ((audioSeconds * 32) / 1_000_000) * spec.inputPer1M
    : 0;
  return Math.round((audioCost + inCost + outCost + impliedAudioTok) * 1_000_000) / 1_000_000;
}

const CODE_SWITCH_HINTS = {
  hi: "Hindi phone call. Expect Devanagari and occasional English loanwords.",
  hinglish: "Hindi and English mixed Hinglish phone call. Preserve English business terms naturally alongside Hindi speech.",
  en: "English phone call, Indian or international accent.",
  ml: "ഹലോ, നമസ്കാരം.",
  ta: "வணக்கம், தமிழ் தொலைபேசி உரையாடல்.",
  te: "నమస్కారం, తెలుగు ఫోన్ సంభాషణ.",
  kn: "ನಮಸ್ಕಾರ, ಕನ್ನಡ ದೂರವಾಣಿ ಸಂಭಾಷಣೆ.",
};

const LANG_ALIAS = {
  auto: { iso: "", whisperIso: "", label: "Auto-detect" },
  ml: { iso: "ml", whisperIso: "ml", label: "Malayalam" },
  malayalam: { iso: "ml", whisperIso: "ml", label: "Malayalam" },
  en: { iso: "en", whisperIso: "en", label: "English" },
  english: { iso: "en", whisperIso: "en", label: "English" },
  hi: { iso: "hi", whisperIso: "hi", label: "Hindi" },
  hindi: { iso: "hi", whisperIso: "hi", label: "Hindi" },
  hinglish: { iso: "hi-en", whisperIso: "hi", label: "Hinglish" },
  "hi-en": { iso: "hi-en", whisperIso: "hi", label: "Hinglish" },
  "hi_en": { iso: "hi-en", whisperIso: "hi", label: "Hinglish" },
  ta: { iso: "ta", whisperIso: "ta", label: "Tamil" },
  tamil: { iso: "ta", whisperIso: "ta", label: "Tamil" },
  ar: { iso: "ar", whisperIso: "ar", label: "Arabic" },
  arabic: { iso: "ar", whisperIso: "ar", label: "Arabic" },
  kn: { iso: "kn", whisperIso: "kn", label: "Kannada" },
  kannada: { iso: "kn", whisperIso: "kn", label: "Kannada" },
  te: { iso: "te", whisperIso: "te", label: "Telugu" },
  telugu: { iso: "te", whisperIso: "te", label: "Telugu" },
  bn: { iso: "bn", whisperIso: "bn", label: "Bengali" },
  bengali: { iso: "bn", whisperIso: "bn", label: "Bengali" },
  mr: { iso: "mr", whisperIso: "mr", label: "Marathi" },
  marathi: { iso: "mr", whisperIso: "mr", label: "Marathi" },
  ur: { iso: "ur", whisperIso: "ur", label: "Urdu" },
  urdu: { iso: "ur", whisperIso: "ur", label: "Urdu" },
};

export function normalizeSttLanguage(lang = "auto") {
  const key = String(lang || "auto").trim().toLowerCase();
  if (!key || key === "auto") return { iso: "", whisperIso: "", label: "Auto-detect" };
  return (
    LANG_ALIAS[key] || {
      iso: key.slice(0, 8),
      whisperIso: key.slice(0, 2),
      label: key.charAt(0).toUpperCase() + key.slice(1),
    }
  );
}

/** Detect mixed Hinglish or native script conservatively after Whisper/LLM response. */
export function detectTranscriptLanguage(text = "", reportedLang = "", hint = "auto") {
  const hintInfo = normalizeSttLanguage(hint);
  if (hintInfo.iso === "hi-en") return { isoLanguage: "hi-en", language: "Hinglish" };
  if (hintInfo.iso) return { isoLanguage: hintInfo.iso, language: hintInfo.label };

  const clean = String(text || "");
  const hasDevanagari = /[\u0900-\u097F]/.test(clean);
  const latinWords = clean.match(/\b[a-zA-Z]{2,}\b/g) || [];
  const devanagariWords = clean.match(/[\u0900-\u097F]{2,}/g) || [];
  const lower = clean.toLowerCase();
  const romanHindiMarkers = (lower.match(/\b(namaste|haan|nahi|theek|acha|achha|kaise|kya|kab|aap|hum|mera|aapka|bhaiya|sir|ji|paisa|baat|karna|chahiye|batao)\b/g) || []).length;

  if (hasDevanagari && latinWords.length >= 4 && devanagariWords.length >= 2) {
    return { isoLanguage: "hi-en", language: "Hinglish" };
  }
  if (!hasDevanagari && romanHindiMarkers >= 2 && latinWords.length >= 5) {
    return { isoLanguage: "hi-en", language: "Hinglish" };
  }
  if (/[\u0D00-\u0D7F]/.test(clean)) return { isoLanguage: "ml", language: "Malayalam" };
  if (hasDevanagari) return { isoLanguage: "hi", language: "Hindi" };
  if (/[\u0B80-\u0BFF]/.test(clean)) return { isoLanguage: "ta", language: "Tamil" };
  if (/[\u0C00-\u0C7F]/.test(clean)) return { isoLanguage: "te", language: "Telugu" };
  if (/[\u0C80-\u0CFF]/.test(clean)) return { isoLanguage: "kn", language: "Kannada" };

  const iso = normalizeIsoLang(reportedLang || "en");
  return { isoLanguage: iso, language: langLabelFromIso(iso) };
}

/** Merge platform audio_policy (encrypted platform_settings) and tenant overrides cleanly. */
export async function resolveAudioPolicy(tid) {
  const [platPolicy, tenantPolicy] = await Promise.all([
    platform("audio_policy").catch(() => ({})),
    tid ? getSetting(tid, "audio_policy", {}).catch(() => ({})) : Promise.resolve({}),
  ]);

  const txOrder = Array.isArray(tenantPolicy?.transcription_order) && tenantPolicy.transcription_order.length
    ? tenantPolicy.transcription_order
    : Array.isArray(platPolicy?.transcription_order) && platPolicy.transcription_order.length
    ? platPolicy.transcription_order
    : DEFAULT_AUDIO_POLICY.transcription_order;

  const trOrder = Array.isArray(tenantPolicy?.translation_order) && tenantPolicy.translation_order.length
    ? tenantPolicy.translation_order
    : Array.isArray(platPolicy?.translation_order) && platPolicy.translation_order.length
    ? platPolicy.translation_order
    : DEFAULT_AUDIO_POLICY.translation_order;

  const enabled = {
    ...DEFAULT_AUDIO_POLICY.enabled_providers,
    ...(platPolicy?.enabled_providers || {}),
  };

  // Explicit tenant opt-out/opt-in never re-enables a provider disabled platform-wide unless BYOK
  if (tenantPolicy?.enabled_providers && typeof tenantPolicy.enabled_providers === "object") {
    for (const [k, v] of Object.entries(tenantPolicy.enabled_providers)) {
      if (v === false) enabled[k] = false;
    }
  }

  return {
    transcription_order: [...new Set(txOrder.filter((p) => TRANSCRIPTION_PROVIDER_IDS.includes(p)))],
    translation_order: [...new Set(trOrder.filter((p) => TRANSLATION_PROVIDER_IDS.includes(p)))],
    enabled_providers: enabled,
    groq_stt_model: platPolicy?.groq_stt_model || DEFAULT_AUDIO_POLICY.groq_stt_model,
    groq_indic_model: platPolicy?.groq_indic_model || DEFAULT_AUDIO_POLICY.groq_indic_model,
    timeout_ms: Math.max(10_000, Math.min(300_000, Number(platPolicy?.timeout_ms ?? DEFAULT_AUDIO_POLICY.timeout_ms))),
    max_retries: Math.max(1, Math.min(4, Number(platPolicy?.max_retries ?? DEFAULT_AUDIO_POLICY.max_retries))),
    min_duration_sec: Math.max(0, Number(tenantPolicy?.min_duration_sec ?? platPolicy?.min_duration_sec ?? DEFAULT_AUDIO_POLICY.min_duration_sec)),
    whisper_url: String(platPolicy?.whisper_url || process.env.WHISPER_URL || "").trim(),
    whisper_api_key: String(platPolicy?.whisper_api_key || process.env.WHISPER_API_KEY || "").trim(),
    whisper_model: String(platPolicy?.whisper_model || process.env.WHISPER_MODEL || DEFAULT_AUDIO_POLICY.whisper_model).trim(),
    libretranslate_url: String(platPolicy?.libretranslate_url || "").trim(),
    libretranslate_api_key: String(platPolicy?.libretranslate_api_key || "").trim(),
  };
}

/** Insert a per-call/per-request usage event row without ever logging PII (no phones/transcripts/secrets). */
export async function recordUsageEvent(
  tid,
  {
    callId = null,
    operation = "transcribe",
    provider = "groq",
    model = "",
    audioSeconds = 0,
    inputTokens = 0,
    outputTokens = 0,
    costEstimateUsd = null,
    status = "success",
    errorCode = null,
    durationMs = 0,
    languageHint = null,
    detectedLanguage = null,
  }
) {
  if (!tid) return 0;
  const cost =
    costEstimateUsd !== null && Number.isFinite(Number(costEstimateUsd))
      ? Number(costEstimateUsd)
      : estimateOperationCostUsd({ provider, model, audioSeconds, inputTokens, outputTokens });

  await q(
    `INSERT INTO ai_usage_events(
       tenant_id, call_id, operation, provider, model,
       audio_seconds, input_tokens, output_tokens, cost_estimate_usd,
       status, error_code, duration_ms, language_hint, detected_language
     )
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      tid,
      callId || null,
      operation,
      provider,
      model || "unknown",
      Math.max(0, Math.round(Number(audioSeconds) || 0)),
      Math.max(0, Math.round(Number(inputTokens) || 0)),
      Math.max(0, Math.round(Number(outputTokens) || 0)),
      cost,
      status,
      errorCode ? scrubSecrets(String(errorCode)).slice(0, 120) : null,
      Math.max(0, Math.round(Number(durationMs) || 0)),
      languageHint ? String(languageHint).slice(0, 24) : null,
      detectedLanguage ? String(detectedLanguage).slice(0, 40) : null,
    ]
  ).catch(() => {});
  return cost;
}

function normalizeWhisperUrl(rawUrl = "") {
  const clean = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  return clean.endsWith("/v1/audio/transcriptions") ? clean : `${clean}/v1/audio/transcriptions`;
}

const WHISPER_HALLUCINATION_RE =
  /calls are mainly malayalam|verbatim phone call transcript|do not substitute tamil script|malayalam phone call transcript|thank you for watching|thanks for watching|please subscribe|subtitles by|amara\.org/i;

export function isWhisperHallucination(text = "") {
  const s = String(text || "").trim();
  if (!s) return true;
  if (WHISPER_HALLUCINATION_RE.test(s)) return true;
  const cleaned = s.replace(/[.,!?।\s]+/g, "");
  if (cleaned === CODE_SWITCH_HINTS.ml.replace(/[.,!?।\s]+/g, "")) return true;
  const words = s.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 10 && new Set(words).size <= 2) return true;
  return false;
}

async function runWhisperHttpChunk({ url, apiKey, model, chunk, langInfo, prompt, timeoutMs }) {
  const fd = new FormData();
  const uploadName = normalizeAudioFilename(chunk.filename, chunk.ext);
  fd.append("file", new Blob([chunk.buffer], { type: chunk.mimeType || "audio/flac" }), uploadName);
  fd.append("model", model);
  fd.append("response_format", "verbose_json");
  fd.append("temperature", "0");
  if (langInfo.whisperIso) fd.append("language", langInfo.whisperIso);
  if (prompt) fd.append("prompt", prompt);

  const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  const r = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers,
    body: fd,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = Object.assign(new Error(j.error?.message || `STT HTTP ${r.status}`), {
      status: r.status,
      nonRetryable: [400, 401, 403, 404, 412, 413, 422].includes(r.status),
    });
    throw err;
  }
  const segments = Array.isArray(j.segments)
    ? j.segments
        .map((s) => ({
          start_sec: Math.round(Number(s.start || 0) * 100) / 100,
          end_sec: Math.round(Number(s.end || 0) * 100) / 100,
          text: String(s.text || "").trim(),
        }))
        .filter((s) => s.text && !isWhisperHallucination(s.text))
    : [];
  const text = String(j.text || "").trim() || segments.map((s) => s.text).join(" ");
  if (!text || isWhisperHallucination(text)) {
    throw new Error("Empty or hallucinated transcript returned");
  }
  return {
    offsetSec: chunk.offsetSec || 0,
    text,
    isoLanguage: j.language || langInfo.iso || "en",
    segments,
    turns: [],
    duration: Number(j.duration || chunk.durationSec || 0),
    tokens: { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 },
  };
}

/**
 * Pluggable Speech-to-Text Router:
 * Executes enabled + configured providers in policy.transcription_order (Groq default),
 * enforces format limits + automatic overlap chunking, bounded backoff retries, and per-call usage logs.
 */
export async function transcribeWithProviders(
  tid,
  {
    callId = null,
    buffer,
    filename = "call.m4a",
    mimeType = "audio/mp4",
    ext = "m4a",
    durationSec = 0,
    language = "auto",
  },
  deps
) {
  const { resolveAiConfig, checkAndNotifyAiCap, recordAiUsage, runGeminiAudioChunk, runOpenRouterAudioChunk } = deps;
  const [aiCfg, policy] = await Promise.all([resolveAiConfig(tid), resolveAudioPolicy(tid)]);
  await checkAndNotifyAiCap(tid, aiCfg.byok, "stt");

  const langInfo = normalizeSttLanguage(language);
  const hintPrompt = CODE_SWITCH_HINTS[langInfo.iso] || (langInfo.whisperIso ? CODE_SWITCH_HINTS[langInfo.whisperIso] : "");

  // Resolve available providers strictly in configured order; disabled providers are NEVER called.
  const candidates = [];
  for (const pid of policy.transcription_order) {
    if (!policy.enabled_providers[pid]) continue;
    if (pid === "groq" && aiCfg.groqKey) {
      const model =
        langInfo.whisperIso === "ml" || langInfo.whisperIso === "hi"
          ? policy.groq_indic_model || "whisper-large-v3"
          : policy.groq_stt_model || aiCfg.sttModel || "whisper-large-v3-turbo";
      candidates.push({ provider: "groq", kind: "whisper", url: "https://api.groq.com/openai/v1/audio/transcriptions", key: aiCfg.groqKey, model });
    } else if (pid === "openai" && aiCfg.openaiKey) {
      candidates.push({ provider: "openai", kind: "whisper", url: "https://api.openai.com/v1/audio/transcriptions", key: aiCfg.openaiKey, model: "whisper-1" });
    } else if (pid === "gemini" && aiCfg.geminiKey) {
      candidates.push({ provider: "gemini", kind: "gemini", key: aiCfg.geminiKey, model: process.env.GEMINI_STT_MODEL || aiCfg.geminiModel || "gemini-2.5-flash" });
    } else if (pid === "openrouter" && aiCfg.openrouterKey) {
      candidates.push({ provider: "openrouter", kind: "openrouter", key: aiCfg.openrouterKey, model: "google/gemini-2.5-flash" });
    } else if (pid === "self_hosted" && policy.whisper_url) {
      candidates.push({ provider: "self_hosted", kind: "whisper", url: normalizeWhisperUrl(policy.whisper_url), key: policy.whisper_api_key, model: policy.whisper_model });
    }
  }

  if (!candidates.length) {
    throw Object.assign(
      new Error("No enabled transcription provider with credentials (configure Groq/OpenAI/Gemini or enable a provider in Admin Settings)"),
      { status: 412, nonRetryable: true }
    );
  }

  const prepCache = new Map();
  const getPreparedFor = async (providerId) => {
    const limits = PROVIDER_AUDIO_LIMITS[providerId] || PROVIDER_AUDIO_LIMITS.groq;
    const key = `${limits.maxBytes}:${limits.chunkDurationSec}:${limits.overlapSec}`;
    if (!prepCache.has(key)) {
      prepCache.set(
        key,
        await prepareAudioForTranscription(buffer, {
          filename,
          mimeType,
          ext,
          durationSec,
          maxProviderBytes: limits.maxBytes,
          chunkDurationSec: limits.chunkDurationSec,
          overlapSec: limits.overlapSec,
        })
      );
    }
    return { prep: prepCache.get(key), limits };
  };

  let lastErr = null;
  for (const cand of candidates) {
    const t0 = Date.now();
    try {
      const { prep, limits } = await getPreparedFor(cand.provider);
      // Skip provider cleanly if raw container is unsupported and ffmpeg could not transcode it
      if (!prep.enhanced && prep.ext && !limits.formats.has(prep.ext)) {
        throw Object.assign(new Error(`Format .${prep.ext} requires ffmpeg conversion before sending to ${cand.provider}`), {
          status: 400,
          nonRetryable: true,
          code: "unsupported_format",
        });
      }
      if (prep.chunks.some((ch) => ch.buffer.length > limits.maxBytes)) {
        throw Object.assign(new Error(`Audio exceeds ${cand.provider} per-request size limit without ffmpeg chunking`), {
          status: 413,
          nonRetryable: true,
          code: "payload_too_large",
        });
      }

      const chunkResults = [];
      for (const chunk of prep.chunks) {
        const resChunk = await withRetry(
          async () => {
            if (cand.kind === "whisper") {
              return await runWhisperHttpChunk({
                url: cand.url,
                apiKey: cand.key,
                model: cand.model,
                chunk,
                langInfo,
                prompt: hintPrompt,
                timeoutMs: policy.timeout_ms,
              });
            }
            if (cand.kind === "gemini") {
              return await runGeminiAudioChunk({ apiKey: cand.key, model: cand.model, chunk, langInfo, timeoutMs: policy.timeout_ms });
            }
            return await runOpenRouterAudioChunk({ apiKey: cand.key, model: cand.model, chunk, langInfo, timeoutMs: policy.timeout_ms });
          },
          { maxAttempts: policy.max_retries }
        );
        chunkResults.push(resChunk);
      }

      const merged = mergeChunkTranscripts(chunkResults);
      const langRes = detectTranscriptLanguage(merged.text, merged.isoLanguage, language);
      const estSec = Math.max(1, Math.round(Number(durationSec) || Number(prep.preparedDurationSec) || buffer.length / 4000));
      const costUsd = await recordUsageEvent(tid, {
        callId,
        operation: "transcribe",
        provider: cand.provider,
        model: cand.model,
        audioSeconds: estSec,
        inputTokens: merged.tokens.promptTokens,
        outputTokens: merged.tokens.outputTokens,
        status: "success",
        durationMs: Date.now() - t0,
        languageHint: language,
        detectedLanguage: langRes.language,
      });
      await recordAiUsage(tid, {
        sttCalls: 1,
        sttSeconds: estSec,
        aiTokens: merged.tokens.totalTokens,
        meta: { prov: cand.provider, model: cand.model, chunked: prep.chunked, enhanced: prep.enhanced, costUsd, ms: Date.now() - t0 },
      });

      return {
        text: merged.text,
        isoLanguage: langRes.isoLanguage,
        language: langRes.language,
        segments: merged.segments,
        turns: merged.turns,
        provider: cand.provider,
        model: cand.model,
        audioFormat: prep.ext || ext,
        chunked: prep.chunked,
        enhanced: prep.enhanced,
        costEstimateUsd: costUsd,
        tokens: merged.tokens,
      };
    } catch (err) {
      lastErr = err;
      await recordUsageEvent(tid, {
        callId,
        operation: "transcribe",
        provider: cand.provider,
        model: cand.model,
        audioSeconds: durationSec || 0,
        status: "failed",
        errorCode: err?.code || `http_${err?.status || 500}`,
        durationMs: Date.now() - t0,
        languageHint: language,
      });
    }
  }

  throw Object.assign(new Error(scrubSecrets(lastErr?.message || "Transcription failed across enabled providers")), {
    status: lastErr?.status || 502,
    code: lastErr?.code,
    nonRetryable: lastErr?.nonRetryable,
  });
}

const LIBRE_ISO_MAP = {
  english: "en",
  hindi: "hi",
  hinglish: "hi",
  malayalam: "ml",
  tamil: "ta",
  telugu: "te",
  kannada: "kn",
  bengali: "bn",
  marathi: "mr",
  urdu: "ur",
  arabic: "ar",
  french: "fr",
  spanish: "es",
  german: "de",
};

function toLibreTargetCode(targetLanguage = "English") {
  const k = String(targetLanguage || "en").trim().toLowerCase();
  return LIBRE_ISO_MAP[k] || (k.length === 2 ? k : "en");
}

/**
 * Pluggable Translation Router:
 * Executes enabled translation providers in policy.translation_order with chunking, retries & usage logging.
 */
export async function translateWithProviders(
  tid,
  turns = [],
  targetLanguage = "English",
  { callId = null } = {},
  deps
) {
  const { resolveAiConfig, checkAndNotifyAiCap, recordAiUsage, callStructuredProviderJson } = deps;
  const [aiCfg, policy] = await Promise.all([resolveAiConfig(tid), resolveAudioPolicy(tid)]);
  await checkAndNotifyAiCap(tid, aiCfg.byok, "ai");

  const chunks = chunkSegmentsForTranslation(turns, 6000);
  if (!chunks.length) {
    return {
      translatedTurns: turns,
      translatedText: "",
      provider: "none",
      model: "none",
      costEstimateUsd: 0,
      tokens: { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 },
    };
  }

  const candidates = [];
  for (const pid of policy.translation_order) {
    if (!policy.enabled_providers[pid]) continue;
    if (pid === "groq" && aiCfg.groqKey) {
      candidates.push({ provider: "groq", model: aiCfg.groqModel || "llama-3.3-70b-versatile", key: aiCfg.groqKey });
    } else if (pid === "gemini" && aiCfg.geminiKey) {
      candidates.push({ provider: "gemini", model: aiCfg.geminiFastModel || aiCfg.geminiModel || "gemini-2.5-flash", key: aiCfg.geminiKey });
    } else if (pid === "openrouter" && aiCfg.openrouterKey) {
      candidates.push({ provider: "openrouter", model: aiCfg.openrouterModel || "openai/gpt-4o-mini", key: aiCfg.openrouterKey });
    } else if (pid === "libretranslate" && policy.libretranslate_url) {
      candidates.push({ provider: "libretranslate", model: "libretranslate", key: policy.libretranslate_api_key, url: policy.libretranslate_url });
    }
  }

  if (!candidates.length) {
    throw Object.assign(new Error("No enabled translation provider with credentials"), { status: 412, nonRetryable: true });
  }

  const geminiSchema = sanitizeSchemaForGemini(z.toJSONSchema(TRANSLATION_SCHEMA));
  const systemPrompt = `Translate every transcript segment accurately into natural ${targetLanguage}. Handle Hindi, English, Hinglish code-switching, and regional Indian terms cleanly without omitting segments. Keep exact "index" integers. Return strict JSON: {"segments":[{"index":number,"text":string}]}.`;

  let lastErr = null;
  for (const cand of candidates) {
    const t0 = Date.now();
    try {
      const translatedByIdx = new Map();
      let totalTok = { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 };

      if (cand.provider === "libretranslate") {
        const target = toLibreTargetCode(targetLanguage);
        const endpoint = `${cand.url.replace(/\/+$/, "")}/translate`;
        for (const chunk of chunks) {
          for (const seg of chunk) {
            const res = await withRetry(async () => {
              const r = await fetch(endpoint, {
                method: "POST",
                signal: AbortSignal.timeout(policy.timeout_ms),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  q: seg.text,
                  source: "auto",
                  target,
                  format: "text",
                  ...(cand.key ? { api_key: cand.key } : {}),
                }),
              });
              const j = await r.json().catch(() => ({}));
              if (!r.ok) throw Object.assign(new Error(j.error || `LibreTranslate HTTP ${r.status}`), { status: r.status });
              return j;
            }, { maxAttempts: policy.max_retries });
            translatedByIdx.set(seg.index, String(res.translatedText || "").trim());
          }
        }
      } else {
        for (const chunk of chunks) {
          const payload = JSON.stringify({ segments: chunk });
          const res = await callStructuredProviderJson(tid, {
            provider: cand.provider,
            model: cand.model,
            apiKey: cand.key,
            systemPrompt,
            userPrompt: payload,
            zodSchema: TRANSLATION_SCHEMA,
            geminiSchema,
            maxTokens: Math.min(4096, Math.max(800, payload.length * 2)),
            temperature: 0.2,
            timeoutMs: Math.min(policy.timeout_ms, 30_000),
            maxRetries: policy.max_retries,
          });
          for (const seg of res.parsed.segments) {
            translatedByIdx.set(seg.index, String(seg.text || "").trim());
          }
          totalTok = {
            promptTokens: totalTok.promptTokens + res.tokens.promptTokens,
            outputTokens: totalTok.outputTokens + res.tokens.outputTokens,
            thoughtsTokens: totalTok.thoughtsTokens + res.tokens.thoughtsTokens,
            totalTokens: totalTok.totalTokens + res.tokens.totalTokens,
          };
        }
      }

      const costUsd = await recordUsageEvent(tid, {
        callId,
        operation: "translate",
        provider: cand.provider,
        model: cand.model,
        inputTokens: totalTok.promptTokens,
        outputTokens: totalTok.outputTokens,
        status: "success",
        durationMs: Date.now() - t0,
        detectedLanguage: targetLanguage,
      });
      await recordAiUsage(tid, {
        aiCalls: chunks.length,
        aiTokens: totalTok.totalTokens,
        meta: { stage: "translation", prov: cand.provider, model: cand.model, chunks: chunks.length, costUsd },
      });

      const updatedTurns = turns.map((t, idx) => ({
        ...t,
        translated: translatedByIdx.get(idx) || t.translated || t.text || "",
      }));
      const translatedText = updatedTurns.map((t) => `${t.speaker}: ${t.translated}`).join("\n");
      return {
        translatedTurns: updatedTurns,
        translatedText,
        provider: cand.provider,
        model: cand.model,
        costEstimateUsd: costUsd,
        tokens: totalTok,
      };
    } catch (err) {
      lastErr = err;
      await recordUsageEvent(tid, {
        callId,
        operation: "translate",
        provider: cand.provider,
        model: cand.model,
        status: "failed",
        errorCode: err?.code || `http_${err?.status || 500}`,
        durationMs: Date.now() - t0,
        detectedLanguage: targetLanguage,
      });
    }
  }

  throw Object.assign(new Error(scrubSecrets(lastErr?.message || "Translation failed across enabled providers")), {
    status: lastErr?.status || 502,
    code: lastErr?.code,
    nonRetryable: lastErr?.nonRetryable,
  });
}
