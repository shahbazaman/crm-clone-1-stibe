import { Router } from "express"; import crypto from "crypto"; import { q, one, rows, wrap, normPhone, logActivity, getSetting, getIntegration } from "../util.js"; import { decrypt } from "../crypto.js"; import { mapOutcome, countryGroup } from "../integrations/exotel.js"; import { sendText, sendMedia } from "../integrations/whatsapp.js"; import { ai } from "../integrations/ai.js"; import { retrieveKnowledgeBase } from "../rag.js"; import { routeLeadToCounselor } from "../routing.js"; import { recomputeLeadScore } from "../scoring.js"; import { invalidateTenantCache } from "../redis.js";
const r = Router();

function verifyMetaSignature(req) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return true;
  const sig = String(req.headers["x-hub-signature-256"] || "").replace("sha256=", "");
  const exp = crypto.createHmac("sha256", secret).update(req.rawBody || "").digest("hex");
  return sig.length === exp.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp));
}
async function upsertLead(tid, { name, phone, email, source, extra = {} }) {
  phone = normPhone(phone);
  let l = phone ? await one("SELECT * FROM leads WHERE tenant_id=$1 AND phone=$2 AND deleted_at IS NULL ORDER BY created_at LIMIT 1", [tid, phone]) : null;
  if (!l && extra.external_id) {
    l = await one("SELECT * FROM leads WHERE tenant_id=$1 AND external_id=$2 AND deleted_at IS NULL LIMIT 1", [tid, extra.external_id]);
  }
  if (l) {
    if (extra.campaign && !l.campaign) {
      await q("UPDATE leads SET campaign=COALESCE(campaign,$1), ad_set=COALESCE(ad_set,$2), ad_name=COALESCE(ad_name,$3), updated_at=now() WHERE id=$4", [extra.campaign, extra.ad_set || null, extra.ad_name || null, l.id]);
      l = { ...l, campaign: l.campaign || extra.campaign, ad_set: l.ad_set || extra.ad_set, ad_name: l.ad_name || extra.ad_name };
    }
    return { lead: l, created: false };
  }
  l = await one(
    "INSERT INTO leads(tenant_id,name,phone,email,source,campaign,ad_set,ad_name,form_name,category,sub_category,custom_fields,external_id,last_activity_at,stage) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now(),COALESCE((SELECT slug FROM pipeline_stages WHERE tenant_id=$1 AND is_default LIMIT 1),'new_inquiry')) ON CONFLICT DO NOTHING RETURNING *",
    [tid, name || phone || extra.external_id || "Lead", phone, email, source, extra.campaign || null, extra.ad_set || null, extra.ad_name || null, extra.form_name || null, extra.category || null, extra.sub_category || null, extra.custom_fields || {}, extra.external_id || null]
  );
  if (l) {
    await logActivity(tid, l.id, null, "lead_created", "Lead created via " + source);
    await routeLeadToCounselor(tid, l).catch(() => {});
    await recomputeLeadScore(tid, l.id).catch(() => {});
  }
  return { lead: l, created: true };
}

async function resolveMetaCampaignInfo({ tid, pageToken, leadJson, payloadVal }) {
  let campaign = leadJson?.campaign_name || payloadVal?.campaign_name || null;
  let adSet = leadJson?.adset_name || payloadVal?.adset_name || null;
  let adName = leadJson?.ad_name || payloadVal?.ad_name || null;
  const adId = leadJson?.ad_id || payloadVal?.ad_id || null;
  if ((!campaign || !adSet) && adId) {
    const mc = await one("SELECT token_enc FROM meta_connections WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 1", [tid]);
    const userTok = mc ? decrypt(mc.token_enc).token : null;
    for (const tok of [pageToken, userTok].filter(Boolean)) {
      try {
        const ar = await fetch(`https://graph.facebook.com/v21.0/${adId}?fields=name,adset{name},campaign{name}&access_token=${tok}`, { signal: AbortSignal.timeout(8000) });
        const aj = await ar.json().catch(() => ({}));
        if (!aj.error) {
          campaign = campaign || aj.campaign?.name || null;
          adSet = adSet || aj.adset?.name || null;
          adName = adName || aj.name || null;
          if (campaign) break;
        }
      } catch {}
    }
  }
  return { campaign, ad_set: adSet, ad_name: adName };
}

