import { Router } from "express";
import crypto from "crypto";
import { rateLimit } from "express-rate-limit";
import { pool } from "../db.js";
import { q, one, rows, wrap, bad, audit, range, logActivity, toCsv, normPhone, getIntegration, getSetting, paginate } from "../util.js";
import { isManager } from "../auth.js";
import { invalidateTenantCache } from "../redis.js";
import { clickToCall, countryGroup } from "../integrations/exotel.js";
import {
  ai,
  transcribeAudio,
  runCall2Analysis,
  translateSegmentsBatch,
  resolveAudioPolicy,
  recordUsageEvent,
} from "../integrations/ai.js";
import { validateIngestAudio } from "../audio.js";
import {
  formatCompactTranscript,
  buildCompatAnalysis,
  isTransientError,
  scrubSecrets,
  normalizeIsoLang,
  langLabelFromIso,
} from "../intelligence.js";
import { isR2Configured, createUploadPresignedUrl, getR2ObjectStream, deleteR2Object } from "../storage.js";
import { recomputeLeadScore } from "../scoring.js";
import { enqueueJob } from "../redis.js";
import { sendDialPush } from "../integrations/pushService.js";
import {
  DEFAULT_DIAL_POLICY,
  DialRequestSchema,
  canMakeCalls,
  maskPhone,
  validateAndNormalizeDialNumber,
} from "../dialPolicy.js";
import { FINAL_STATES, lazyExpireCommands, matchCallCommandForRecording } from "./mobile.js";

const r = Router();

