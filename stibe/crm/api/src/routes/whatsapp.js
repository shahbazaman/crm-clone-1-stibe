import express, { Router } from "express"; import { q, one, rows, wrap, bad, logActivity, normPhone } from "../util.js"; import { sendText, sendMedia, uploadMediaBuffer, listTemplates } from "../integrations/whatsapp.js"; import { ai } from "../integrations/ai.js"; import { isR2Configured, createUploadPresignedUrl, uploadObjectBuffer } from "../storage.js"; import { recomputeLeadScore } from "../scoring.js"; import { need } from "../auth.js"; import { invalidateTenantCache } from "../redis.js";
const r = Router();
r.get("/conversations", wrap(async (req, res) => { const cat = req.query.category; const p = [req.user.tid]; let w = ""; if (cat && cat !== "all") { p.push(cat); w = " AND category=$2"; } if (req.query.q) { p.push(`%${req.query.q}%`); w += ` AND (m.wa_number ILIKE $${p.length} OR l.name ILIKE $${p.length})`; }
  res.json(await rows(`SELECT DISTINCT ON (m.wa_number) m.wa_number, m.body last_body, m.created_at last_at, m.direction, m.category, l.id lead_id, l.name lead_name,
    (SELECT count(*)::int FROM whatsapp_messages x WHERE x.tenant_id=m.tenant_id AND x.wa_number=m.wa_number AND x.direction='in' AND NOT x.is_read) unread
    FROM whatsapp_messages m LEFT JOIN leads l ON l.id=m.lead_id WHERE m.tenant_id=$1${w} ORDER BY m.wa_number, m.created_at DESC`, p).then((d) => d.sort((a, b) => new Date(b.last_at) - new Date(a.last_at)))); }));
r.get("/unread", wrap(async (req, res) => res.json(await one("SELECT count(*)::int messages, count(DISTINCT wa_number)::int chats FROM whatsapp_messages WHERE tenant_id=$1 AND direction='in' AND NOT is_read", [req.user.tid]))));
r.get("/messages/:number", wrap(async (req, res) => { const n = req.params.number; await q("UPDATE whatsapp_messages SET is_read=true WHERE tenant_id=$1 AND wa_number=$2 AND direction='in'", [req.user.tid, n]);
  res.json({ lead: await one("SELECT id,name,phone,stage FROM leads WHERE tenant_id=$1 AND regexp_replace(phone,'\\D','','g')=regexp_replace($2,'\\D','','g') AND deleted_at IS NULL LIMIT 1", [req.user.tid, n]), messages: await rows("SELECT * FROM whatsapp_messages WHERE tenant_id=$1 AND wa_number=$2 ORDER BY created_at ASC LIMIT 500", [req.user.tid, n]) }); }));
r.post("/send", wrap(async (req, res) => { const { to, body } = req.body; if (!to || !body) throw bad("to and body required"); const id = await sendText(req.user.tid, to, body).catch(async (e) => { await q("INSERT INTO whatsapp_messages(tenant_id,wa_number,direction,body,status,error,sent_by,is_read) VALUES($1,$2,'out',$3,'failed',$4,$5,true)", [req.user.tid, to, body, e.message, req.user.uid]); throw e; });
  const lead = await one("SELECT id FROM leads WHERE tenant_id=$1 AND regexp_replace(phone,'\\D','','g')=regexp_replace($2,'\\D','','g') AND deleted_at IS NULL LIMIT 1", [req.user.tid, to]);
  const m = await one("INSERT INTO whatsapp_messages(tenant_id,lead_id,wa_number,direction,body,wa_message_id,sent_by,is_read) VALUES($1,$2,$3,'out',$4,$5,$6,true) RETURNING *", [req.user.tid, lead?.id, to, body, id, req.user.uid]); if (lead) { await logActivity(req.user.tid, lead.id, req.user.uid, "whatsapp", "WhatsApp sent", body); await recomputeLeadScore(req.user.tid, lead.id); } else { await invalidateTenantCache(req.user.tid); } res.json(m); }));
