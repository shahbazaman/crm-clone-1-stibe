import { getIntegration, platform } from "../util.js";

// Supports Groq, OpenRouter (including sk-or- keys), and Google Gemini with automatic fallback.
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

export async function ai(tid, messages, { json = false, max = 1200 } = {}) {
  const plat = await platform("ai");
  const over = await getIntegration(tid, "ai");
  const p = { ...plat, ...Object.fromEntries(Object.entries(over).filter(([, v]) => v)) };

  // Auto-detect OpenRouter key even if pasted into the Groq field
  const groqIsOpenRouter = typeof p.groq_key === "string" && p.groq_key.trim().startsWith("sk-or-");
  const openrouterKey = p.openrouter_key || (groqIsOpenRouter ? p.groq_key : "");
  const openrouterModel = p.openrouter_model || (groqIsOpenRouter ? p.groq_model : "") || "openai/gpt-4o-mini";
  const groqKey = groqIsOpenRouter ? "" : p.groq_key;

  const order =
    p.provider === "gemini"
      ? ["gemini", "openrouter", "groq"]
      : p.provider === "openrouter"
      ? ["openrouter", "gemini", "groq"]
      : ["groq", "openrouter", "gemini"];

  let err;
  for (const prov of order) {
    try {
      if (prov === "groq" && groqKey) {
        return await callOpenAiCompat(
          "https://api.groq.com/openai/v1/chat/completions",
          groqKey,
          p.groq_model || "llama-3.3-70b-versatile",
          messages,
          { json, max }
        );
      }
      if (prov === "openrouter" && openrouterKey) {
        return await callOpenAiCompat(
          "https://openrouter.ai/api/v1/chat/completions",
          openrouterKey,
          openrouterModel,
          messages,
          {
            json,
            max,
            extraHeaders: {
              "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
              "X-Title": "Stibe CRM",
            },
          }
        );
      }
      if (prov === "gemini" && p.gemini_key) {
        const sys = messages
          .filter((m) => m.role === "system")
          .map((m) => m.content)
          .join("\n");
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${p.gemini_model || "gemini-2.0-flash"}:generateContent?key=${p.gemini_key}`,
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
    new Error(err ? "AI error: " + err.message : "No AI key configured (Admin → Settings → AI)"),
    { status: err ? 502 : 412 }
  );
}
