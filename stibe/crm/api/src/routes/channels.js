import express, { Router } from "express";
import { q, one, rows, wrap, bad, platform, logActivity, audit } from "../util.js";
import { sendMail } from "../integrations/mail.js";
import { ai } from "../integrations/ai.js";
import { isManager } from "../auth.js";
import { isR2Configured, uploadObjectBuffer } from "../storage.js";

const r = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_CHANNELS = new Set(["email", "sheets", "other"]);

function buildChannelFilter(ch, category) {
  if (ch === "email") {
    return " AND COALESCE(NULLIF(trim(l.email), ''), '') <> ''";
  }
  if (ch === "sheets") {
    return " AND LOWER(COALESCE(l.source, '')) IN ('google_sheets', 'csv', 'sheet', 'sheets')";
  }
  if (category && category !== "all") {
    return null; // handled via parameterized filter below
  }
  return " AND LOWER(COALESCE(l.source, '')) NOT IN ('whatsapp', 'instagram', 'google_sheets', 'csv', 'sheet', 'sheets')";
}

async function getAuthorizedLead(leadId, user) {
  if (!UUID_RE.test(String(leadId || ""))) throw bad("Invalid lead ID");
  const lead = await one(
    "SELECT id, tenant_id, name, phone, email, stage, source, campaign, assigned_to FROM leads WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL",
    [leadId, user.tid]
  );
  if (!lead) throw bad("Lead not found", 404);
  if (!isManager(user) && lead.assigned_to && lead.assigned_to !== user.uid) {
    throw bad("Forbidden", 403);
  }
  return lead;
}

r.get(
  "/:channel/conversations",
  wrap(async (req, res) => {
    const ch = String(req.params.channel || "").toLowerCase();
    if (!ALLOWED_CHANNELS.has(ch)) throw bad("Unsupported channel", 404);

    const cat = String(req.query.category || "all").toLowerCase();
    const p = [req.user.tid];
    let w = "";

    if (!isManager(req.user)) {
      p.push(req.user.uid);
      w += ` AND l.assigned_to=$${p.length}`;
    }

    const staticFilter = buildChannelFilter(ch, cat);
    if (staticFilter !== null) {
      w += staticFilter;
    } else if (ch === "other" && cat !== "all") {
      p.push(cat);
      w += ` AND LOWER(COALESCE(l.source, ''))=$${p.length}`;
    }

    if (req.query.q) {
      p.push(`%${String(req.query.q).trim()}%`);
      w += ` AND (COALESCE(l.name,'') ILIKE $${p.length} OR COALESCE(l.email,'') ILIKE $${p.length} OR COALESCE(l.phone,'') ILIKE $${p.length} OR COALESCE(l.source,'') ILIKE $${p.length} OR COALESCE(l.campaign,'') ILIKE $${p.length})`;
    }

    const activityTypeCond =
      ch === "email"
        ? "AND a.type IN ('email_sent', 'email_received', 'email', 'note')"
        : "";

    const list = await rows(
      `SELECT l.id AS lead_id,
              l.name AS lead_name,
              l.email,
              l.phone,
              l.stage,
              l.source,
              l.campaign,
              COALESCE(NULLIF(la.body, ''), NULLIF(la.title, ''), l.campaign, l.source, '') AS last_body,
              COALESCE(la.created_at, l.last_activity_at, l.created_at) AS last_at,
              la.type AS last_type
       FROM leads l
       LEFT JOIN LATERAL (
         SELECT a.title, a.body, a.type, a.created_at
         FROM activities a
         WHERE a.lead_id = l.id AND a.tenant_id = l.tenant_id ${activityTypeCond}
         ORDER BY a.created_at DESC
         LIMIT 1
       ) la ON true
       WHERE l.tenant_id=$1 AND l.deleted_at IS NULL${w}
       ORDER BY COALESCE(la.created_at, l.last_activity_at, l.created_at) DESC
       LIMIT 80`,
      p
    );

    res.json(list);
  })
);

r.get(
  "/:channel/messages/:leadId",
  wrap(async (req, res) => {
    const ch = String(req.params.channel || "").toLowerCase();
    if (!ALLOWED_CHANNELS.has(ch)) throw bad("Unsupported channel", 404);

    const lead = await getAuthorizedLead(req.params.leadId, req.user);
    const typeFilter =
      ch === "email"
        ? " AND type IN ('email_sent', 'email_received', 'email', 'note')"
        : "";

    const items = await rows(
      `SELECT id, type, title, body, meta, created_at
       FROM activities
       WHERE tenant_id=$1 AND lead_id=$2${typeFilter}
       ORDER BY created_at ASC
       LIMIT 200`,
      [req.user.tid, lead.id]
    );

    let smtpConfigured = true;
    if (ch === "email") {
      const s = await platform("smtp").catch(() => ({}));
      smtpConfigured = Boolean(s?.enabled && (s.host || s.resend_api_key));
    }

    const messages = items.map((m) => ({
      id: m.id,
      type: m.type,
      title: m.title,
      direction: m.type === "email_received" ? "inbound" : "outbound",
      body: m.title && m.body && m.title !== m.body ? `${m.title}\n${m.body}` : m.body || m.title || "",
      meta: m.meta || null,
      attachments: Array.isArray(m.meta?.attachments) ? m.meta.attachments : [],
      media_url: Array.isArray(m.meta?.attachments) && m.meta.attachments[0]?.url ? m.meta.attachments[0].url : null,
      media_type: Array.isArray(m.meta?.attachments) && m.meta.attachments[0]?.type ? m.meta.attachments[0].type : null,
      created_at: m.created_at,
    }));

    res.json({ lead, smtp_configured: smtpConfigured, messages });
  })
);