const dialRateLimiter = rateLimit({
  windowMs: 60_000,
  max: Number(process.env.DIAL_RATE_LIMIT || 10),
  keyGenerator: (req) => "dial:" + (req.user?.uid || "anon"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Dial rate limit exceeded (max 10 calls/minute per user)." },
});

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
    const isAdmin = ["admin", "sub_admin"].includes(req.user.role);
    const [exo, rtc, policyRaw, me, devCount] = await Promise.all([
      getIntegration(req.user.tid, "exotel"),
      getIntegration(req.user.tid, "webrtc"),
      getSetting(req.user.tid, "dial_policy", {}),
      one("SELECT role, COALESCE(privileges,'{}'::jsonb) privileges FROM users WHERE id=$1", [req.user.uid]),
      one(
        `SELECT count(*)::int n FROM mobile_devices
         WHERE tenant_id=$1 AND revoked=false AND dial_capable=true AND fcm_token IS NOT NULL AND ($2::boolean OR user_id=$3)`,
        [req.user.tid, isAdmin, req.user.uid]
      ),
    ]);
    const policy = { ...DEFAULT_DIAL_POLICY, ...policyRaw };
    res.json({
      push_dial: {
        enabled: Boolean(policy.enabled),
        mode: policy.mode,
        can_dial: canMakeCalls(me),
        dialable_devices: devCount?.n || 0,
        require_known_number: Boolean(policy.require_known_number),
        default_country: policy.default_country || "IN",
      },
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

// ---- Android Push Click-to-Call (Website -> API -> FCM data-only -> Android phone) ----
r.post(
  "/dial",
  dialRateLimiter,
  wrap(async (req, res) => {
    const tid = req.user.tid;
    const isAdmin = ["admin", "sub_admin"].includes(req.user.role);
    const me = await one("SELECT id, full_name, role, COALESCE(privileges,'{}'::jsonb) privileges FROM users WHERE id=$1 AND tenant_id=$2", [req.user.uid, tid]);
    if (!canMakeCalls(me)) {
      await audit(req, "call.dial.reject", "call_command", null, { reason: "missing make_calls privilege" });
      throw bad("You do not have Click-to-Call (make_calls) permission", 403);
    }

    const policy = { ...DEFAULT_DIAL_POLICY, ...(await getSetting(tid, "dial_policy", {})) };
    if (!policy.enabled) {
      await audit(req, "call.dial.reject", "call_command", null, { reason: "dial policy disabled" });
      throw bad("Click-to-call is disabled in Settings → Android Call Sync", 403);
    }

    const parsed = DialRequestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw bad(parsed.error.issues[0]?.message || "Invalid dial request");
    }
    const { deviceId, number, contactName, note, leadId, requestId } = parsed.data;

    // Idempotency check (double-click returns existing command without duplicate push)
    const existing = await one(
      "SELECT id, device_id AS \"deviceId\", lead_id AS \"leadId\", number, contact_name AS \"contactName\", note, request_id AS \"requestId\", status, reason, expires_at AS \"expiresAt\", sent_at AS \"sentAt\", delivered_at AS \"deliveredAt\", dialing_at AS \"dialingAt\", created_at AS \"createdAt\" FROM call_commands WHERE tenant_id=$1 AND request_id=$2",
      [tid, requestId]
    );
    if (existing) {
      return res.json(existing);
    }

    // Validate & normalize E.164 + emergency/USSD + country/prefix policy
    let normalized;
    try {
      normalized = validateAndNormalizeDialNumber(number, policy);
    } catch (err) {
      await audit(req, "call.dial.reject", "call_command", null, { reason: err.message, number: maskPhone(number) });
      throw err;
    }

    // Verify device ownership + capability
    const dev = await one(
      "SELECT id, user_id, name, fcm_token, dial_capable, revoked FROM mobile_devices WHERE id=$1 AND tenant_id=$2",
      [deviceId, tid]
    );
    if (!dev || dev.revoked || (!isAdmin && dev.user_id !== req.user.uid)) {
      await audit(req, "call.dial.reject", "call_command", null, { reason: "device not found or unauthorized", deviceId, number: maskPhone(normalized.e164) });
      throw bad("Dialing device not found", 404);
    }
    if (!dev.dial_capable || !dev.fcm_token) {
      await audit(req, "call.dial.reject", "call_command", null, { reason: "device lacks dial capability or push token", deviceId, number: maskPhone(normalized.e164) });
      throw bad("Selected phone is not ready for Click-to-Call (open the Android app and enable Click-to-call)", 400);
    }

    // Enforce hard daily caps & min gap
    const [userToday, devToday, lastCmd] = await Promise.all([
      one(
        "SELECT count(*)::int n FROM call_commands WHERE tenant_id=$1 AND requested_by=$2 AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AND status NOT IN ('cancelled')",
        [tid, req.user.uid]
      ),
      one(
        "SELECT count(*)::int n FROM call_commands WHERE tenant_id=$1 AND device_id=$2 AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AND status NOT IN ('cancelled')",
        [tid, dev.id]
      ),
      one(
        "SELECT created_at FROM call_commands WHERE tenant_id=$1 AND device_id=$2 AND status NOT IN ('cancelled') ORDER BY created_at DESC LIMIT 1",
        [tid, dev.id]
      ),
    ]);

    if ((userToday?.n || 0) >= policy.max_per_day_user) {
      await audit(req, "call.dial.reject", "call_command", null, { reason: "user daily cap reached", number: maskPhone(normalized.e164) });
      throw bad(`Daily per-user dial cap reached (${policy.max_per_day_user}/day)`, 429);
    }
    if ((devToday?.n || 0) >= policy.max_per_day_device) {
      await audit(req, "call.dial.reject", "call_command", null, { reason: "device daily cap reached", deviceId, number: maskPhone(normalized.e164) });
      throw bad(`Daily per-device dial cap reached (${policy.max_per_day_device}/day)`, 429);
    }
    if (lastCmd?.created_at && policy.min_gap_seconds > 0) {
      const gapSec = (Date.now() - new Date(lastCmd.created_at).getTime()) / 1000;
      if (gapSec < policy.min_gap_seconds) {
        await audit(req, "call.dial.reject", "call_command", null, { reason: "min gap enforced", deviceId, number: maskPhone(normalized.e164) });
        throw bad(`Wait ${Math.ceil(policy.min_gap_seconds - gapSec)}s before dialing again from this phone`, 429);
      }
    }

    // Create queued command (60s expiry)
    let cmd = await one(
      `INSERT INTO call_commands(tenant_id,requested_by,device_id,lead_id,number,contact_name,note,request_id,status,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,'queued',now() + interval '60 seconds')
       RETURNING id, device_id AS "deviceId", lead_id AS "leadId", number, contact_name AS "contactName", note, request_id AS "requestId", status, reason, expires_at AS "expiresAt", sent_at AS "sentAt", delivered_at AS "deliveredAt", dialing_at AS "dialingAt", created_at AS "createdAt"`,
      [tid, req.user.uid, dev.id, leadId || null, normalized.e164, contactName || null, note || null, requestId]
    );

    // Send data-only FCM push containing ONLY { type: "dial", commandId }
    const push = await sendDialPush({ commandId: cmd.id, fcmToken: dev.fcm_token });
    if (push.ok) {
      cmd = await one(
        `UPDATE call_commands SET status='sent', sent_at=now(), push_message_id=$1, updated_at=now() WHERE id=$2
         RETURNING id, device_id AS "deviceId", lead_id AS "leadId", number, contact_name AS "contactName", note, request_id AS "requestId", status, reason, expires_at AS "expiresAt", sent_at AS "sentAt", delivered_at AS "deliveredAt", dialing_at AS "dialingAt", created_at AS "createdAt"`,
        [push.messageId || null, cmd.id]
      );
    } else {
      if (push.unregistered) {
        await q("UPDATE mobile_devices SET fcm_token=NULL, dial_capable=false WHERE id=$1", [dev.id]);
      }
      cmd = await one(
        `UPDATE call_commands SET status='failed', reason=$1, updated_at=now() WHERE id=$2
         RETURNING id, device_id AS "deviceId", lead_id AS "leadId", number, contact_name AS "contactName", note, request_id AS "requestId", status, reason, expires_at AS "expiresAt", sent_at AS "sentAt", delivered_at AS "deliveredAt", dialing_at AS "dialingAt", created_at AS "createdAt"`,
        [push.reason || "Phone not reachable", cmd.id]
      );
    }

    await audit(req, "call.dial.request", "call_command", cmd.id, {
      deviceId: dev.id,
      status: cmd.status,
      number: maskPhone(normalized.e164),
    });

    res.status(201).json(cmd);
  })
);

r.get(
  "/dial",
  wrap(async (req, res) => {
    await lazyExpireCommands({ tenantId: req.user.tid });
    const isAdmin = ["admin", "sub_admin"].includes(req.user.role);
    const { limit: lim, offset: off } = paginate(req, 25, 100);
    const data = await rows(
      `SELECT c.id, c.device_id AS "deviceId", d.name AS "deviceName", c.lead_id AS "leadId",
       c.requested_by AS "requestedBy", u.full_name AS "requesterName",
       c.number, c.contact_name AS "contactName", c.status, c.reason,
       c.expires_at AS "expiresAt", c.sent_at AS "sentAt", c.delivered_at AS "deliveredAt", c.dialing_at AS "dialingAt", c.created_at AS "createdAt"
       FROM call_commands c
       JOIN mobile_devices d ON d.id=c.device_id
       JOIN users u ON u.id=c.requested_by
       WHERE c.tenant_id=$1 AND ($2::boolean OR c.requested_by=$3)
       ORDER BY c.created_at DESC LIMIT $4 OFFSET $5`,
      [req.user.tid, isAdmin, req.user.uid, lim, off]
    );
    const total = (
      await one(
        "SELECT count(*)::int n FROM call_commands WHERE tenant_id=$1 AND ($2::boolean OR requested_by=$3)",
        [req.user.tid, isAdmin, req.user.uid]
      )
    ).n;
    res.json({
      data: data.map((row) => ({
        ...row,
        number: isAdmin || row.requestedBy === req.user.uid ? row.number : maskPhone(row.number),
      })),
      total,
    });
  })
);

r.get(
  "/dial/:id",
  wrap(async (req, res) => {
    await lazyExpireCommands({ tenantId: req.user.tid, commandId: req.params.id });
    const isAdmin = ["admin", "sub_admin"].includes(req.user.role);
    const cmd = await one(
      `SELECT c.id, c.device_id AS "deviceId", d.name AS "deviceName", c.lead_id AS "leadId",
       c.requested_by AS "requestedBy", c.number, c.contact_name AS "contactName", c.note, c.request_id AS "requestId",
       c.status, c.reason, c.expires_at AS "expiresAt", c.sent_at AS "sentAt", c.delivered_at AS "deliveredAt", c.dialing_at AS "dialingAt", c.created_at AS "createdAt"
       FROM call_commands c
       JOIN mobile_devices d ON d.id=c.device_id
       WHERE c.id=$1 AND c.tenant_id=$2 AND ($3::boolean OR c.requested_by=$4)`,
      [req.params.id, req.user.tid, isAdmin, req.user.uid]
    );
    if (!cmd) throw bad("Dial command not found", 404);
    res.json(cmd);
  })
);

r.post(
  "/dial/:id/cancel",
  wrap(async (req, res) => {
    await lazyExpireCommands({ tenantId: req.user.tid, commandId: req.params.id });
    const isAdmin = ["admin", "sub_admin"].includes(req.user.role);
    const cmd = await one(
      "SELECT * FROM call_commands WHERE id=$1 AND tenant_id=$2 AND ($3::boolean OR requested_by=$4)",
      [req.params.id, req.user.tid, isAdmin, req.user.uid]
    );
    if (!cmd) throw bad("Dial command not found", 404);
    if (FINAL_STATES.has(cmd.status) || !["queued", "sent", "delivered"].includes(cmd.status)) {
      throw bad(`Cannot cancel command in state '${cmd.status}'`, 409);
    }
    const upd = await one(
      "UPDATE call_commands SET status='cancelled', reason='Cancelled by user', updated_at=now() WHERE id=$1 RETURNING id, status, reason",
      [cmd.id]
    );
    res.json(upd);
  })
);

function decodeCallCursor(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const p = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!p?.ts || !p?.id || !/^[0-9a-f-]{36}$/i.test(String(p.id))) return null;
    const d = new Date(p.ts);
    if (Number.isNaN(d.getTime())) return null;
    return { ts: d.toISOString(), id: String(p.id) };
  } catch {
    return null;
  }
}

