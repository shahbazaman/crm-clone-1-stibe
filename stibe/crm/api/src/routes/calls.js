import { Router } from "express";
import crypto from "crypto";
import { q, one, rows, wrap, bad, range, logActivity, toCsv, normPhone, getIntegration } from "../util.js";
import { isManager } from "../auth.js";
import { clickToCall, countryGroup } from "../integrations/exotel.js";
import { ai } from "../integrations/ai.js";
import { isR2Configured, createUploadPresignedUrl, getR2ObjectStream } from "../storage.js";
import { enqueueJob } from "../redis.js";

const r = Router();

function f(req, alias = "c") {
  const [a, b] = range(req);
  const p = [req.user.tid, a, b];
  const w = [`${alias}.tenant_id=$1`, `${alias}.started_at>=$2`, `${alias}.started_at<$3`];
  const add = (s, v) => {
    p.push(v);
    w.push(s.replaceAll("?", "$" + p.length));
  };
  if (!isManager(req.user)) add(`${alias}.agent_id=?`, req.user.uid);
  else if (req.query.agent) add(`${alias}.agent_id=?`, req.query.agent);
  if (req.query.outcome) add(`${alias}.outcome=?`, req.query.outcome);
  if (req.query.direction) add(`${alias}.direction=?`, req.query.direction);
  if (req.query.method) add(`COALESCE(${alias}.call_method,'exotel')=?`, req.query.method);
  if (req.query.q) add(`(l.name ILIKE ? OR ${alias}.to_number ILIKE ? OR ${alias}.from_number ILIKE ?)`, `%${req.query.q}%`);
  return [w.join(" AND "), p];
}

async function resolveOrCreateLead(tid, { leadId, phone, name, direction = "outbound" }) {
  if (leadId) {
    const byId = await one("SELECT * FROM leads WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL", [leadId, tid]);
    if (byId) return byId;
  }
  const clean = normPhone(phone);
  if (!clean) return null;
  const digits = clean.replace(/\D/g, "");
  const tail = digits.slice(-10);
  let lead = await one(
    `SELECT * FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL
     AND (phone=$2 OR ($3<>'' AND right(regexp_replace(COALESCE(phone,''),'\\D','','g'),10)=$3))
     ORDER BY created_at ASC LIMIT 1`,
    [tid, clean, tail]
  );
  if (!lead) {
    const source = direction === "inbound" ? "inbound_call" : "manual";
    lead = await one(
      `INSERT INTO leads(tenant_id,name,phone,source,last_activity_at,stage)
       VALUES($1,$2,$3,$4,now(),COALESCE((SELECT slug FROM pipeline_stages WHERE tenant_id=$1 AND is_default LIMIT 1),'new_inquiry'))
       RETURNING *`,
      [tid, name || clean, clean, source]
    );
    await logActivity(tid, lead.id, null, "lead_created", "Lead created from " + (direction === "inbound" ? "incoming call" : "call sync"));
  }
  return lead;
}

r.get(
  "/methods",
  wrap(async (req, res) => {
    const [exo, rtc] = await Promise.all([
      getIntegration(req.user.tid, "exotel"),
      getIntegration(req.user.tid, "webrtc"),
    ]);
    res.json({
      exotel: {
        enabled: Boolean(exo.sid && exo.api_key && exo.api_token),
        exophone: exo.exophone || null,
      },
      webrtc: {
        enabled: Boolean(rtc.enabled && (rtc.wss_url || rtc.sip_domain || rtc.app_sid)),
        provider: rtc.provider || "sip_wss",
        wss_url: rtc.wss_url || null,
        sip_domain: rtc.sip_domain || null,
        caller_id: rtc.caller_id || null,
      },
      android_sim: {
        enabled: true,
        r2_ready: isR2Configured(),
        upload_endpoint: "/api/v1/crm/calls/upload-url",
        ingest_endpoint: "/api/v1/crm/calls/mobile-ingest",
      },
    });
  })
);

