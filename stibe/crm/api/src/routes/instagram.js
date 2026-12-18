import express, { Router } from "express";
import { q, one, rows, wrap, bad, logActivity } from "../util.js";
import { sendIgText, sendIgMedia } from "../integrations/instagram.js";
import { ai } from "../integrations/ai.js";
import { isR2Configured, createUploadPresignedUrl, uploadObjectBuffer } from "../storage.js";
import { recomputeLeadScore } from "../scoring.js";
import { need } from "../auth.js";

const r = Router();

const ALLOWED_IG_MEDIA_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/aac",
  "video/mp4",
]);

r.get(
  "/conversations",
  wrap(async (req, res) => {
    const cat = req.query.category;
    const p = [req.user.tid];
    let w = "";
    if (cat && cat !== "all") {
      p.push(cat);
      w += ` AND m.category=$${p.length}`;
    }
    if (req.query.q) {
      p.push(`%${req.query.q}%`);
      w += ` AND (m.ig_user_id ILIKE $${p.length} OR COALESCE(m.ig_username,'') ILIKE $${p.length} OR COALESCE(l.name,'') ILIKE $${p.length})`;
    }
    const list = await rows(
      `SELECT DISTINCT ON (m.ig_user_id)
              m.ig_user_id,
              COALESCE(NULLIF(m.ig_username,''), '@' || m.ig_user_id) AS ig_username,
              m.body AS last_body,
              m.created_at AS last_at,
              m.direction,
              m.category,
              l.id AS lead_id,
              l.name AS lead_name,
              l.stage AS lead_stage,
              (SELECT count(*)::int FROM instagram_messages x
               WHERE x.tenant_id=m.tenant_id AND x.ig_user_id=m.ig_user_id AND x.direction='inbound' AND NOT x.is_read) AS unread
       FROM instagram_messages m
       LEFT JOIN leads l ON l.id=m.lead_id
       WHERE m.tenant_id=$1${w}
       ORDER BY m.ig_user_id, m.created_at DESC`,
      p
    );
    list.sort((a, b) => new Date(b.last_at) - new Date(a.last_at));
    res.json(list);
  })
);

r.get(
  "/unread",
  wrap(async (req, res) => {
    const counts = await one(
      "SELECT count(*)::int messages, count(DISTINCT ig_user_id)::int chats FROM instagram_messages WHERE tenant_id=$1 AND direction='inbound' AND NOT is_read",
      [req.user.tid]
    );
    res.json(counts || { messages: 0, chats: 0 });
  })
);

r.get(
  "/messages/:igUserId",
  wrap(async (req, res) => {
    const igUserId = req.params.igUserId;
    await q(
      "UPDATE instagram_messages SET is_read=true WHERE tenant_id=$1 AND ig_user_id=$2 AND direction='inbound'",
      [req.user.tid, igUserId]
    );
    const lead = await one(
      "SELECT id, name, phone, email, source, stage, category, sub_category FROM leads WHERE tenant_id=$1 AND external_id=$2 AND deleted_at IS NULL LIMIT 1",
      [req.user.tid, "ig:" + igUserId]
    );
    const messages = await rows(
      "SELECT * FROM instagram_messages WHERE tenant_id=$1 AND ig_user_id=$2 ORDER BY created_at ASC LIMIT 500",
      [req.user.tid, igUserId]
    );
    const linkedLead =
      lead ||
      (messages.find((m) => m.lead_id)?.lead_id
        ? await one("SELECT id, name, phone, email, source, stage, category, sub_category FROM leads WHERE id=$1 AND tenant_id=$2", [
            messages.find((m) => m.lead_id).lead_id,
            req.user.tid,
          ])
        : null);
    res.json({ lead: linkedLead, messages });
  })
);

r.post(
  "/send",
  wrap(async (req, res) => {
    const { to, body, ig_username = null } = req.body || {};
    if (!to || !body) throw bad("to and body required");
    const msgId = await sendIgText(req.user.tid, to, body).catch(async (e) => {
      await q(
        "INSERT INTO instagram_messages(tenant_id,ig_user_id,ig_username,direction,body,status,error,sent_by,is_read) VALUES($1,$2,$3,'outbound',$4,'failed',$5,$6,true)",
        [req.user.tid, to, ig_username, body, e.message, req.user.uid]
      );
      throw e;
    });
    const lead = await one(
      "SELECT id FROM leads WHERE tenant_id=$1 AND external_id=$2 AND deleted_at IS NULL LIMIT 1",
      [req.user.tid, "ig:" + to]
    );
    const m = await one(
      "INSERT INTO instagram_messages(tenant_id,lead_id,ig_user_id,ig_username,direction,body,ig_message_id,sent_by,is_read) VALUES($1,$2,$3,$4,'outbound',$5,$6,$7,true) RETURNING *",
      [req.user.tid, lead?.id || null, to, ig_username, body, msgId, req.user.uid]
    );
    if (lead) {
      await logActivity(req.user.tid, lead.id, req.user.uid, "instagram", "Instagram DM sent", body);
      await recomputeLeadScore(req.user.tid, lead.id).catch(() => {});
    }
    res.json(m);
  })
);