r.get(
  "/",
  wrap(async (req, res) => {
    const [wBase, pBase] = f(req);
    const { limit: lim, offset: off } = paginate(req, 50, 200);
    const cursor = req.query.cursor ? decodeCallCursor(req.query.cursor) : null;
    if (req.query.cursor && !cursor) throw bad("Invalid cursor");

    const p = [...pBase];
    let w = wBase;
    if (cursor) {
      p.push(cursor.ts, cursor.id);
      w += ` AND (c.started_at, c.id) < ($${p.length - 1}::timestamptz, $${p.length}::uuid)`;
    }

    const limIdx = p.length + 1;
    const queryParams = cursor ? [...p, lim + 1] : [...p, lim + 1, off];
    const offClause = cursor ? "" : ` OFFSET $${limIdx + 1}`;
    const needTotal = !cursor || req.query.include_total === "1";

    const [raw, totalRow] = await Promise.all([
      rows(
        `SELECT c.id,c.direction,COALESCE(c.call_method,'exotel') call_method,c.from_number,c.to_number,c.outcome,c.duration_sec,c.started_at,
         (c.recording_url IS NOT NULL OR c.recording_key IS NOT NULL) has_recording,
         (c.transcript IS NOT NULL AND c.transcript<>'') has_transcript,
         c.transcript,c.translated_text,c.transcript_language,c.translated_language,c.transcript_turns,c.analysis_status,c.analysis,
         c.pipeline_stage,c.last_stage,c.pipeline_error,c.summary_json,c.insights_json,c.performance_json,c.token_usage,
         c.transcription_provider,c.transcription_model,c.translation_provider,c.translation_model,c.audio_format,c.language_hint,c.cost_estimate_usd,
         c.call_command_id, req_u.full_name AS dial_requested_by,
         l.id lead_id,l.name lead_name,u.full_name agent_name
         FROM exotel_call_logs c
         LEFT JOIN leads l ON l.id=c.lead_id
         LEFT JOIN users u ON u.id=c.agent_id
         LEFT JOIN call_commands cc ON cc.id=c.call_command_id
         LEFT JOIN users req_u ON req_u.id=cc.requested_by
         WHERE ${w} ORDER BY c.started_at DESC, c.id DESC LIMIT $${limIdx}${offClause}`,
        queryParams
      ),
      needTotal ? one(`SELECT count(*)::int n FROM exotel_call_logs c LEFT JOIN leads l ON l.id=c.lead_id WHERE ${wBase}`, pBase) : Promise.resolve(null),
    ]);

    const hasMore = raw.length > lim;
    const data = hasMore ? raw.slice(0, lim) : raw;
    const last = data.length ? data[data.length - 1] : null;
    const nextCursor =
      hasMore && last
        ? Buffer.from(JSON.stringify({ ts: new Date(last.started_at).toISOString(), id: last.id }), "utf8").toString("base64url")
        : null;

    res.json({
      data,
      total: totalRow ? totalRow.n : null,
      nextCursor,
      hasMore,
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
    } else {
      await invalidateTenantCache(req.user.tid);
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
      call_request_id,
      analyze = false,
    } = req.body || {};
    if (!phone && !lead_id) throw bad("phone or lead_id required");
    const lead = await resolveOrCreateLead(req.user.tid, { leadId: lead_id, phone, name, direction });
    const targetNo = normPhone(phone || lead?.phone || "");
    const me = await one("SELECT phone FROM users WHERE id=$1", [req.user.uid]);
    const agentNo = normPhone(me?.phone || "mobile-sim");
    const durSec = Math.max(0, Number(duration_sec) || 0);
    const analysisStatus = transcript ? "transcribed" : "none";
    const dialPol = { ...DEFAULT_DIAL_POLICY, ...(await getSetting(req.user.tid, "dial_policy", {})) };
    const matchedCmd = await matchCallCommandForRecording({
      tid: req.user.tid,
      phone: targetNo,
      callRequestId: call_request_id || null,
      windowMinutes: dialPol.recording_match_window_min,
    });

    const mob = await one(
      `INSERT INTO mobile_call_logs(tenant_id,agent_id,lead_id,number,direction,outcome,duration_sec,started_at,recording_key,recording_url,transcript,translated_text,notes,call_command_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz,now()),$9,$10,$11,$12,$13,$14) RETURNING id`,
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
        matchedCmd?.id || null,
      ]
    );

    const callRow = await one(
      `INSERT INTO exotel_call_logs(tenant_id,call_sid,lead_id,agent_id,call_method,direction,from_number,to_number,outcome,duration_sec,recording_key,recording_url,transcript,translated_text,country_group,started_at,analysis_status,call_command_id,raw)
       VALUES($1,$2,$3,$4,'android_sim',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15::timestamptz,now()),$16,$17,$18)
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
        matchedCmd?.id || null,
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
      await recomputeLeadScore(req.user.tid, lead.id);
    } else {
      await invalidateTenantCache(req.user.tid);
    }

    let queued = false;
    if (analyze && transcript) {
      queued = await enqueueJob("call-analysis", "analyze-mobile-call", {
        callId: callRow.id,
        tenantId: req.user.tid,
        transcript,
      });
    } else if (!transcript && (recording_key || recording_url)) {
      const autoCfg = await getSetting(req.user.tid, "automation", {});
      if (autoCfg.auto_transcribe_calls) {
        const qStt = await enqueueJob("call-analysis", "transcribe-call", { callId: callRow.id, tenantId: req.user.tid, autoTranscribe: true });
        if (!qStt) autoTranscribeAndScoreCall(req.user.tid, callRow.id, { score: true }).catch(() => {});
        queued = true;
      }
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

r.delete(
  "/:id/recording",
  wrap(async (req, res) => {
    const c = await one(
      "SELECT id, agent_id, recording_key, recording_url, raw FROM exotel_call_logs WHERE id=$1 AND tenant_id=$2",
      [req.params.id, req.user.tid]
    );
    if (!c) throw bad("Call not found", 404);
    if (!isManager(req.user) && c.agent_id !== req.user.uid) {
      throw bad("Not allowed to delete this call recording", 403);
    }
    if (!c.recording_key && !c.recording_url) {
      throw bad("No recording attached to this call", 404);
    }

    let deletedKey = null;
    if (c.recording_key && isR2Configured()) {
      await deleteR2Object(c.recording_key).catch(() => {});
      deletedKey = c.recording_key;
    }

    await q(
      "UPDATE exotel_call_logs SET recording_key=NULL, recording_url=NULL WHERE id=$1 AND tenant_id=$2",
      [c.id, req.user.tid]
    );
    if (c.recording_key) {
      await q(
        "UPDATE mobile_call_logs SET recording_key=NULL, recording_url=NULL WHERE tenant_id=$1 AND (recording_key=$2 OR id::text=$3)",
        [req.user.tid, c.recording_key, String(c.raw?.mobile_log_id || "")]
      ).catch(() => {});
    }

    await audit(req, "call.recording.delete", "call", c.id, { deletedKey: Boolean(deletedKey) });
    res.json({ ok: true, id: c.id, deleted_storage_object: Boolean(deletedKey) });
  })
);

r.delete(
  "/:id",
  wrap(async (req, res) => {
    const c = await one(
      "SELECT id, agent_id, recording_key, recording_url, raw FROM exotel_call_logs WHERE id=$1 AND tenant_id=$2",
      [req.params.id, req.user.tid]
    );
    if (!c) throw bad("Call not found", 404);
    if (!isManager(req.user) && c.agent_id !== req.user.uid) {
      throw bad("Not allowed to delete this call log", 403);
    }

    if (c.recording_key && isR2Configured()) {
      await deleteR2Object(c.recording_key).catch(() => {});
    }
    await q("DELETE FROM agent_call_performance WHERE call_id=$1 AND tenant_id=$2", [c.id, req.user.tid]).catch(() => {});
    if (c.raw?.mobile_log_id) {
      await q("DELETE FROM mobile_call_logs WHERE id=$1 AND tenant_id=$2", [c.raw.mobile_log_id, req.user.tid]).catch(() => {});
    }
    await q("DELETE FROM exotel_call_logs WHERE id=$1 AND tenant_id=$2", [c.id, req.user.tid]);

    await audit(req, "call.delete", "call", c.id, { had_recording: Boolean(c.recording_key || c.recording_url) });
    res.json({ ok: true, id: c.id });
  })
);

r.get(
  "/analysis/queue",
  wrap(async (req, res) => {
    const [a, b] = range(req);
    const data = await rows(
      `SELECT c.id,c.started_at,COALESCE(c.call_method,'exotel') call_method,c.analysis_status status,c.direction,c.outcome,c.duration_sec,
       (c.recording_url IS NOT NULL OR c.recording_key IS NOT NULL) has_recording,
       c.transcript,c.translated_text,c.transcript_language,c.translated_language,c.transcript_turns,
       c.pipeline_stage,c.last_stage,c.pipeline_error,c.summary_json,c.insights_json,c.performance_json,c.token_usage,
       l.id lead_id,l.name lead_name,l.phone,u.full_name agent_name,c.analysis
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

    const rawTurns = Array.isArray(c.transcript_turns) && c.transcript_turns.length ? c.transcript_turns : buildFallbackTurns(transcript || translated_text || "", []);
    const compactTranscript = formatCompactTranscript(rawTurns, translated_text || transcript);
    const customEnhancement = await resolvePromptEnhancement(req.user.tid, c);
    const call2 = await runCall2Analysis(req.user.tid, {
      callId: c.id,
      compactTranscript,
      customEnhancement,
      turns: rawTurns,
      rawTranscript: translated_text || transcript,
    });
    const a = normalizeScoreObj(buildCompatAnalysis(call2));
    await q(
      `UPDATE exotel_call_logs SET
         analysis=$1, summary_json=$2::jsonb, insights_json=$3::jsonb, performance_json=$4::jsonb,
         analysis_status='done', pipeline_stage='completed', last_stage='analysis',
         analyzed_at=now(), pipeline_error=NULL
       WHERE id=$5`,
      [a, JSON.stringify(call2.summary), JSON.stringify(call2.insights), JSON.stringify(call2.performance), c.id]
    );
    await q(
      "INSERT INTO agent_call_performance(tenant_id,agent_id,call_id,score,conversion_pct,sentiment,strengths,objections) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [req.user.tid, c.agent_id, c.id, a.score, a.conversion_pct, a.sentiment, JSON.stringify(a.strengths || []), JSON.stringify(a.objections || [])]
    );
    res.json(a);
  })
);

const clampScore = (v, fb = null) => {
  if (v === null || v === undefined) return fb;
  const n = Number(v);
  if (!Number.isFinite(n)) return fb;
  return Math.max(0, Math.min(100, Math.round(n)));
};

function normalizeScoreObj(raw = {}) {
  const professional = clampScore(raw.professional ?? raw.score, null);
  const happiness = clampScore(raw.happiness ?? raw.score, null);
  const service = clampScore(raw.service ?? raw.score, null);
  const nums = [professional, happiness, service].filter((x) => x !== null);
  const computedAvg = nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
  const score = raw.score !== undefined && raw.score !== null ? clampScore(raw.score, computedAvg) : computedAvg;
  return {
    ...raw,
    score,
    professional,
    happiness,
    service,
    conversion_pct: clampScore(raw.conversion_pct, score),
    sentiment: ["positive", "neutral", "negative"].includes(String(raw.sentiment || "").toLowerCase())
      ? String(raw.sentiment).toLowerCase()
      : "neutral",
    strengths: Array.isArray(raw.strengths) ? raw.strengths : [],
    objections: Array.isArray(raw.objections) ? raw.objections : [],
    summary: String(raw.summary || ""),
  };
}

/** Resolve org prompt enhancement in priority order: 1. Call templateId -> 2. User group templateId -> 3. Org default. */
async function resolvePromptEnhancement(tid, callRow) {
  const autoCfg = await getSetting(tid, "automation", {});
  const templates = autoCfg.prompt_templates || {};
  if (callRow?.prompt_template_id && templates[callRow.prompt_template_id]) {
    return String(templates[callRow.prompt_template_id]).slice(0, 4000);
  }
  if (callRow?.agent_id) {
    const u = await one("SELECT role, COALESCE(privileges,'{}'::jsonb) privileges FROM users WHERE id=$1 AND tenant_id=$2", [callRow.agent_id, tid]);
    const groupTid = u?.privileges?.prompt_template_id || autoCfg.group_template_ids?.[u?.role];
    if (groupTid && templates[groupTid]) return String(templates[groupTid]).slice(0, 4000);
  }
  return String(autoCfg.default_prompt_enhancement || "").slice(0, 4000);
}

function buildFallbackTurns(text = "", segments = []) {
  if (Array.isArray(segments) && segments.length) {
    return segments
      .map((s, idx) => ({
        speaker: idx % 2 === 0 ? "S1" : "S2",
        role: idx % 2 === 0 ? "agent" : "customer",
        text: String(s.text || "").trim(),
        start_sec: Math.round(Number(s.start_sec || 0) * 100) / 100,
        end_sec: Math.round(Number(s.end_sec || 0) * 100) / 100,
      }))
      .filter((t) => t.text);
  }
  return String(text || "")
    .split(/\n+|(?<=[.!?।])\s+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, idx) => ({
      speaker: idx % 2 === 0 ? "S1" : "S2",
      role: idx % 2 === 0 ? "agent" : "customer",
      text: line.replace(/^(?:Speaker\s*[12]|S[12])\s*:\s*/i, ""),
    }));
}