const ALLOWED_WA_MEDIA_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/aac",
  "audio/wav",
  "video/mp4",
]);
const mediaKindFromMime = (m) => (m.startsWith("image/") ? "image" : m.startsWith("audio/") ? "audio" : m.startsWith("video/") ? "video" : "document");
r.post("/upload-media", wrap(async (req, res) => {
  const { filename = "brochure.pdf", content_type = "application/pdf" } = req.body || {};
  const mime = String(content_type).split(";")[0].trim().toLowerCase();
  if (!ALLOWED_WA_MEDIA_MIME.has(mime)) throw bad("Unsupported media content_type (allowed: PDF/DOC/TXT, JPG/PNG/WebP, MP3/M4A/OGG/AAC/WAV, MP4)", 400);
  if (!isR2Configured()) throw bad("Object storage is not configured (set AWS_* or R2_* env vars)", 412);
  res.status(201).json(await createUploadPresignedUrl({ tenantId: req.user.tid, filename, contentType: mime }));
}));
r.post(
  "/upload-file",
  express.raw({ type: "*/*", limit: "25mb" }),
  wrap(async (req, res) => {
    const filename = String(req.query.filename || req.headers["x-file-name"] || "attachment.pdf").slice(0, 120);
    const mime = String(req.query.content_type || req.headers["content-type"] || "application/octet-stream").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_WA_MEDIA_MIME.has(mime)) {
      throw bad("Unsupported file type (allowed: PDF/DOC/TXT, JPG/PNG/WebP, MP3/M4A/OGG/AAC/WAV, MP4)", 400);
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) throw bad("Empty file upload", 400);
    const kind = mediaKindFromMime(mime);
    if (isR2Configured()) {
      const stored = await uploadObjectBuffer({ tenantId: req.user.tid, folder: "whatsapp", filename, contentType: mime, buffer: buf });
      return res.status(201).json({ ok: true, storage: "s3", type: kind, mime, filename, ...stored });
    }
    const media_id = await uploadMediaBuffer(req.user.tid, { buffer: buf, filename, contentType: mime });
    res.status(201).json({ ok: true, storage: "whatsapp", type: kind, mime, filename, media_id, url: null, size: buf.length });
  })
);
r.post("/send-media", wrap(async (req, res) => {
  const { to, type = "document", url, media_id, caption = "", filename = "" } = req.body || {};
  if (!to || (!url && !media_id)) throw bad("to and url (or media_id) are required");
  const mediaRef = url || `wa-media:${media_id}`;
  const id = await sendMedia(req.user.tid, to, { type, url, media_id, caption, filename }).catch(async (e) => {
    await q("INSERT INTO whatsapp_messages(tenant_id,wa_number,direction,body,media_url,media_type,status,error,sent_by,is_read) VALUES($1,$2,'out',$3,$4,$5,'failed',$6,$7,true)", [req.user.tid, to, caption || filename || `[${type}]`, mediaRef, type, e.message, req.user.uid]);
    throw e;
  });
  const lead = await one("SELECT id FROM leads WHERE tenant_id=$1 AND regexp_replace(phone,'\\D','','g')=regexp_replace($2,'\\D','','g') AND deleted_at IS NULL LIMIT 1", [req.user.tid, to]);
  const m = await one(
    "INSERT INTO whatsapp_messages(tenant_id,lead_id,wa_number,direction,body,media_url,media_type,wa_message_id,sent_by,is_read) VALUES($1,$2,$3,'out',$4,$5,$6,$7,$8,true) RETURNING *",
    [req.user.tid, lead?.id, to, caption || filename || `[${type}]`, mediaRef, type, id, req.user.uid]
  );
  if (lead) {
    await logActivity(req.user.tid, lead.id, req.user.uid, "whatsapp", `WhatsApp ${type} sent`, caption || filename || mediaRef);
    await recomputeLeadScore(req.user.tid, lead.id);
  } else {
    await invalidateTenantCache(req.user.tid);
  }
  res.json(m);
}));
r.get("/flows", wrap(async (req, res) => {
  const flows = await rows("SELECT * FROM whatsapp_flows WHERE tenant_id=$1 ORDER BY created_at DESC", [req.user.tid]);
  const steps = flows.length ? await rows("SELECT * FROM whatsapp_flow_steps WHERE flow_id=ANY($1::uuid[]) ORDER BY position ASC", [flows.map((f) => f.id)]) : [];
  res.json(flows.map((f) => ({ ...f, steps: steps.filter((s) => s.flow_id === f.id) })));
}));
r.post("/flows", need("admin", "sub_admin", "manager"), wrap(async (req, res) => {
  const { name, trigger = "", description = "", active = true, steps = [] } = req.body || {};
  if (!name?.trim()) throw bad("Flow name is required");
  const flow = await one("INSERT INTO whatsapp_flows(tenant_id, name, trigger, description, active) VALUES($1,$2,$3,$4,$5) RETURNING *", [req.user.tid, name.trim(), trigger.trim(), description, !!active]);
  const savedSteps = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (!st?.prompt?.trim()) continue;
    savedSteps.push(await one("INSERT INTO whatsapp_flow_steps(flow_id, position, prompt, field_key, step_type, media_url, options) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING *", [flow.id, i, st.prompt.trim(), st.field_key || `step_${i + 1}`, st.step_type || "question", st.media_url || null, JSON.stringify(st.options || [])]));
  }
  res.status(201).json({ ...flow, steps: savedSteps });
}));
r.patch("/flows/:id", need("admin", "sub_admin", "manager"), wrap(async (req, res) => {
  const f = await one("SELECT * FROM whatsapp_flows WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]);
  if (!f) throw bad("Flow not found", 404);
  const upd = await one("UPDATE whatsapp_flows SET active=COALESCE($1,active), name=COALESCE($2,name), trigger=COALESCE($3,trigger) WHERE id=$4 RETURNING *", [typeof req.body.active === "boolean" ? req.body.active : null, req.body.name || null, req.body.trigger ?? null, f.id]);
  res.json(upd);
}));
r.delete("/flows/:id", need("admin", "sub_admin", "manager"), wrap(async (req, res) => {
  await q("DELETE FROM whatsapp_flows WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]);
  res.json({ ok: true });
}));
r.post("/route", wrap(async (req, res) => { await q("UPDATE whatsapp_messages SET category=$3 WHERE tenant_id=$1 AND wa_number=$2", [req.user.tid, req.body.number, req.body.category || "hiring"]); res.json({ ok: true }); }));
r.post("/polish", wrap(async (req, res) => res.json({ text: await ai(req.user.tid, [{ role: "system", content: "Rewrite the user's rough note as a polite, clear WhatsApp message for a customer. Fix grammar. Return only the message." }, { role: "user", content: req.body.text }], { max: 400, tier: "fast" }) })));
r.post("/classify-all", wrap(async (req, res) => {
  const c = await rows(
    "SELECT DISTINCT ON (wa_number) wa_number, body FROM whatsapp_messages WHERE tenant_id=$1 AND direction='in' ORDER BY wa_number, created_at DESC LIMIT 100",
    [req.user.tid]
  );
  let n = 0;
  for (let i = 0; i < c.length; i += 25) {
    const chunk = c.slice(i, i + 25);
    const payload = chunk.map((m, idx) => ({ idx, text: String(m.body || "").slice(0, 300) }));
    let map = new Map();
    try {
      const raw = await ai(
        req.user.tid,
        [
          {
            role: "system",
            content:
              'Classify each WhatsApp message item as "sales" or "hiring". Return strict JSON only: {"items":[{"idx":0,"category":"sales"}]}',
          },
          { role: "user", content: JSON.stringify(payload) },
        ],
        { json: true, max: 350, tier: "fast" }
      );
      const parsed = JSON.parse(raw);
      for (const item of parsed?.items || []) {
        const cat = String(item?.category || "").toLowerCase().includes("hiring") ? "hiring" : "sales";
        map.set(Number(item?.idx), cat);
      }
    } catch {
      // Fallback to sales if batch JSON fails
    }
    const numbers = chunk.map((m) => m.wa_number);
    const cats = chunk.map((_, idx) => map.get(idx) || "sales");
    await q(
      "UPDATE whatsapp_messages m SET category = v.cat FROM (SELECT unnest($2::text[]) AS wa, unnest($3::text[]) AS cat) v WHERE m.tenant_id=$1 AND m.wa_number=v.wa",
      [req.user.tid, numbers, cats]
    );
    n += chunk.length;
  }
  res.json({ classified: n });
}));
r.get("/templates", wrap(async (req, res) => res.json(await listTemplates(req.user.tid))));
r.get("/quick-replies", wrap(async (req, res) => res.json(await rows("SELECT * FROM whatsapp_quick_replies WHERE tenant_id=$1 ORDER BY title", [req.user.tid]))));
r.post("/quick-replies", wrap(async (req, res) => res.status(201).json(await one("INSERT INTO whatsapp_quick_replies(tenant_id,title,body) VALUES($1,$2,$3) RETURNING *", [req.user.tid, req.body.title, req.body.body]))));
r.delete("/quick-replies/:id", wrap(async (req, res) => { await q("DELETE FROM whatsapp_quick_replies WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]); res.json({ ok: true }); }));
export default r;
