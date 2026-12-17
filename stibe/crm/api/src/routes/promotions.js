import { Router } from "express"; import { q, one, rows, wrap, bad, audit, toCsv, normPhone } from "../util.js"; import { sendTemplate, sendText } from "../integrations/whatsapp.js"; import { enqueueJob } from "../redis.js";
const r = Router();
r.get("/stats", wrap(async (req, res) => res.json(await one(`SELECT (SELECT count(*)::int FROM whatsapp_campaigns WHERE tenant_id=$1) campaigns, count(*)::int messages, count(*) FILTER (WHERE status='read')::int read, count(*) FILTER (WHERE status='failed')::int failed, count(*) FILTER (WHERE status IN ('delivered','read'))::int delivered FROM whatsapp_campaign_recipients WHERE tenant_id=$1`, [req.user.tid]))));
r.get("/campaigns", wrap(async (req, res) => res.json(await rows(`SELECT c.*, u.full_name created_by_name, count(x.id)::int recipients, count(*) FILTER (WHERE x.status IN ('delivered','read'))::int delivered, count(*) FILTER (WHERE x.status='read')::int read, count(*) FILTER (WHERE x.status='failed')::int failed
  FROM whatsapp_campaigns c LEFT JOIN users u ON u.id=c.created_by LEFT JOIN whatsapp_campaign_recipients x ON x.campaign_id=c.id WHERE c.tenant_id=$1 AND ($2::text IS NULL OR c.name ILIKE $2 OR c.template_name ILIKE $2 OR c.body ILIKE $2) GROUP BY c.id,u.full_name ORDER BY c.created_at DESC`, [req.user.tid, req.query.q ? `%${req.query.q}%` : null]))));
r.get("/campaigns/:id", wrap(async (req, res) => res.json({ campaign: await one("SELECT * FROM whatsapp_campaigns WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]), recipients: await rows("SELECT x.*, c.full_name FROM whatsapp_campaign_recipients x LEFT JOIN contacts c ON c.id=x.contact_id WHERE x.campaign_id=$1", [req.params.id]) })));
r.post("/campaigns", wrap(async (req, res) => { const { name, template_name, body, contact_ids = [], language = "en", scheduled_at = null } = req.body; if (!template_name || !contact_ids.length) throw bad("template_name and contact_ids required");
  const isFuture = scheduled_at && new Date(scheduled_at).getTime() > Date.now() + 15_000;
  const c = await one("INSERT INTO whatsapp_campaigns(tenant_id,name,template_name,body,status,created_by,scheduled_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *", [req.user.tid, name || template_name, template_name, body, isFuture ? "scheduled" : "queued", req.user.uid, scheduled_at || null]);
  if (isFuture) {
    const ct = await rows("SELECT * FROM contacts WHERE tenant_id=$1 AND id=ANY($2::uuid[]) AND whatsapp IS NOT NULL", [req.user.tid, contact_ids]);
    for (const x of ct) {
      await q("INSERT INTO whatsapp_campaign_recipients(campaign_id,tenant_id,contact_id,wa_number,status) VALUES($1,$2,$3,$4,'queued')", [c.id, req.user.tid, x.id, x.whatsapp]);
    }
    await audit(req, "broadcast.schedule", "campaign", c.id, { scheduled_at, recipients: ct.length });
    return res.status(201).json({ ...c, scheduled: true, recipients: ct.length });
  }
  const queued = await enqueueJob("wa-broadcasts", "send-campaign", { campaignId: c.id, tenantId: req.user.tid, templateName: template_name, language, contactIds: contact_ids, userId: req.user.uid });
  if (queued) return res.status(202).json({ ...c, queued: true });
  await q("UPDATE whatsapp_campaigns SET status='sending' WHERE id=$1", [c.id]);
  const ct = await rows("SELECT * FROM contacts WHERE tenant_id=$1 AND id=ANY($2::uuid[]) AND whatsapp IS NOT NULL", [req.user.tid, contact_ids]); let sent = 0, failed = 0;
  for (const x of ct) { try { const id = await sendTemplate(req.user.tid, x.whatsapp, template_name, language); await q("INSERT INTO whatsapp_campaign_recipients(campaign_id,tenant_id,contact_id,wa_number,status,wa_message_id) VALUES($1,$2,$3,$4,'sent',$5)", [c.id, req.user.tid, x.id, x.whatsapp, id]); sent++; }
    catch (e) { await q("INSERT INTO whatsapp_campaign_recipients(campaign_id,tenant_id,contact_id,wa_number,status,error_code,error_text) VALUES($1,$2,$3,$4,'failed',$5,$6)", [c.id, req.user.tid, x.id, x.whatsapp, String(e.code || ""), e.message]); failed++; } }
  await q("UPDATE whatsapp_campaigns SET status='sent' WHERE id=$1", [c.id]); await audit(req, "broadcast.send", "campaign", c.id, { sent, failed }); res.status(201).json({ ...c, sent, failed }); }));
r.get("/audience", wrap(async (req, res) => res.json(await rows(`SELECT c.*, (SELECT count(*)::int FROM whatsapp_campaign_recipients x WHERE x.contact_id=c.id) sent FROM contacts c WHERE c.tenant_id=$1 AND ($2::text IS NULL OR c.full_name ILIKE $2 OR c.whatsapp ILIKE $2 OR c.email ILIKE $2) AND (NOT $3 OR c.whatsapp IS NOT NULL) ORDER BY c.created_at DESC`, [req.user.tid, req.query.q ? `%${req.query.q}%` : null, req.query.reachable === "true"]))));
r.post("/audience", wrap(async (req, res) => { const b = req.body; if (!b.full_name) throw bad("Full name required"); if (!b.whatsapp && !b.phone && !b.email) throw bad("At least one of WhatsApp, phone or email required");
  res.status(201).json(await one("INSERT INTO contacts(tenant_id,full_name,whatsapp,phone,email,company) VALUES($1,$2,$3,$4,$5,$6) RETURNING *", [req.user.tid, b.full_name, normPhone(b.whatsapp), normPhone(b.phone), b.email, b.company])); }));
r.post("/audience/import", wrap(async (req, res) => {
  const valid = [];
  for (const x of req.body.rows || []) {
    if (!x.full_name || !(x.whatsapp || x.phone || x.email)) continue;
    valid.push([x.full_name, normPhone(x.whatsapp) || null, normPhone(x.phone) || null, x.email || null]);
  }
  if (!valid.length) return res.json({ imported: 0 });
  for (let i = 0; i < valid.length; i += 250) {
    const chunk = valid.slice(i, i + 250);
    await q(
      `INSERT INTO contacts(tenant_id,full_name,whatsapp,phone,email)
       SELECT $1, fn, wa, ph, em FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS t(fn, wa, ph, em)`,
      [req.user.tid, chunk.map((r) => r[0]), chunk.map((r) => r[1]), chunk.map((r) => r[2]), chunk.map((r) => r[3])]
    );
  }
  res.json({ imported: valid.length });
}));
r.get("/audience/export", wrap(async (req, res) => res.type("text/csv").send(toCsv(["full_name", "whatsapp", "phone", "email"], await rows("SELECT full_name,whatsapp,phone,email FROM contacts WHERE tenant_id=$1", [req.user.tid])))));
r.delete("/audience/:id", wrap(async (req, res) => { await q("DELETE FROM contacts WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]); res.json({ ok: true }); }));
export default r;