async function fetchAudioBufferForCall(tid, c) {
  let buffer;
  let filename = "call.m4a";
  if (c.recording_key && isR2Configured()) {
    const obj = await getR2ObjectStream(c.recording_key);
    if (!obj?.stream) throw Object.assign(bad("Recording object not found in storage", 404), { nonRetryable: true });
    filename = c.recording_key.split("/").pop() || filename;
    if (typeof obj.stream.transformToByteArray === "function") {
      buffer = Buffer.from(await obj.stream.transformToByteArray());
    } else {
      const chunks = [];
      for await (const ch of obj.stream) chunks.push(ch);
      buffer = Buffer.concat(chunks);
    }
  } else if (c.recording_url) {
    const x = await getIntegration(tid, "exotel");
    const u = await fetch(c.recording_url, {
      signal: AbortSignal.timeout(45_000),
      headers: x.api_key ? { Authorization: "Basic " + Buffer.from(`${x.api_key}:${x.api_token}`).toString("base64") } : {},
    });
    if (!u.ok) throw bad(`Failed to download call audio HTTP ${u.status}`, u.status >= 500 ? 502 : u.status);
    buffer = Buffer.from(await u.arrayBuffer());
  } else {
    throw Object.assign(bad("Object storage is not configured", 412), { nonRetryable: true });
  }
  return { buffer, filename };
}

