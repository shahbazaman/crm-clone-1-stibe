import { getIntegration, platform } from "../util.js";
// Groq (default) with Gemini fallback. Keys: Admin → Settings → AI (platform) or per-tenant override.
export async function ai(tid, messages, { json = false, max = 1200 } = {}) {
  const p = { ...(await platform("ai")), ...(await getIntegration(tid, "ai")) }; const order = p.provider === "gemini" ? ["gemini", "groq"] : ["groq", "gemini"]; let err;
  for (const prov of order) try {
    if (prov === "groq" && p.groq_key) { const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { Authorization: "Bearer " + p.groq_key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: p.groq_model || "llama-3.3-70b-versatile", messages, max_tokens: max, response_format: json ? { type: "json_object" } : undefined }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error?.message); return j.choices[0].message.content; }
    if (prov === "gemini" && p.gemini_key) { const sys = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n"); const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${p.gemini_model || "gemini-2.0-flash"}:generateContent?key=${p.gemini_key}`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ systemInstruction: sys ? { parts: [{ text: sys }] } : undefined, contents: messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })), generationConfig: { maxOutputTokens: max, responseMimeType: json ? "application/json" : undefined } }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error?.message); return j.candidates[0].content.parts[0].text; }
  } catch (e) { err = e; }
  throw Object.assign(new Error(err ? "AI error: " + err.message : "No AI key configured (Admin → Settings → AI)"), { status: err ? 502 : 412 });
}