r.get(
  "/",
  wrap(async (req, res) => {
    const [w, p] = f(req);
    const lim = Math.min(Number(req.query.limit) || 50, 200);
    const off = (Number(req.query.page) || 0) * lim;
    const data = await rows(
      `SELECT c.id,c.direction,COALESCE(c.call_method,'exotel') call_method,c.from_number,c.to_number,c.outcome,c.duration_sec,c.started_at,
       (c.recording_url IS NOT NULL OR c.recording_key IS NOT NULL) has_recording,
       (c.transcript IS NOT NULL AND c.transcript<>'') has_transcript,
       c.transcript,c.translated_text,c.analysis_status,c.analysis,
       l.id lead_id,l.name lead_name,u.full_name agent_name
       FROM exotel_call_logs c
       LEFT JOIN leads l ON l.id=c.lead_id
       LEFT JOIN users u ON u.id=c.agent_id
       WHERE ${w} ORDER BY c.started_at DESC LIMIT ${lim} OFFSET ${off}`,
      p
    );
    res.json({
      data,
      total: (await one(`SELECT count(*)::int n FROM exotel_call_logs c LEFT JOIN leads l ON l.id=c.lead_id WHERE ${w}`, p)).n,
    });
  })
);

r.get(
  "/summary",
  wrap(async (req, res) => {
    const [w, p] = f(req);
    const t = await one(
      `SELECT count(*)::int total, count(*) FILTER (WHERE c.outcome='connected')::int connected,
       count(*) FILTER (WHERE c.outcome IN ('busy','no answer','missed','failed'))::int missed,
       COALESCE(sum(c.duration_sec),0)::int talk,
       count(*) FILTER (WHERE c.direction='outbound')::int outbound,
       count(*) FILTER (WHERE c.direction='inbound')::int inbound,
       count(*) FILTER (WHERE c.recording_url IS NOT NULL OR c.recording_key IS NOT NULL)::int recordings,
       count(DISTINCT c.lead_id)::int leads_called
       FROM exotel_call_logs c LEFT JOIN leads l ON l.id=c.lead_id WHERE ${w}`,
      p
    );
    const agents = await rows(
      `SELECT u.id, u.full_name name, count(*)::int total, count(*) FILTER (WHERE c.outcome='connected')::int connected,
       COALESCE(sum(c.duration_sec),0)::int talk
       FROM exotel_call_logs c JOIN users u ON u.id=c.agent_id LEFT JOIN leads l ON l.id=c.lead_id
       WHERE ${w} GROUP BY u.id ORDER BY total DESC`,
      p
    );
    const trend = await rows(
      `SELECT date_trunc('day',c.started_at AT TIME ZONE 'Asia/Kolkata')::date d, c.outcome, count(*)::int n
       FROM exotel_call_logs c LEFT JOIN leads l ON l.id=c.lead_id WHERE ${w} GROUP BY 1,2 ORDER BY 1`,
      p
    );
    const geo = await rows(
      `SELECT c.country_group g, count(*)::int total, count(*) FILTER (WHERE c.outcome='connected')::int connected,
       COALESCE(sum(c.duration_sec),0)::int talk
       FROM exotel_call_logs c LEFT JOIN leads l ON l.id=c.lead_id WHERE ${w} GROUP BY 1`,
      p
    );
    const methods = await rows(
      `SELECT COALESCE(c.call_method,'exotel') method, count(*)::int total, count(*) FILTER (WHERE c.outcome='connected')::int connected,
       COALESCE(sum(c.duration_sec),0)::int talk
       FROM exotel_call_logs c LEFT JOIN leads l ON l.id=c.lead_id WHERE ${w} GROUP BY 1 ORDER BY total DESC`,
      p
    );
    res.json({ ...t, connectRate: t.total ? Math.round((t.connected / t.total) * 100) : 0, agents, trend, geo, methods });
  })
);

r.get(
  "/export",
  wrap(async (req, res) => {
    const [w, p] = f(req);
    const d = await rows(
      `SELECT c.started_at,COALESCE(c.call_method,'exotel') call_method,u.full_name agent,l.name lead,c.to_number,c.direction,c.outcome,c.duration_sec
       FROM exotel_call_logs c LEFT JOIN leads l ON l.id=c.lead_id LEFT JOIN users u ON u.id=c.agent_id
       WHERE ${w} ORDER BY c.started_at DESC`,
      p
    );
    res.type("text/csv").send(toCsv(["started_at", "call_method", "agent", "lead", "to_number", "direction", "outcome", "duration_sec"], d));
  })
);

