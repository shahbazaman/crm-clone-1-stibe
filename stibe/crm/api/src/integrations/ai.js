import { getIntegration, platform } from "../util.js";

/** Merge platform-level and tenant-level AI configuration, resolving OpenRouter keys in Groq slot. */
export async function resolveAiConfig(tid) {
  const plat = await platform("ai");
  const over = await getIntegration(tid, "ai");
  const p = { ...plat, ...Object.fromEntries(Object.entries(over).filter(([, v]) => v)) };
  const groqIsOpenRouter = typeof p.groq_key === "string" && p.groq_key.trim().startsWith("sk-or-");
  return {
    provider: p.provider || "groq",
    openrouterKey: p.openrouter_key || (groqIsOpenRouter ? p.groq_key : ""),
    openrouterModel: p.openrouter_model || (groqIsOpenRouter ? p.groq_model : "") || "openai/gpt-4o-mini",
    groqKey: groqIsOpenRouter ? "" : p.groq_key || "",
    groqModel: p.groq_model || "llama-3.3-70b-versatile",
    geminiKey: p.gemini_key || "",
    geminiModel: p.gemini_model || "gemini-2.0-flash",
    openaiKey: p.openai_key || process.env.OPENAI_API_KEY || "",
    sttModel: p.stt_model || "whisper-large-v3-turbo",
  };
}

async function callOpenAiCompat(url, apiKey, model, messages, { json, max, extraHeaders = {} }) {
  const r = await fetch(url, {
    method: "POST",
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
  return j.choices?.[0]?.message?.content || "";
}

/** Chat completion across Groq, OpenRouter, and Gemini with automatic fallback. */
export async function ai(tid, messages, { json = false, max = 1200 } = {}) {
  const c = await resolveAiConfig(tid);
  const order =
    c.provider === "gemini"
      ? ["gemini", "openrouter", "groq"]
      : c.provider === "openrouter"
      ? ["openrouter", "gemini", "groq"]
      : ["groq", "openrouter", "gemini"];

  let err;
  for (const prov of order) {
    try {
      if (prov === "groq" && c.groqKey) {
        return await callOpenAiCompat(
          "https://api.groq.com/openai/v1/chat/completions",
          c.groqKey,
          c.groqModel,
          messages,
          { json, max }
        );
      }
      if (prov === "openrouter" && c.openrouterKey) {
        return await callOpenAiCompat(
          "https://openrouter.ai/api/v1/chat/completions",
          c.openrouterKey,
          c.openrouterModel,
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
      }
      if (prov === "gemini" && c.geminiKey) {
        const sys = messages
          .filter((m) => m.role === "system")
          .map((m) => m.content)
          .join("\n");
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${c.geminiModel}:generateContent?key=${c.geminiKey}`,
          {
            method: "POST",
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
        return j.candidates?.[0]?.content?.parts?.[0]?.text || "";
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
export async function transcribeAudio(tid, { buffer, filename = "call.m4a", mimeType = "audio/mp4" }) {
  const c = await resolveAiConfig(tid);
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

  let lastErr;
  for (const ep of endpoints) {
    try {
      const fd = new FormData();
      fd.append("file", new Blob([buffer], { type: mimeType }), filename);
      fd.append("model", ep.model);
      fd.append("response_format", "json");
      const r = await fetch(ep.url, {
        method: "POST",
        headers: { Authorization: "Bearer " + ep.key },
        body: fd,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error?.message || `STT HTTP ${r.status}`);
      if (!j.text) throw new Error("Empty transcript returned");
      return { text: j.text, provider: ep.provider };
    } catch (e) {
      lastErr = e;
    }
  }
  throw Object.assign(new Error(lastErr?.message || "Transcription failed"), { status: 502 });
}