r.post(
  "/:channel/upload-file",
  express.raw({ type: "*/*", limit: "20mb" }),
  wrap(async (req, res) => {
    const ch = String(req.params.channel || "").toLowerCase();
    if (!ALLOWED_CHANNELS.has(ch)) throw bad("Unsupported channel", 404);
    const filename = String(req.query.filename || req.headers["x-file-name"] || "attachment.bin").slice(0, 120);
    const mime = String(req.query.content_type || req.headers["content-type"] || "application/octet-stream").split(";")[0].trim().toLowerCase();
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) throw bad("Empty file upload", 400);
    const type = mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : mime.startsWith("video/") ? "video" : "document";
    if (isR2Configured()) {
      const stored = await uploadObjectBuffer({ tenantId: req.user.tid, folder: ch, filename, contentType: mime, buffer: buf });
      return res.status(201).json({
        ok: true,
        storage: "s3",
        type,
        mime,
        filename,
        ...(ch === "email" && buf.length <= 10 * 1024 * 1024 ? { contentBase64: buf.toString("base64") } : {}),
        ...stored,
      });
    }
    if (buf.length > 10 * 1024 * 1024) throw bad("Attachment exceeds 10 MB direct limit without object storage", 413);
    res.status(201).json({
      ok: true,
      storage: "inline",
      type,
      mime,
      filename,
      size: buf.length,
      url: null,
      contentBase64: buf.toString("base64"),
    });
  })
);

r.post(
  "/:channel/send",
  wrap(async (req, res) => {
    const ch = String(req.params.channel || "").toLowerCase();
    if (!ALLOWED_CHANNELS.has(ch)) throw bad("Unsupported channel", 404);

    const leadId = req.body?.lead_id || req.body?.to;
    const rawAttachments = Array.isArray(req.body?.attachments) ? req.body.attachments.slice(0, 5) : [];
    const attachmentsMeta = rawAttachments.map((a) => ({
      filename: String(a.filename || "attachment").slice(0, 120),
      contentType: String(a.contentType || a.mime || "application/octet-stream"),
      type: String(a.type || "document"),
      size: Number(a.size || 0),
      url: a.url || null,
    }));
    const body = String(req.body?.body || "").trim() || (attachmentsMeta.length ? `[Attachment: ${attachmentsMeta.map((a) => a.filename).join(", ")}]` : "");
    const subject = String(req.body?.subject || "").trim() || "Follow-up from Naume CRM";
    if (!leadId || !body) throw bad("Lead ID and message body are required");

    const lead = await getAuthorizedLead(leadId, req.user);

    if (ch === "email") {
      if (!lead.email) throw bad("This lead does not have an email address");
      const s = await platform("smtp").catch(() => ({}));
      if (!s?.enabled || (!s.host && !s.resend_api_key)) {
        throw bad("Email / SMTP / Resend is not configured yet. Configure it in Admin Settings → Email / SMTP.", 412);
      }
      await sendMail(lead.email, subject, body, { attachments: rawAttachments });
      await logActivity(req.user.tid, lead.id, req.user.uid, "email_sent", subject, body, {
        to: lead.email,
        subject,
        attachments: attachmentsMeta,
      });
      await audit(req, "channel.email.send", "lead", lead.id, ["email_sent"]);
      return res.status(201).json({ ok: true, to: lead.email, subject, attachments: attachmentsMeta });
    }

    const title = ch === "sheets" ? "Google Sheet Lead Note" : "Channel Follow-up Note";
    await logActivity(req.user.tid, lead.id, req.user.uid, "note", title, body, { channel: ch, attachments: attachmentsMeta });
    await audit(req, `channel.${ch}.note`, "lead", lead.id, ["note"]);
    res.status(201).json({ ok: true, lead_id: lead.id, attachments: attachmentsMeta });
  })
);

r.post(
  "/:channel/polish",
  wrap(async (req, res) => {
    const ch = String(req.params.channel || "").toLowerCase();
    if (!ALLOWED_CHANNELS.has(ch)) throw bad("Unsupported channel", 404);
    const label = ch === "email" ? "professional email reply" : "clear, concise CRM follow-up note";
    const text = await ai(
      req.user.tid,
      [
        { role: "system", content: `Rewrite this ${label} so it is warm, clear, and polite. Preserve the language.` },
        { role: "user", content: req.body?.text || "" },
      ],
      { max: 220, tier: "fast" }
    );
    res.json({ text });
  })
);

export default r;