// Method 1: Exotel Cloud Telephony Click-to-Call
r.post(
  "/click-to-call",
  wrap(async (req, res) => {
    const lead = await one("SELECT * FROM leads WHERE id=$1 AND tenant_id=$2", [req.body.lead_id, req.user.tid]);
    if (!lead?.phone) throw bad("Lead has no phone");
    const me = await one("SELECT phone FROM users WHERE id=$1", [req.user.uid]);
    if (!me?.phone) throw bad("Add your phone number in your profile first");
    const c = await clickToCall(req.user.tid, { agentPhone: me.phone, leadPhone: lead.phone });
    await q(
      "INSERT INTO exotel_call_logs(tenant_id,call_sid,lead_id,agent_id,call_method,direction,from_number,to_number,outcome,country_group) VALUES($1,$2,$3,$4,'exotel','outbound',$5,$6,'initiated',$7) ON CONFLICT DO NOTHING",
      [req.user.tid, c.Sid, lead.id, req.user.uid, me.phone, lead.phone, countryGroup(lead.phone)]
    );
    await logActivity(req.user.tid, lead.id, req.user.uid, "call", "Outgoing Exotel call started", null, {
      call_method: "exotel",
      direction: "outbound",
    });
    res.json({ ok: true, sid: c.Sid, call_method: "exotel" });
  })
);

// Method 2: Browser WebRTC Session Config + Call Logging
r.post(
  "/webrtc-token",
  wrap(async (req, res) => {
    const w = await getIntegration(req.user.tid, "webrtc");
    if (!w.enabled || (!w.wss_url && !w.sip_domain && !w.app_sid)) {
      throw bad("Browser WebRTC is not configured (Settings → Integrations → Browser WebRTC)", 412);
    }
    res.json({
      ok: true,
      provider: w.provider || "sip_wss",
      wss_url: w.wss_url || null,
      sip_domain: w.sip_domain || null,
      caller_id: w.caller_id || null,
      app_sid: w.app_sid || null,
      ice_servers: [{ urls: w.stun_url || "stun:stun.l.google.com:19302" }],
      agent: { id: req.user.uid, name: req.user.name },
    });
  })
);

r.post(
  "/webrtc-log",
  wrap(async (req, res) => {
    const {
      lead_id,
      phone,
      name,
      direction = "outbound",
      outcome = "connected",
      duration_sec = 0,
      started_at,
      call_sid,
      recording_key,
      recording_url,
      transcript,
      translated_text,
      notes,
    } = req.body || {};
    if (!lead_id && !phone) throw bad("lead_id or phone required");
    const lead = await resolveOrCreateLead(req.user.tid, { leadId: lead_id, phone, name, direction });
    const targetNo = normPhone(phone || lead?.phone || "");
    const sid = call_sid || `webrtc_${crypto.randomUUID()}`;
    const row = await one(
      `INSERT INTO exotel_call_logs(tenant_id,call_sid,lead_id,agent_id,call_method,direction,from_number,to_number,outcome,duration_sec,recording_key,recording_url,transcript,translated_text,country_group,started_at,raw)
       VALUES($1,$2,$3,$4,'webrtc',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15::timestamptz,now()),$16)
       RETURNING *`,
      [
        req.user.tid,
        sid,
        lead?.id || null,
        req.user.uid,
        direction,
        req.user.name || "webrtc",
        targetNo,
        outcome,
        Number(duration_sec) || 0,
        recording_key || null,
        recording_url || null,
        transcript || null,
        translated_text || null,
        countryGroup(targetNo),
        started_at || null,
        notes ? JSON.stringify({ notes }) : null,
      ]
    );
    if (lead) {
      await logActivity(req.user.tid, lead.id, req.user.uid, "call", `Browser WebRTC call — ${outcome}`, notes || null, {
        call_method: "webrtc",
        direction,
        outcome,
        duration_sec: Number(duration_sec) || 0,
      });
    }
    res.status(201).json({ ok: true, id: row.id, lead_id: lead?.id || null, call_method: "webrtc" });
  })
);

// Method 3: Android App SIM Call + Audio Recording Sync (Cloudflare R2)
r.post(
  "/upload-url",
  wrap(async (req, res) => {
    if (!isR2Configured()) {
      throw bad("Cloudflare R2 storage is not configured on the server (set R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET)", 412);
    }
    const { filename = "call.m4a", content_type = "audio/mp4" } = req.body || {};
    const signed = await createUploadPresignedUrl({
      tenantId: req.user.tid,
      filename,
      contentType: content_type,
    });
    res.status(201).json(signed);
  })
);