async function handleInstagramEntries(entries = []) {
  for (const e of entries) {
    const recipientCandidates = new Set();
    if (e.id) recipientCandidates.add(String(e.id));
    for (const ev of e.messaging || []) {
      if (ev.message?.is_echo) continue;
      const senderId = ev.sender?.id ? String(ev.sender.id) : null;
      const recipientId = ev.recipient?.id ? String(ev.recipient.id) : (e.id ? String(e.id) : null);
      if (!senderId || !recipientId) continue;
      const conn = await one("SELECT tenant_id, ig_account_id, access_token_enc FROM instagram_connections WHERE ig_account_id=$1 OR page_id=$1 ORDER BY created_at DESC LIMIT 1", [recipientId]);
      if (!conn) continue;
      let igUsername = ev.sender?.username || null;
      if (!igUsername && conn.access_token_enc) {
        try {
          const tok = decrypt(conn.access_token_enc).token;
          const pr = await fetch(`https://graph.facebook.com/v21.0/${senderId}?fields=name,username&access_token=${tok}`, { signal: AbortSignal.timeout(5000) });
          const pj = await pr.json().catch(() => ({}));
          if (!pj.error) igUsername = pj.username || pj.name || null;
        } catch {}
      }
      const msgText = ev.message?.text || (ev.message?.attachments?.[0] ? `[${ev.message.attachments[0].type || "media"}]` : "[message]");
      const mediaUrl = ev.message?.attachments?.[0]?.payload?.url || null;
      const mediaType = ev.message?.attachments?.[0]?.type || null;
      const { lead } = await upsertLead(conn.tenant_id, {
        name: igUsername ? (igUsername.startsWith("@") ? igUsername : `@${igUsername}`) : `Instagram ${senderId.slice(-6)}`,
        source: "instagram",
        extra: { external_id: "ig:" + senderId, custom_fields: { ig_user_id: senderId, ig_username: igUsername || "" } },
      });
      await q(
        "INSERT INTO instagram_messages(tenant_id,lead_id,ig_user_id,ig_username,direction,body,media_url,media_type,ig_message_id) VALUES($1,$2,$3,$4,'inbound',$5,$6,$7,$8)",
        [conn.tenant_id, lead?.id || null, senderId, igUsername, msgText, mediaUrl, mediaType, ev.message?.mid || null]
      );
      if (lead) {
        await logActivity(conn.tenant_id, lead.id, null, "instagram", "Instagram DM received", msgText);
        await recomputeLeadScore(conn.tenant_id, lead.id).catch(() => {});
      }
    }
    for (const c of e.changes || []) {
      if (c.field !== "messages") continue;
      const v = c.value || {};
      const senderId = v.sender?.id ? String(v.sender.id) : null;
      const recipientId = v.recipient?.id ? String(v.recipient.id) : (e.id ? String(e.id) : null);
      if (!senderId || !recipientId || v.message?.is_echo) continue;
      const conn = await one("SELECT tenant_id FROM instagram_connections WHERE ig_account_id=$1 OR page_id=$1 ORDER BY created_at DESC LIMIT 1", [recipientId]);
      if (!conn) continue;
      const igUsername = v.sender?.username || null;
      const msgText = v.message?.text || "[Instagram message]";
      const { lead } = await upsertLead(conn.tenant_id, {
        name: igUsername ? `@${igUsername}` : `Instagram ${senderId.slice(-6)}`,
        source: "instagram",
        extra: { external_id: "ig:" + senderId },
      });
      await q(
        "INSERT INTO instagram_messages(tenant_id,lead_id,ig_user_id,ig_username,direction,body,ig_message_id) VALUES($1,$2,$3,$4,'inbound',$5,$6)",
        [conn.tenant_id, lead?.id || null, senderId, igUsername, msgText, v.message?.mid || null]
      );
      if (lead) await logActivity(conn.tenant_id, lead.id, null, "instagram", "Instagram DM received", msgText);
    }
  }
}
// ---- WhatsApp Cloud API ----
r.get("/whatsapp", wrap(async (req, res) => { const ok = await one("SELECT 1 FROM whatsapp_connections WHERE verify_token=$1", [req.query["hub.verify_token"]]); ok && req.query["hub.mode"] === "subscribe" ? res.send(req.query["hub.challenge"]) : res.sendStatus(403); }));
r.post("/whatsapp", wrap(async (req, res) => {
  if (!verifyMetaSignature(req)) return res.sendStatus(401);
  res.sendStatus(200);
  for (const e of req.body.entry || []) for (const c of e.changes || []) { const v = c.value || {}; const pid = v.metadata?.phone_number_id; const conn = await one("SELECT tenant_id FROM whatsapp_connections WHERE phone_number_id=$1", [pid]); if (!conn) continue; const tid = conn.tenant_id;
    for (const s of v.statuses || []) { await q("UPDATE whatsapp_messages SET status=$1 WHERE wa_message_id=$2", [s.status, s.id]); await q("UPDATE whatsapp_campaign_recipients SET status=$1, error_code=$3, error_text=$4, updated_at=now() WHERE wa_message_id=$2", [s.status, s.id, s.errors?.[0]?.code ? String(s.errors[0].code) : null, s.errors?.[0]?.title || null]); }
    for (const m of v.messages || []) { const from = "+" + m.from; const body = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || `[${m.type}]`; const name = v.contacts?.[0]?.profile?.name;
      const { lead, created } = await upsertLead(tid, { name, phone: from, source: "whatsapp" }); await q("INSERT INTO whatsapp_messages(tenant_id,lead_id,wa_number,direction,body,wa_message_id,media_type) VALUES($1,$2,$3,'in',$4,$5,$6)", [tid, lead?.id, from, body, m.id, m.type === "text" ? null : m.type]);
      if (lead) { await logActivity(tid, lead.id, null, "whatsapp", "WhatsApp received", body); await recomputeLeadScore(tid, lead.id).catch(() => {}); } else { await invalidateTenantCache(tid); }
      const paused = await one("SELECT 1 FROM wa_chat_pause WHERE tenant_id=$1 AND wa_number=$2 AND paused_until>now()", [tid, from]);
      let flowHandled = false;
      if (!paused) {
        let sess = await one("SELECT * FROM whatsapp_flow_sessions WHERE tenant_id=$1 AND wa_number=$2 AND completed=false ORDER BY updated_at DESC LIMIT 1", [tid, from]);
        if (sess) {
          const steps = await rows("SELECT * FROM whatsapp_flow_steps WHERE flow_id=$1 ORDER BY position ASC", [sess.flow_id]);
          const curStep = steps[sess.step];
          const nextAnswers = { ...(sess.answers || {}), ...(curStep?.field_key ? { [curStep.field_key]: body } : {}) };
          const nextIdx = sess.step + 1;
          if (lead && curStep?.field_key) await q("UPDATE leads SET custom_fields = COALESCE(custom_fields,'{}'::jsonb) || $1::jsonb WHERE id=$2", [JSON.stringify({ [curStep.field_key]: body }), lead.id]);
          if (nextIdx < steps.length) {
            const nStep = steps[nextIdx];
            await q("UPDATE whatsapp_flow_sessions SET step=$1, answers=$2::jsonb, updated_at=now() WHERE id=$3", [nextIdx, JSON.stringify(nextAnswers), sess.id]);
            const id = nStep.media_url ? await sendMedia(tid, from, { type: "document", url: nStep.media_url, caption: nStep.prompt }) : await sendText(tid, from, nStep.prompt);
            await q("INSERT INTO whatsapp_messages(tenant_id,lead_id,wa_number,direction,body,wa_message_id,is_read) VALUES($1,$2,$3,'out',$4,$5,true)", [tid, lead?.id, from, nStep.prompt, id]);
          } else {
            await q("UPDATE whatsapp_flow_sessions SET step=$1, answers=$2::jsonb, completed=true, updated_at=now() WHERE id=$3", [nextIdx, JSON.stringify(nextAnswers), sess.id]);
          }
          flowHandled = true;
        } else {
          const flows = await rows("SELECT * FROM whatsapp_flows WHERE tenant_id=$1 AND active=true", [tid]);
          const matched = flows.find((fl) => (!fl.trigger && created) || (fl.trigger && body.toLowerCase().includes(fl.trigger.toLowerCase())));
          if (matched) {
            const steps = await rows("SELECT * FROM whatsapp_flow_steps WHERE flow_id=$1 ORDER BY position ASC", [matched.id]);
            if (steps.length) {
              await q("INSERT INTO whatsapp_flow_sessions(tenant_id,flow_id,wa_number,step,answers,completed) VALUES($1,$2,$3,0,'{}'::jsonb,false)", [tid, matched.id, from]);
              const s0 = steps[0];
              const id = s0.media_url ? await sendMedia(tid, from, { type: "document", url: s0.media_url, caption: s0.prompt }) : await sendText(tid, from, s0.prompt);
              await q("INSERT INTO whatsapp_messages(tenant_id,lead_id,wa_number,direction,body,wa_message_id,is_read) VALUES($1,$2,$3,'out',$4,$5,true)", [tid, lead?.id, from, s0.prompt, id]);
              flowHandled = true;
            }
          }
        }
      }
      const ar = await getSetting(tid, "wa_autoreply", {});
      if (!flowHandled && ar.enabled && !paused && (created || ar.always)) { try {
        const kb = ar.ai ? await retrieveKnowledgeBase(tid, body, 4).catch(() => []) : [];
        const kbCtx = kb.length ? "\nReference Knowledge Base:\n" + kb.map((k) => `- ${k.title}: ${k.snippet}`).join("\n") : "";
        const text = ar.ai ? await ai(tid, [{ role: "system", content: "Reply briefly and helpfully on behalf of the business. Use ONLY verified facts from instructions and Knowledge Base below. Business instructions: " + (ar.message || "") + kbCtx }, { role: "user", content: body }], { max: 250, tier: "fast" }) : ar.message; if (text) { const id = await sendText(tid, from, text); await q("INSERT INTO whatsapp_messages(tenant_id,lead_id,wa_number,direction,body,wa_message_id,is_read) VALUES($1,$2,$3,'out',$4,$5,true)", [tid, lead?.id, from, text, id]); } } catch (err) { console.error("autoreply", err.message); } } } }
}));
// ---- Exotel call status callback (per tenant) ----
r.all("/exotel/:tid", wrap(async (req, res) => { const b = { ...req.query, ...req.body }; const tid = req.params.tid; if (!(await one("SELECT 1 FROM tenants WHERE id=$1", [tid]))) return res.sendStatus(404);
  const exoCfg = await getIntegration(tid, "exotel").catch(() => ({}));
  if (exoCfg.webhook_secret) {
    const got = Buffer.from(String(req.query.secret || req.headers["x-exotel-secret"] || ""));
    const exp = Buffer.from(String(exoCfg.webhook_secret));
    if (got.length !== exp.length || !crypto.timingSafeEqual(got, exp)) return res.sendStatus(401);
  }
  const dir = /incoming|inbound/i.test(b.Direction || "") ? "inbound" : "outbound"; const lead_no = dir === "inbound" ? b.From : b.To; const agent_no = dir === "inbound" ? b.To : b.From;
  let lead = null; if (lead_no) lead = (await upsertLead(tid, { phone: lead_no, source: dir === "inbound" ? "inbound_call" : "manual" })).lead; const agent = await one("SELECT id FROM users WHERE tenant_id=$1 AND regexp_replace(phone,'\\D','','g') LIKE '%'||right(regexp_replace($2,'\\D','','g'),10)", [tid, agent_no || ""]);
  const outcome = mapOutcome(b.Status || b.CallStatus || b.DialCallStatus); const dur = Number(b.ConversationDuration || b.DialCallDuration || b.Duration || 0);
  await q(`INSERT INTO exotel_call_logs(tenant_id,call_sid,lead_id,agent_id,direction,from_number,to_number,outcome,duration_sec,recording_url,country_group,raw) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT (tenant_id,call_sid) WHERE call_sid IS NOT NULL DO UPDATE SET outcome=EXCLUDED.outcome, duration_sec=EXCLUDED.duration_sec, recording_url=COALESCE(EXCLUDED.recording_url,exotel_call_logs.recording_url), lead_id=COALESCE(exotel_call_logs.lead_id,EXCLUDED.lead_id), raw=EXCLUDED.raw`,
    [tid, b.CallSid, lead?.id, agent?.id, dir, b.From, b.To, outcome, dur, b.RecordingUrl || null, countryGroup(lead_no || ""), b]);
  if (lead) { await logActivity(tid, lead.id, agent?.id, "call", `${dir === "inbound" ? "Incoming" : "Outgoing"} call — ${outcome}`, null, { duration: dur });
    if (outcome !== "connected" && dir === "inbound") await q("UPDATE leads SET stage='missed_call' WHERE id=$1 AND stage='new_inquiry'", [lead.id]); } else { await invalidateTenantCache(tid); }
  res.sendStatus(200); }));