/** Acquire per-call PostgreSQL advisory lock on a dedicated pool client to ensure single-flight idempotency. */
async function withCallProcessingLock(callId, fn, waitMs = 2000) {
  const client = await pool.connect();
  let locked = false;
  const deadline = Date.now() + Math.max(0, waitMs);
  try {
    while (true) {
      const rLock = await client.query("SELECT pg_try_advisory_lock(hashtext('call_stt:' || $1)) AS ok", [String(callId)]);
      locked = Boolean(rLock.rows[0]?.ok);
      if (locked || Date.now() >= deadline) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    return await fn(locked);
  } finally {
    if (locked) {
      await client.query("SELECT pg_advisory_unlock(hashtext('call_stt:' || $1))", [String(callId)]).catch(() => {});
    }
    client.release();
  }
}

/**
 * Idempotent 4-Stage Pipeline:
 * Stage 0: Ingest magic-byte + duration check + Short-call cost gate
 * Stage 1 & 2: FFmpeg FLAC DSP + Pluggable STT Call-1 verbatim transcription (persisted immediately)
 * Stage 3: Concurrent Call-2 merged JSON + Pluggable Translation
 * Stage 4: Token & per-call cost accounting, error scrubbing, and auto-retry scheduling
 */
export async function autoTranscribeAndScoreCall(tid, callId, { score = true, force = false, allowShort = false, language } = {}) {
  return withCallProcessingLock(callId, async (lockAcquired) => {
    const c = await one("SELECT * FROM exotel_call_logs WHERE id=$1 AND tenant_id=$2", [callId, tid]);
    if (!c) throw bad("Call not found", 404);

    if (!lockAcquired) {
      return {
        ok: true,
        id: c.id,
        alreadyProcessing: true,
        pipeline_stage: c.pipeline_stage,
        transcript: c.transcript || null,
        transcript_language: c.transcript_language || "Unknown",
      };
    }

    if (!c.transcript && !c.recording_key && !c.recording_url) {
      throw Object.assign(bad("No audio recording attached to this call", 400), { nonRetryable: true });
    }

    const [autoCfg, policy] = await Promise.all([getSetting(tid, "automation", {}), resolveAudioPolicy(tid)]);
    const chosenLang = language || c.language_hint || autoCfg.default_call_language || "auto";
    const minDurationSec = Math.max(0, Number(autoCfg.min_ai_duration_sec ?? policy.min_duration_sec ?? process.env.MIN_AI_DURATION_SEC ?? 10));
    const defaultTranslationLang = String(autoCfg.default_translation_language || "").trim();
    const deleteAudioOnSuccess = process.env.DELETE_AUDIO_ON_SUCCESS === "true";

    // Idempotency short-circuit when requested stages already exist
    if (
      !force &&
      c.transcript &&
      (c.pipeline_stage === "completed" || !score) &&
      (!score || (c.summary_json && c.performance_json && c.analysis_status === "done"))
    ) {
      return {
        ok: true,
        cached: true,
        id: c.id,
        provider: c.transcription_provider || "cached",
        model: c.transcription_model || null,
        transcript: c.transcript,
        transcript_language: c.transcript_language || "Unknown",
        transcript_turns: Array.isArray(c.transcript_turns) ? c.transcript_turns : [],
        translated_text: c.translated_text || null,
        translated_language: c.translated_language || null,
        summary_json: c.summary_json || null,
        insights_json: c.insights_json || null,
        performance_json: c.performance_json || null,
        analysis: c.analysis || null,
      };
    }

    await q(
      "UPDATE exotel_call_logs SET pipeline_stage='processing', pipeline_error=NULL, language_hint=COALESCE($1, language_hint) WHERE id=$2 AND tenant_id=$3",
      [chosenLang !== "auto" ? chosenLang : null, c.id, tid]
    );

    let tokenAcc = { ...(c.token_usage || {}), promptTokens: Number(c.token_usage?.promptTokens || 0), outputTokens: Number(c.token_usage?.outputTokens || 0) };
    let transcriptText = force ? "" : c.transcript || "";
    let detectedLang = force ? "Unknown" : c.transcript_language || "Unknown";
    let detectedIso = normalizeIsoLang(detectedLang);
    let turns = force ? [] : Array.isArray(c.transcript_turns) ? c.transcript_turns : [];
    let translatedText = force ? null : c.translated_text || null;
    let translatedLang = force ? null : c.translated_language || null;
    let provider = force ? null : c.transcription_provider || "cached";
    let sttModel = force ? null : c.transcription_model || null;
    let trProvider = force ? null : c.translation_provider || null;
    let trModel = force ? null : c.translation_model || null;
    let audioFormat = force ? null : c.audio_format || null;
    let totalCostUsd = force ? 0 : Number(c.cost_estimate_usd || 0);

    try {
      // Stage 0 + 1 + 2: Strictly skip STT when a non-empty transcript already exists and force !== true (idempotent!)
      if (!transcriptText) {
        const skipShortCall = async (durSecVal) => {
          await recordUsageEvent(tid, {
            callId: c.id,
            operation: "transcribe",
            provider: "skip_gate",
            model: "short_call_guard",
            audioSeconds: 0,
            costEstimateUsd: 0,
            status: "skipped",
            errorCode: "skipped_short",
            languageHint: chosenLang,
          });
          await q(
            `UPDATE exotel_call_logs SET
               pipeline_stage='completed', last_stage='skipped_short', analysis_status='skipped_short',
               next_retry_at=NULL, retry_exhausted=false, pipeline_error=NULL
             WHERE id=$1 AND tenant_id=$2`,
            [c.id, tid]
          );
          if (deleteAudioOnSuccess && c.recording_key && isR2Configured()) {
            await deleteR2Object(c.recording_key).catch(() => {});
            await q("UPDATE exotel_call_logs SET recording_key=NULL, recording_url=NULL WHERE id=$1", [c.id]).catch(() => {});
          }
          return {
            ok: true,
            skipped: true,
            lastStage: "skipped_short",
            reason: `Call duration (${durSecVal}s) below MIN_AI_DURATION_SEC (${minDurationSec}s)`,
            id: c.id,
          };
        };

        const dbDur = Number(c.duration_sec || 0);
        if (!allowShort && dbDur > 0 && dbDur < minDurationSec) {
          return await skipShortCall(dbDur);
        }

        const { buffer, filename } = await fetchAudioBufferForCall(tid, c);
        const validated = await validateIngestAudio(buffer, { hintedDurationSec: dbDur });
        const effectiveDuration = validated.durationSec || dbDur;
        audioFormat = validated.ext;

        if (effectiveDuration > 0 && Math.round(effectiveDuration) !== dbDur) {
          await q("UPDATE exotel_call_logs SET duration_sec=GREATEST(COALESCE(duration_sec,0), $1) WHERE id=$2", [
            Math.round(effectiveDuration),
            c.id,
          ]).catch(() => {});
        }

        // Stage 0.4: Short-Call Skip Gate after metadata duration parse (0 AI tokens)
        if (!allowShort && effectiveDuration > 0 && effectiveDuration < minDurationSec) {
          return await skipShortCall(effectiveDuration);
        }

        const stt = await transcribeAudio(tid, {
          callId: c.id,
          buffer,
          filename,
          mimeType: validated.mimeType,
          ext: validated.ext,
          durationSec: effectiveDuration,
          language: chosenLang,
        });
        transcriptText = stt.text;
        detectedIso = stt.isoLanguage || normalizeIsoLang(stt.language);
        detectedLang = stt.language || langLabelFromIso(detectedIso);
        turns = Array.isArray(stt.turns) && stt.turns.length ? stt.turns : [];
        const segments = stt.segments || [];
        provider = stt.provider;
        sttModel = stt.model || null;
        audioFormat = stt.audioFormat || validated.ext;
        totalCostUsd += Number(stt.costEstimateUsd || 0);

        if (stt.tokens) {
          tokenAcc.promptTokens += Number(stt.tokens.promptTokens || 0);
          tokenAcc.outputTokens += Number(stt.tokens.outputTokens || 0);
          tokenAcc.call1Tokens = stt.tokens;
        }

        // Diarize raw Whisper segments into S1/S2 turns ONLY if provider didn't already supply turns
        if (!turns.length && transcriptText) {
          try {
            const segHint = segments.length ? JSON.stringify(segments) : transcriptText;
            const diarized = await ai(
              tid,
              [
                {
                  role: "system",
                  content:
                    'Split this phone call transcript into alternating "S1" and "S2" conversational turns WITHOUT translating, omitting, summarizing, or changing a single word or script. Keep every word verbatim in the original script/language and preserve start_sec/end_sec if provided. Return strict JSON: {"turns":[{"speaker":"S1"|"S2","role":"agent"|"customer","text":string,"start_sec":number,"end_sec":number}]}',
                },
                { role: "user", content: segHint },
              ],
              { json: true, max: 4096, tier: "default" }
            );
            const dp = JSON.parse(diarized);
            const candidateTurns = Array.isArray(dp.turns) ? dp.turns.filter((t) => t?.text) : [];
            const origLen = transcriptText.replace(/\s+/g, "").length;
            const diarizedLen = candidateTurns.map((t) => String(t.text || "")).join("").replace(/\s+/g, "").length;
            if (candidateTurns.length && diarizedLen >= origLen * 0.85) {
              turns = candidateTurns;
            }
          } catch {
            // Fall back to full lossless segments below
          }
        }
        if (!turns.length) turns = buildFallbackTurns(transcriptText, segments);

        // Persist Call-1 Transcript immediately before Call 2
        await q(
          `UPDATE exotel_call_logs SET
             transcript=$1, transcript_language=$2, transcript_turns=$3::jsonb,
             transcription_provider=$4, transcription_model=$5, audio_format=$6,
             cost_estimate_usd=$7,
             translated_text=CASE WHEN $8 THEN NULL ELSE translated_text END,
             translated_language=CASE WHEN $8 THEN NULL ELSE translated_language END,
             pipeline_stage='transcription_completed', last_stage='transcription',
             analysis_status=CASE WHEN analysis_status IN ('none','failed','skipped_short') THEN 'transcribed' ELSE analysis_status END,
             token_usage=$9::jsonb
           WHERE id=$10 AND tenant_id=$11`,
          [
            transcriptText,
            detectedLang,
            JSON.stringify(turns),
            provider,
            sttModel,
            audioFormat,
            totalCostUsd,
            Boolean(force),
            JSON.stringify(tokenAcc),
            c.id,
            tid,
          ]
        );
      } else if (!turns.length) {
        turns = buildFallbackTurns(transcriptText, []);
      }

      // Stage 3: Concurrent Call-2 Merged Analysis (text-only) + Optional Translation
      const compactTranscript = formatCompactTranscript(turns, transcriptText);
      const needsAnalysis = Boolean(score && transcriptText && (force || !c.summary_json || !c.performance_json || c.analysis_status !== "done"));
      const targetIso = defaultTranslationLang ? normalizeIsoLang(defaultTranslationLang) : "";
      const needsTranslation = Boolean(
        defaultTranslationLang &&
          (detectedIso === "unknown" || targetIso !== detectedIso) &&
          turns.length &&
          (force || !translatedText)
      );

      const customEnhancement = needsAnalysis ? await resolvePromptEnhancement(tid, c) : "";

      const [call2Result, translationResult] = await Promise.all([
        needsAnalysis ? runCall2Analysis(tid, { callId: c.id, compactTranscript, customEnhancement, turns, rawTranscript: transcriptText }) : Promise.resolve(null),
        needsTranslation ? translateSegmentsBatch(tid, turns, defaultTranslationLang, { callId: c.id }) : Promise.resolve(null),
      ]);

      if (translationResult) {
        turns = translationResult.translatedTurns;
        translatedText = translationResult.translatedText;
        translatedLang = defaultTranslationLang;
        trProvider = translationResult.provider || null;
        trModel = translationResult.model || null;
        totalCostUsd += Number(translationResult.costEstimateUsd || 0);
        tokenAcc.promptTokens += Number(translationResult.tokens.promptTokens || 0);
        tokenAcc.outputTokens += Number(translationResult.tokens.outputTokens || 0);
      }

      let analysis = c.analysis || null;
      let summaryJson = c.summary_json || null;
      let insightsJson = c.insights_json || null;
      let performanceJson = c.performance_json || null;

      if (call2Result) {
        summaryJson = call2Result.summary;
        insightsJson = call2Result.insights;
        performanceJson = call2Result.performance;
        analysis = normalizeScoreObj(buildCompatAnalysis(call2Result));
        totalCostUsd += Number(call2Result.costEstimateUsd || 0);
        tokenAcc.promptTokens += Number(call2Result.tokens.promptTokens || 0);
        tokenAcc.outputTokens += Number(call2Result.tokens.outputTokens || 0);
        tokenAcc.call2Tokens = call2Result.tokens;
      }

      const finalLastStage = call2Result ? "analysis" : translationResult ? "translation" : "transcription";
      const finalAnalysisStatus = call2Result ? "done" : c.analysis_status === "done" ? "done" : "transcribed";

      await q(
        `UPDATE exotel_call_logs SET
           transcript_turns=$1::jsonb,
           translated_text=$2,
           translated_language=$3,
           translation_provider=COALESCE($4, translation_provider),
           translation_model=COALESCE($5, translation_model),
           cost_estimate_usd=$6,
           analysis=$7,
           summary_json=$8::jsonb,
           insights_json=$9::jsonb,
           performance_json=$10::jsonb,
           analysis_status=$11,
           analyzed_at=CASE WHEN $12 THEN now() ELSE analyzed_at END,
           pipeline_stage='completed',
           last_stage=$13,
           next_retry_at=NULL,
           retry_exhausted=false,
           pipeline_error=NULL,
           token_usage=$14::jsonb
         WHERE id=$15 AND tenant_id=$16`,
        [
          JSON.stringify(turns),
          translatedText,
          translatedLang,
          trProvider,
          trModel,
          Math.round(totalCostUsd * 1_000_000) / 1_000_000,
          analysis,
          summaryJson ? JSON.stringify(summaryJson) : null,
          insightsJson ? JSON.stringify(insightsJson) : null,
          performanceJson ? JSON.stringify(performanceJson) : null,
          finalAnalysisStatus,
          Boolean(call2Result),
          finalLastStage,
          JSON.stringify(tokenAcc),
          c.id,
          tid,
        ]
      );

      if (call2Result && analysis) {
        await q(
          "INSERT INTO agent_call_performance(tenant_id,agent_id,call_id,score,conversion_pct,sentiment,strengths,objections) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            c.tenant_id || tid,
            c.agent_id,
            c.id,
            analysis.score,
            analysis.conversion_pct,
            analysis.sentiment,
            JSON.stringify(analysis.strengths || []),
            JSON.stringify(analysis.objections || []),
          ]
        );
      }

      if (deleteAudioOnSuccess && c.recording_key && isR2Configured()) {
        await deleteR2Object(c.recording_key).catch(() => {});
        await q("UPDATE exotel_call_logs SET recording_key=NULL, recording_url=NULL WHERE id=$1", [c.id]).catch(() => {});
      }

      return {
        ok: true,
        id: c.id,
        provider,
        model: sttModel,
        translation_provider: trProvider,
        audio_format: audioFormat,
        cost_estimate_usd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
        pipeline_stage: "completed",
        last_stage: finalLastStage,
        transcript: transcriptText,
        transcript_language: detectedLang,
        transcript_turns: turns,
        translated_text: translatedText,
        translated_language: translatedLang,
        summary_json: summaryJson,
        insights_json: insightsJson,
        performance_json: performanceJson,
        token_usage: tokenAcc,
        analysis,
      };
    } catch (err) {
      const cleanMsg = scrubSecrets(err?.message || "Pipeline failed");
      const transient = isTransientError(err);
      const autoRetryMax = Math.max(1, Number(process.env.AUTO_RETRY_MAX ?? 5));
      const autoRetryIntervalSec = Math.max(10, Number(process.env.AUTO_RETRY_INTERVAL_SEC ?? 300));
      const nextCount = Number(c.retry_count || 0) + 1;
      const exhausted = !transient || nextCount >= autoRetryMax;

      await q(
        `UPDATE exotel_call_logs SET
           pipeline_stage='failed',
           analysis_status=CASE WHEN analysis_status IN ('none','queued') THEN 'failed' ELSE analysis_status END,
           retry_count=$1,
           retry_exhausted=$2,
           next_retry_at=CASE WHEN $2 THEN NULL ELSE now() + ($3 || ' seconds')::interval END,
           pipeline_error=$4
         WHERE id=$5 AND tenant_id=$6`,
        [nextCount, exhausted, String(autoRetryIntervalSec), cleanMsg, c.id, tid]
      ).catch(() => {});

      if (exhausted && transient) {
        const admins = await rows("SELECT id FROM users WHERE tenant_id=$1 AND is_active AND role IN ('admin','sub_admin')", [tid]).catch(() => []);
        for (const adm of admins) {
          await q(
            "INSERT INTO notifications(tenant_id,user_id,title,body,link) VALUES($1,$2,$3,$4,'/reports?tab=call-analysis')",
            [tid, adm.id, "Call transcription retries exhausted", `Call ${c.id.slice(0, 8)} failed after ${nextCount} attempts: ${cleanMsg.slice(0, 140)}`]
          ).catch(() => {});
        }
      }

      throw Object.assign(new Error(cleanMsg), { status: err?.status || 502 });
    }
  });
}

