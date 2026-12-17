import { one } from "../util.js";
import { decrypt } from "../crypto.js";

export async function igConn(tid) {
  const c = await one(
    "SELECT * FROM instagram_connections WHERE tenant_id=$1 AND status='connected' ORDER BY created_at DESC LIMIT 1",
    [tid]
  );
  if (!c) {
    throw Object.assign(
      new Error("Instagram DM is not connected (Settings → Integrations / Instagram DM)"),
      { status: 412 }
    );
  }
  return { ...c, token: decrypt(c.access_token_enc).token };
}

async function callInstagramApi(c, payload) {
  const endpointId = c.page_id || c.ig_account_id || "me";
  const url = `https://graph.facebook.com/v21.0/${endpointId}/messages`;
  const r = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: "Bearer " + c.token, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw Object.assign(new Error(j.error?.message || "Instagram Messaging API error"), {
      status: 502,
      code: j.error?.code,
    });
  }
  return j.message_id || j.id || null;
}

export async function sendIgText(tid, recipientId, text) {
  const c = await igConn(tid);
  return callInstagramApi(c, {
    recipient: { id: String(recipientId) },
    message: { text: String(text) },
  });
}

export async function sendIgMedia(tid, recipientId, { type = "image", url }) {
  const kind = ["image", "audio", "video"].includes(type) ? type : "image";
  const c = await igConn(tid);
  return callInstagramApi(c, {
    recipient: { id: String(recipientId) },
    message: {
      attachment: {
        type: kind,
        payload: { url },
      },
    },
  });
}