// ---- Instagram DM webhook ----
r.get("/instagram", wrap(async (req, res) => {
  const tok = req.query["hub.verify_token"];
  const ok = tok && ((process.env.META_VERIFY_TOKEN && tok === process.env.META_VERIFY_TOKEN) || (await one("SELECT 1 FROM instagram_connections WHERE verify_token=$1", [tok])));
  return ok && req.query["hub.mode"] === "subscribe" ? res.send(req.query["hub.challenge"]) : res.sendStatus(403);
}));
r.post("/instagram", wrap(async (req, res) => {
  if (!verifyMetaSignature(req)) return res.sendStatus(401);
  await handleInstagramEntries(req.body?.entry || []);
  res.sendStatus(200);
}));
// ---- Meta lead ads (leadgen) & Instagram fallback ----
r.get("/meta", (req, res) => (req.query["hub.verify_token"] && req.query["hub.verify_token"] === process.env.META_VERIFY_TOKEN ? res.send(req.query["hub.challenge"]) : res.sendStatus(403)));
r.post("/meta", wrap(async (req, res) => {
  if (!verifyMetaSignature(req)) return res.sendStatus(401);
  res.sendStatus(200);
  if (req.body?.object === "instagram") {
    await handleInstagramEntries(req.body.entry || []);
    return;
  }
  for (const e of req.body.entry || []) for (const c of e.changes || []) { if (c.field !== "leadgen") continue; const { leadgen_id, page_id, form_id } = c.value; const pg = await one("SELECT tenant_id,page_token_enc FROM page_connections WHERE page_id=$1 AND is_active", [page_id]); if (!pg) continue;
    const pageToken = decrypt(pg.page_token_enc).token;
    const fields = "field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,created_time";
    const j = await (await fetch(`https://graph.facebook.com/v21.0/${leadgen_id}?fields=${encodeURIComponent(fields)}&access_token=${pageToken}`)).json(); if (j.error) { console.error("meta lead", j.error.message); continue; }
    const campInfo = await resolveMetaCampaignInfo({ tid: pg.tenant_id, pageToken, leadJson: j, payloadVal: c.value });
    const f = Object.fromEntries((j.field_data || []).map((x) => [x.name, x.values?.[0]])); const known = ["full_name", "phone_number", "email", "name", "phone"]; const custom = Object.fromEntries(Object.entries(f).filter(([k]) => !known.includes(k)));
    await upsertLead(pg.tenant_id, { name: f.full_name || f.name, phone: f.phone_number || f.phone, email: f.email, source: "facebook", extra: { external_id: leadgen_id, form_name: form_id, custom_fields: custom, ...campInfo } }); } }));