r.post(
  "/mobile-ingest",
  wrap(async (req, res) => {
    const {
      phone,
      lead_id,
      name,
      direction = "outbound",
      outcome = "connected",
      duration_sec = 0,
      started_at,
      recording_key,
      recording_url,
      transcript,
      translated_text,
      notes,
      analyze = false,
    } = req.body || {};
    if (!phone && !lead_id) throw bad("phone or lead_id required");
    const lead = await resolveOrCreateLead(req.user.tid, { leadId: lead_id, phone, name, direction });
    const targetNo = normPhone(phone || lead?.phone || "");
    const me = await one("SELECT phone FROM users WHERE id=$1", [req.user.uid]);
    const agentNo = normPhone(me?.phone || "mobile-sim");
    const durSec = Math.max(0, Number(duration_sec) || 0);
    const analysisStatus = transcript ? "transcribed" : "none";

    const mob = await one(
      `INSERT INTO mobile_call_logs(tenant_id,agent_id,lead_id,number,direction,outcome,duration_sec,started_at,recording_key,recording_url,transcript,translated_text,notes)
       VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz,now()),$9,$10,$11,$12,$13) RETURNING id`,
      [
        req.user.tid,
        req.user.uid,
        lead?.id || null,
        targetNo,
        direction,
        outcome,
        durSec,
        started_at || null,
        recording_key || null,
        recording_url || null,
        transcript || null,
        translated_text || null,
        notes || null,
      ]
    );

    const callRow = await one(
      `INSERT INTO exotel_call_logs(tenant_id,call_sid,lead_id,agent_id,call_method,direction,from_number,to_number,outcome,duration_sec,recording_key,recording_url,transcript,translated_text,country_group,started_at,analysis_status,raw)
       VALUES($1,$2,$3,$4,'android_sim',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15::timestamptz,now()),$16,$17)
       RETURNING *`,
      [
        req.user.tid,
        `mob_${mob.id}`,
        lead?.id || null,
        req.user.uid,
        direction,
        direction === "inbound" ? targetNo : agentNo,
        direction === "inbound" ? agentNo : targetNo,
        outcome,
        durSec,
        recording_key || null,
        recording_url || null,
        transcript || null,
        translated_text || null,
        countryGroup(targetNo),
        started_at || null,
        analysisStatus,
        notes ? JSON.stringify({ notes, mobile_log_id: mob.id }) : JSON.stringify({ mobile_log_id: mob.id }),
      ]
    );

    if (lead) {
      await logActivity(
        req.user.tid,
        lead.id,
        req.user.uid,
        "call",
        `${direction === "inbound" ? "Incoming" : "Outgoing"} Android SIM call — ${outcome}`,
        notes || (transcript ? transcript.slice(0, 180) : null),
        { call_method: "android_sim", direction, outcome, duration_sec: durSec }
      );
      if (outcome !== "connected" && direction === "inbound") {
        await q("UPDATE leads SET stage='missed_call' WHERE id=$1 AND stage='new_inquiry'", [lead.id]);
      }
    }

    let queued = false;
    if (analyze && transcript) {
      queued = await enqueueJob("call-analysis", "analyze-mobile-call", {
        callId: callRow.id,
        tenantId: req.user.tid,
        transcript,
      });
    }

    res.status(201).json({
      ok: true,
      id: callRow.id,
      mobile_log_id: mob.id,
      lead_id: lead?.id || null,
      call_method: "android_sim",
      queued_analysis: queued,
    });
  })
);

r.get(
  "/:id/recording",
  wrap(async (req, res) => {
    const c = await one(
      "SELECT recording_key, recording_url FROM exotel_call_logs WHERE id=$1 AND tenant_id=$2",
      [req.params.id, req.user.tid]
    );
    if (!c || (!c.recording_key && !c.recording_url)) throw bad("No recording", 404);

    if (c.recording_key && isR2Configured()) {
      const obj = await getR2ObjectStream(c.recording_key);
      if (obj?.stream) {
        res.setHeader("Accept-Ranges", "bytes");
        res.type(obj.contentType || "audio/mpeg");
        if (obj.contentLength) res.setHeader("Content-Length", String(obj.contentLength));
        if (typeof obj.stream.pipe === "function") return obj.stream.pipe(res);
        const bytes = await obj.stream.transformToByteArray();
        return res.send(Buffer.from(bytes));
      }
    }

    if (!c.recording_url) throw bad("Recording unavailable (R2 not configured)", 502);
    const x = await getIntegration(req.user.tid, "exotel");
    const u = await fetch(c.recording_url, {
      headers: x.api_key ? { Authorization: "Basic " + Buffer.from(`${x.api_key}:${x.api_token}`).toString("base64") } : {},
    });
    if (!u.ok) throw bad("Recording unavailable", 502);
    res.type(u.headers.get("content-type") || "audio/mpeg");
    res.send(Buffer.from(await u.arrayBuffer()));
  })
);