r.post(
  "/upload-media",
  wrap(async (req, res) => {
    const { filename = "attachment.jpg", content_type = "image/jpeg" } = req.body || {};
    const mime = String(content_type).split(";")[0].trim().toLowerCase();
    if (!ALLOWED_IG_MEDIA_MIME.has(mime)) {
      throw bad("Unsupported media content_type (allowed: JPG/PNG/WebP, MP3/M4A/OGG/AAC, MP4)", 400);
    }
    if (!isR2Configured()) throw bad("Object storage is not configured (set AWS_* or R2_* env vars)", 412);
    res.status(201).json(await createUploadPresignedUrl({ tenantId: req.user.tid, filename, contentType: mime }));
  })
);

r.post(
  "/upload-file",
  express.raw({ type: "*/*", limit: "20mb" }),
  wrap(async (req, res) => {
    const filename = String(req.query.filename || req.headers["x-file-name"] || "attachment.jpg").slice(0, 120);
    const mime = String(req.query.content_type || req.headers["content-type"] || "image/jpeg").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_IG_MEDIA_MIME.has(mime)) {
      throw bad("Unsupported file type (allowed: JPG/PNG/WebP, MP3/M4A/OGG/AAC, MP4)", 400);
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) throw bad("Empty file upload", 400);
    if (!isR2Configured()) throw bad("Object storage is not configured (set AWS_* or R2_* env vars)", 412);
    const type = mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : "video";
    const stored = await uploadObjectBuffer({ tenantId: req.user.tid, folder: "instagram", filename, contentType: mime, buffer: buf });
    res.status(201).json({ ok: true, storage: "s3", type, mime, filename, ...stored });
  })
);

r.post(
  "/send-media",
  wrap(async (req, res) => {
    const { to, type = "image", url, caption = "", ig_username = null } = req.body || {};
    if (!to || !url) throw bad("to and url are required");
    const msgId = await sendIgMedia(req.user.tid, to, { type, url }).catch(async (e) => {
      await q(
        "INSERT INTO instagram_messages(tenant_id,ig_user_id,ig_username,direction,body,media_url,media_type,status,error,sent_by,is_read) VALUES($1,$2,$3,'outbound',$4,$5,$6,'failed',$7,$8,true)",
        [req.user.tid, to, ig_username, caption || `[${type}]`, url, type, e.message, req.user.uid]
      );
      throw e;
    });
    const lead = await one(
      "SELECT id FROM leads WHERE tenant_id=$1 AND external_id=$2 AND deleted_at IS NULL LIMIT 1",
      [req.user.tid, "ig:" + to]
    );
    const m = await one(
      "INSERT INTO instagram_messages(tenant_id,lead_id,ig_user_id,ig_username,direction,body,media_url,media_type,ig_message_id,sent_by,is_read) VALUES($1,$2,$3,$4,'outbound',$5,$6,$7,$8,$9,true) RETURNING *",
      [req.user.tid, lead?.id || null, to, ig_username, caption || `[${type}]`, url, type, msgId, req.user.uid]
    );
    if (lead) {
      await logActivity(req.user.tid, lead.id, req.user.uid, "instagram", `Instagram ${type} sent`, caption || url);
      await recomputeLeadScore(req.user.tid, lead.id).catch(() => {});
    }
    res.json(m);
  })
);

r.post(
  "/polish",
  wrap(async (req, res) => {
    const text = await ai(
      req.user.tid,
      [
        { role: "system", content: "Rewrite this Instagram DM reply so it is clear, warm, and natural. Keep the same language." },
        { role: "user", content: req.body.text || "" },
      ],
      { max: 200, tier: "fast" }
    );
    res.json({ text });
  })
);

r.post(
  "/classify-all",
  need("admin", "sub_admin", "manager"),
  wrap(async (req, res) => {
    const convs = await rows(
      "SELECT DISTINCT ig_user_id, (SELECT body FROM instagram_messages x WHERE x.tenant_id=$1 AND x.ig_user_id=m.ig_user_id ORDER BY created_at DESC LIMIT 1) body FROM instagram_messages m WHERE tenant_id=$1 LIMIT 30",
      [req.user.tid]
    );
    if (!convs.length) return res.json({ classified: 0 });
    const cats = new Set(["sales", "support", "followup"]);
    for (let i = 0; i < convs.length; i += 15) {
      const batch = convs.slice(i, i + 15);
      const list = batch.map((c, idx) => `${idx + 1}. "${String(c.body || "").slice(0, 140).replace(/"/g, "'")}"`).join("\n");
      const raw = await ai(
        req.user.tid,
        [{ role: "user", content: `Classify each Instagram DM thread as one word: sales, support, or followup.\nReturn JSON array of ${batch.length} labels in order.\n${list}` }],
        { max: 160, tier: "fast" }
      ).catch(() => "");
      const m = String(raw || "").match(/\[[\s\S]*\]/);
      let arr = [];
      if (m) try { arr = JSON.parse(m[0]); } catch {}
      for (let j = 0; j < batch.length; j++) {
        const rawLbl = String(arr[j] || "").toLowerCase().trim();
        const cat = cats.has(rawLbl) ? rawLbl : "sales";
        await q("UPDATE instagram_messages SET category=$1 WHERE tenant_id=$2 AND ig_user_id=$3", [cat, req.user.tid, batch[j].ig_user_id]);
      }
    }
    res.json({ classified: convs.length });
  })
);

export default r;