// ---- Public web form ----
export const publicForms = Router();
publicForms.post("/forms/:key", wrap(async (req, res) => { const f = await one("SELECT * FROM web_forms WHERE public_key=$1 AND active", [req.params.key]); if (!f) return res.sendStatus(404); const m = { name: "name", phone: "phone", email: "email", ...f.field_map }; const b = req.body || {};
  const { lead } = await upsertLead(f.tenant_id, { name: b[m.name], phone: b[m.phone], email: b[m.email], source: "web_form", extra: { form_name: f.name, custom_fields: b } }); await q("INSERT INTO web_form_submissions(form_id,tenant_id,payload,lead_id) VALUES($1,$2,$3,$4)", [f.id, f.tenant_id, b, lead?.id]); res.json({ ok: true }); }));

publicForms.post("/enquiries", wrap(async (req, res) => {
  const b = req.body || {};
  const company = String(b.company || "").trim();
  const email = String(b.email || "").trim();
  if (!company || !email || !email.includes("@")) {
    return res.status(400).json({ error: "Company name and a valid email are required" });
  }
  await q(
    "INSERT INTO subscription_enquiries(company,plan,contact,email,team_size,details) VALUES($1,$2,$3,$4,$5,$6)",
    [
      company.slice(0, 120),
      b.plan ? String(b.plan).slice(0, 60) : null,
      b.contact ? String(b.contact).slice(0, 120) : null,
      email.slice(0, 160),
      b.team_size ? String(b.team_size).slice(0, 40) : null,
      b.details ? String(b.details).slice(0, 1000) : null,
    ]
  );
  res.status(201).json({ ok: true });
}));

export default r;