r.get(
  "/analysis/queue",
  wrap(async (req, res) => {
    const [a, b] = range(req);
    const data = await rows(
      `SELECT c.id,c.started_at,COALESCE(c.call_method,'exotel') call_method,c.analysis_status status,c.direction,c.outcome,c.duration_sec,
       c.transcript,c.translated_text,l.id lead_id,l.name lead_name,l.phone,u.full_name agent_name,c.analysis
       FROM exotel_call_logs c
       LEFT JOIN leads l ON l.id=c.lead_id
       LEFT JOIN users u ON u.id=c.agent_id
       WHERE c.tenant_id=$1 AND (c.recording_url IS NOT NULL OR c.recording_key IS NOT NULL OR c.transcript IS NOT NULL)
       AND c.started_at>=$2 AND c.started_at<$3 ORDER BY c.started_at DESC LIMIT 200`,
      [req.user.tid, a, b]
    );
    res.json({
      queued: data.filter((d) => d.status === "queued").length,
      completed: data.filter((d) => d.status === "done").length,
      data,
    });
  })
);

r.post(
  "/:id/analyze",
  wrap(async (req, res) => {
    const c = await one(
      "SELECT c.*, l.name lead_name FROM exotel_call_logs c LEFT JOIN leads l ON l.id=c.lead_id WHERE c.id=$1 AND c.tenant_id=$2",
      [req.params.id, req.user.tid]
    );
    if (!c) throw bad("Not found", 404);
    const { transcript, translated_text, transcript_only = false, async: isAsync = false } = req.body || {};
    if (!transcript && !translated_text) {
      throw bad("Transcript required — recordings are transcribed by your speech-to-text provider or Android AI pipeline, then sent here");
    }

    await q(
      "UPDATE exotel_call_logs SET transcript=COALESCE($1,transcript), translated_text=COALESCE($2,translated_text) WHERE id=$3",
      [transcript || null, translated_text || null, c.id]
    );

    if (transcript_only) {
      await q(
        "UPDATE exotel_call_logs SET analysis_status=CASE WHEN analysis_status='none' THEN 'transcribed' ELSE analysis_status END WHERE id=$1",
        [c.id]
      );
      return res.json({ ok: true, saved: true, id: c.id, transcript: transcript || c.transcript, translated_text: translated_text || c.translated_text });
    }

    await q("UPDATE exotel_call_logs SET analysis_status='queued' WHERE id=$1", [c.id]);

    if (isAsync) {
      const queued = await enqueueJob("call-analysis", "analyze-call", {
        callId: c.id,
        tenantId: req.user.tid,
        transcript: transcript || translated_text,
      });
      if (queued) return res.status(202).json({ ok: true, queued: true, id: c.id });
    }

    const out = await ai(
      req.user.tid,
      [
        {
          role: "system",
          content:
            'You coach sales counselors. Return JSON: {"score":0-100,"conversion_pct":0-100,"sentiment":"positive|neutral|negative","strengths":[string],"objections":[string],"summary":string}',
        },
        { role: "user", content: translated_text || transcript },
      ],
      { json: true }
    );
    const a = JSON.parse(out);
    await q("UPDATE exotel_call_logs SET analysis=$1, analysis_status='done', analyzed_at=now() WHERE id=$2", [a, c.id]);
    await q(
      "INSERT INTO agent_call_performance(tenant_id,agent_id,call_id,score,conversion_pct,sentiment,strengths,objections) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [req.user.tid, c.agent_id, c.id, a.score, a.conversion_pct, a.sentiment, JSON.stringify(a.strengths || []), JSON.stringify(a.objections || [])]
    );
    res.json(a);
  })
);

export default r;