r.post(
  "/:id/transcribe",
  wrap(async (req, res) => {
    const resObj = await autoTranscribeAndScoreCall(req.user.tid, req.params.id, {
      score: req.body?.score !== false,
      force: req.body?.force === true,
      allowShort: req.body?.force === true || req.body?.allowShort === true,
      language: req.body?.language,
    });
    res.json(resObj);
  })
);

r.post(
  "/:id/translate",
  wrap(async (req, res) => {
    const c = await one("SELECT * FROM exotel_call_logs WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]);
    if (!c) throw bad("Call not found", 404);
    if (!c.transcript && !(Array.isArray(c.transcript_turns) && c.transcript_turns.length)) {
      throw bad("Transcribe this call first before translating", 400);
    }
    const targetLanguage = String(req.body?.targetLanguage || "English").trim().slice(0, 40) || "English";
    const sourceTurns =
      Array.isArray(c.transcript_turns) && c.transcript_turns.length ? c.transcript_turns : buildFallbackTurns(c.transcript, []);

    const tr = await translateSegmentsBatch(req.user.tid, sourceTurns, targetLanguage, { callId: c.id });
    await q(
      `UPDATE exotel_call_logs SET
         translated_text=$1,
         translated_language=$2,
         transcript_turns=$3::jsonb,
         translation_provider=$4,
         translation_model=$5,
         cost_estimate_usd=COALESCE(cost_estimate_usd, 0) + $6
       WHERE id=$7 AND tenant_id=$8`,
      [
        tr.translatedText,
        targetLanguage,
        JSON.stringify(tr.translatedTurns),
        tr.provider || null,
        tr.model || null,
        Number(tr.costEstimateUsd || 0),
        c.id,
        req.user.tid,
      ]
    );
    res.json({
      ok: true,
      id: c.id,
      provider: tr.provider,
      model: tr.model,
      cost_estimate_usd: tr.costEstimateUsd || 0,
      transcript_language: c.transcript_language || "Unknown",
      translated_language: targetLanguage,
      translated_text: tr.translatedText,
      transcript_turns: tr.translatedTurns,
    });
  })
);

export default r;
