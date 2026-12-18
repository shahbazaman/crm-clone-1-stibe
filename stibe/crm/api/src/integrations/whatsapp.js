import { one } from "../util.js";
import { decrypt } from "../crypto.js";

export async function conn(tid) {
  const c = await one(
    "SELECT * FROM whatsapp_connections WHERE tenant_id=$1 AND status='connected' ORDER BY created_at DESC LIMIT 1",
    [tid]
  );
  if (!c) throw Object.assign(new Error("WhatsApp is not connected (Settings → WhatsApp → WhatsApp Connections)"), { status: 412 });
  return { ...c, token: decrypt(c.access_token_enc).token };
}

export async function sendText(tid, to, body) {
  const c = await conn(tid);
  return call(c, { messaging_product: "whatsapp", to: to.replace(/\D/g, ""), type: "text", text: { body } });
}

/** Upload local file buffer directly to WhatsApp Cloud API Media endpoint; returns Meta media_id. */
export async function uploadMediaBuffer(tid, { buffer, filename = "file", contentType = "application/octet-stream" }) {
  const c = await conn(tid);
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", contentType);
  form.append("file", new Blob([buffer], { type: contentType }), filename);
  const r = await fetch(`https://graph.facebook.com/v21.0/${c.phone_number_id}/media`, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: { Authorization: "Bearer " + c.token },
    body: form,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) {
    throw Object.assign(new Error(j.error?.message || "WhatsApp media upload error"), { status: 502, code: j.error?.code });
  }
  return j.id;
}

/** Send image, document (PDF brochure), audio/voice note, or video via WhatsApp Cloud API. */
export async function sendMedia(tid, to, { type = "document", url, media_id, caption, filename }) {
  const kind = ["image", "document", "audio", "video"].includes(type) ? type : "document";
  const c = await conn(tid);
  const media = media_id ? { id: media_id } : { link: url };
  if (caption && kind !== "audio") media.caption = caption;
  if (filename && kind === "document") media.filename = filename;
  return call(c, { messaging_product: "whatsapp", to: to.replace(/\D/g, ""), type: kind, [kind]: media });
}

export async function sendTemplate(tid, to, name, lang = "en", params = []) {
  const c = await conn(tid);
  return call(c, {
    messaging_product: "whatsapp",
    to: to.replace(/\D/g, ""),
    type: "template",
    template: {
      name,
      language: { code: lang },
      components: params.length ? [{ type: "body", parameters: params.map((t) => ({ type: "text", text: t })) }] : [],
    },
  });
}

async function call(c, payload) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${c.phone_number_id}/messages`, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: "Bearer " + c.token, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error?.message || "WhatsApp API error"), { status: 502, code: j.error?.code });
  return j.messages?.[0]?.id;
}

export async function listTemplates(tid) {
  const c = await conn(tid);
  const r = await fetch(`https://graph.facebook.com/v21.0/${c.waba_id}/message_templates?limit=100`, {
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: "Bearer " + c.token },
  });
  return (await r.json()).data || [];
}
