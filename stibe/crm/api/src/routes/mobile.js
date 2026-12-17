import { Router } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { q, one, rows, wrap, bad, getSetting, normPhone, logActivity } from "../util.js";
import { invalidateTenantCache } from "../redis.js";
import { sendDialPush } from "../integrations/pushService.js";
import {
  DEFAULT_DIAL_POLICY,
  AckSchema,
  FcmTokenSchema,
  MobileSyncInitSchema,
  maskPhone,
} from "../dialPolicy.js";
import { countryGroup } from "../integrations/exotel.js";
import { isR2Configured, createUploadPresignedUrl } from "../storage.js";
import { recomputeLeadScore } from "../scoring.js";
import { enqueueJob } from "../redis.js";

const r = Router();

export const FINAL_STATES = new Set(["dialing", "declined", "failed", "expired", "cancelled"]);
export const NON_FINAL_STATES = new Set(["queued", "sent", "delivered"]);

export function hashDeviceToken(raw) {
  return crypto.createHash("sha256").update(String(raw || "")).digest("hex");
}

export async function lazyExpireCommands({ tenantId, deviceId, commandId } = {}) {
  const cond = ["status IN ('queued','sent','delivered')", "expires_at < now()"];
  const params = [];
  if (tenantId) {
    params.push(tenantId);
    cond.push(`tenant_id=$${params.length}`);
  }
  if (deviceId) {
    params.push(deviceId);
    cond.push(`device_id=$${params.length}`);
  }
  if (commandId) {
    params.push(commandId);
    cond.push(`id=$${params.length}`);
  }
  await q(
    `UPDATE call_commands SET status='expired', reason=COALESCE(reason,'Timed out after 60s'), updated_at=now() WHERE ${cond.join(" AND ")}`,
    params
  );
}

export async function matchCallCommandForRecording({
  tid,
  deviceId = null,
  phone,
  callRequestId = null,
  windowMinutes = 30,
}) {
  if (callRequestId) {
    const byReq = await one(
      "SELECT id, requested_by FROM call_commands WHERE tenant_id=$1 AND (request_id=$2 OR id::text=$2) LIMIT 1",
      [tid, callRequestId]
    );
    if (byReq) return byReq;
  }
  const clean = normPhone(phone);
  const tail = clean.replace(/\D/g, "").slice(-10);
  if (!tail) return null;
  const params = [tid, tail, Math.max(1, Number(windowMinutes) || 30)];
  let devFilter = "";
  if (deviceId) {
    params.push(deviceId);
    devFilter = ` AND c.device_id=$${params.length}`;
  }
  return one(
    `SELECT c.id, c.requested_by FROM call_commands c
     WHERE c.tenant_id=$1
       AND c.is_test=false
       AND c.status='dialing'
       AND right(regexp_replace(c.number,'\\D','','g'),10)=$2
       AND COALESCE(c.dialing_at, c.created_at) >= now() - ($3 || ' minutes')::interval
       AND NOT EXISTS (SELECT 1 FROM exotel_call_logs e WHERE e.call_command_id=c.id)
       ${devFilter}
     ORDER BY COALESCE(c.dialing_at, c.created_at) DESC LIMIT 1`,
    params
  );
}

export async function requireDevice(req, res, next) {
  try {
    const h = req.headers.authorization || "";
    if (!h.startsWith("Device ")) return res.status(401).json({ error: "Device authorization required" });
    const token = h.slice(7).trim();
    if (!token) return res.status(401).json({ error: "Device authorization required" });
    const d = await one(
      "SELECT id, tenant_id, user_id, name, sim_number, dial_capable, revoked, last_seen_at FROM mobile_devices WHERE device_token_hash=$1",
      [hashDeviceToken(token)]
    );
    if (!d || d.revoked) return res.status(401).json({ error: "Device revoked or invalid" });
    req.device = d;
    q("UPDATE mobile_devices SET last_seen_at=now() WHERE id=$1", [d.id]).catch(() => {});
    next();
  } catch (e) {
    next(e);
  }
}

// Convenience endpoint so Android client can pair itself with CRM email+password
const MobileLoginSchema = z.strictObject({
  email: z.string().email(),
  password: z.string().min(1),
  deviceName: z.string().trim().min(2).max(80).optional(),
  simNumber: z.string().trim().max(32).optional().nullable(),
});

const mobileLoginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: Number(process.env.AUTH_RATE_LIMIT || 40),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts, try again later." },
});

r.post(
  "/auth/login",
  mobileLoginLimiter,
  wrap(async (req, res) => {
    const parsed = MobileLoginSchema.safeParse(req.body || {});
    if (!parsed.success) throw bad("Invalid login payload");
    const { email, password, deviceName, simNumber } = parsed.data;
    const u = await one(
      "SELECT u.*, t.status tstatus FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE lower(u.email)=lower($1) AND u.is_active ORDER BY u.created_at LIMIT 1",
      [email]
    );
    if (!u || !(await bcrypt.compare(password, u.password_hash))) throw bad("Invalid email or password", 401);
    if (u.tstatus !== "active") throw bad("Workspace is not active", 403);
    const sim = simNumber ? normPhone(simNumber) || null : null;
    const rawToken = crypto.randomBytes(32).toString("hex");
    const dev = await one(
      `INSERT INTO mobile_devices(tenant_id,user_id,name,sim_number,device_token_hash)
       VALUES($1,$2,$3,$4,$5) RETURNING id, name, sim_number AS "simNumber", dial_capable, created_at`,
      [u.tenant_id, u.id, deviceName || `${u.full_name} Phone`, sim, hashDeviceToken(rawToken)]
    );
    res.status(201).json({ deviceToken: rawToken, device: dev, user: { id: u.id, name: u.full_name, role: u.role } });
  })
);

r.use(requireDevice);

// 1. Register / rotate FCM token
r.put(
  "/fcm-token",
  wrap(async (req, res) => {
    const parsed = FcmTokenSchema.safeParse(req.body || {});
    if (!parsed.success) throw bad("Valid FCM token required");
    const sim = parsed.data.simNumber ? normPhone(parsed.data.simNumber) || null : null;
    await q(
      "UPDATE mobile_devices SET fcm_token=$1, fcm_token_updated_at=now(), dial_capable=true, sim_number=COALESCE($4,sim_number), last_seen_at=now() WHERE id=$2 AND tenant_id=$3",
      [parsed.data.token, req.device.id, req.device.tenant_id, sim]
    );
    res.json({ registered: true });
  })
);

const testCommandLimiter = rateLimit({
  windowMs: 3600_000,
  max: 3,
  keyGenerator: (req) => "testcmd:" + (req.device?.id || "anon"),
  skipFailedRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Test command limit exceeded (max 3/hour per device)." },
});

function formatDevicePolicy(raw = {}) {
  const policy = { ...DEFAULT_DIAL_POLICY, ...raw };
  return {
    mode: policy.mode,
    maxPerDay: policy.max_per_day_device,
    allowedCountries: policy.allowed_countries,
    blockedPrefixes: policy.blocked_prefixes,
    minGapSeconds: policy.min_gap_seconds,
  };
}

// 2. Device identity & capabilities (never exposes fcm_token)
r.get(
  "/me",
  wrap(async (req, res) => {
    const rawPolicy = await getSetting(req.device.tenant_id, "dial_policy", {});
    const policy = { ...DEFAULT_DIAL_POLICY, ...rawPolicy };
    res.json({
      id: req.device.id,
      name: req.device.name,
      simNumber: req.device.sim_number || null,
      tenantId: req.device.tenant_id,
      userId: req.device.user_id,
      dialEnabled: Boolean(policy.enabled),
      capabilities: {
        dial: Boolean(req.device.dial_capable),
        callRequestId: true,
      },
      policy: formatDevicePolicy(rawPolicy),
      serverTime: new Date().toISOString(),
    });
  })
);

// 2b. Create a non-dialable test push command (3/hour per device, empty body)
r.post(
  "/commands/test",
  testCommandLimiter,
  wrap(async (req, res) => {
    const bodyObj = req.body && typeof req.body === "object" ? req.body : {};
    const parsed = z.strictObject({}).safeParse(bodyObj);
    if (!parsed.success) throw bad("Empty body required");

    const dev = await one(
      "SELECT id, fcm_token, dial_capable FROM mobile_devices WHERE id=$1 AND tenant_id=$2 AND revoked=false",
      [req.device.id, req.device.tenant_id]
    );
    if (!dev?.fcm_token) {
      throw bad("Register an FCM token first before sending a test push", 400);
    }

    let cmd = await one(
      `INSERT INTO call_commands(tenant_id,requested_by,device_id,number,request_id,is_test,status,expires_at)
       VALUES($1,$2,$3,NULL,$4,true,'queued',now() + interval '60 seconds')
       RETURNING id, is_test AS "isTest", status, reason, expires_at AS "expiresAt", sent_at AS "sentAt", created_at AS "createdAt"`,
      [req.device.tenant_id, req.device.user_id, dev.id, `test_${crypto.randomUUID()}`]
    );

    const push = await sendDialPush({ commandId: cmd.id, fcmToken: dev.fcm_token });
    if (push.ok) {
      cmd = await one(
        `UPDATE call_commands SET status='sent', sent_at=now(), push_message_id=$1, updated_at=now() WHERE id=$2
         RETURNING id, is_test AS "isTest", status, reason, expires_at AS "expiresAt", sent_at AS "sentAt", created_at AS "createdAt"`,
        [push.messageId || null, cmd.id]
      );
    } else {
      if (push.unregistered) {
        await q("UPDATE mobile_devices SET fcm_token=NULL, dial_capable=false WHERE id=$1", [dev.id]);
      }
      cmd = await one(
        `UPDATE call_commands SET status='failed', reason=$1, updated_at=now() WHERE id=$2
         RETURNING id, is_test AS "isTest", status, reason, expires_at AS "expiresAt", sent_at AS "sentAt", created_at AS "createdAt"`,
        [push.reason || "Phone not reachable", cmd.id]
      );
    }

    res.status(201).json(cmd);
  })
);

async function isKnownNumberInTenant(tenantId, rawNumber, isTest = false) {
  if (isTest || !rawNumber) return false;
  const normalized = normPhone(rawNumber);
  const digits = normalized.replace(/\D/g, "");
  if (!digits) return false;
  const r = await one(
    `SELECT (
       EXISTS (
         SELECT 1 FROM leads
         WHERE tenant_id=$1 AND deleted_at IS NULL AND phone IS NOT NULL
           AND (
             phone=$2
             OR (length($3)>=10 AND length(regexp_replace(phone,'\\D','','g'))>=10 AND right(regexp_replace(phone,'\\D','','g'),10)=right($3,10))
             OR (length($3)<10 AND regexp_replace(phone,'\\D','','g')=$3)
           )
       )
       OR EXISTS (
         SELECT 1 FROM contacts
         WHERE tenant_id=$1
           AND (
             (phone IS NOT NULL AND (phone=$2 OR (length($3)>=10 AND length(regexp_replace(phone,'\\D','','g'))>=10 AND right(regexp_replace(phone,'\\D','','g'),10)=right($3,10)) OR (length($3)<10 AND regexp_replace(phone,'\\D','','g')=$3)))
             OR
             (whatsapp IS NOT NULL AND (whatsapp=$2 OR (length($3)>=10 AND length(regexp_replace(whatsapp,'\\D','','g'))>=10 AND right(regexp_replace(whatsapp,'\\D','','g'),10)=right($3,10)) OR (length($3)<10 AND regexp_replace(whatsapp,'\\D','','g')=$3)))
           )
       )
       OR EXISTS (
         SELECT 1 FROM exotel_call_logs
         WHERE tenant_id=$1
           AND (
             (to_number IS NOT NULL AND (to_number=$2 OR (length($3)>=10 AND length(regexp_replace(to_number,'\\D','','g'))>=10 AND right(regexp_replace(to_number,'\\D','','g'),10)=right($3,10)) OR (length($3)<10 AND regexp_replace(to_number,'\\D','','g')=$3)))
             OR
             (from_number IS NOT NULL AND (from_number=$2 OR (length($3)>=10 AND length(regexp_replace(from_number,'\\D','','g'))>=10 AND right(regexp_replace(from_number,'\\D','','g'),10)=right($3,10)) OR (length($3)<10 AND regexp_replace(from_number,'\\D','','g')=$3)))
           )
       )
       OR EXISTS (
         SELECT 1 FROM mobile_call_logs
         WHERE tenant_id=$1 AND number IS NOT NULL
           AND (
             number=$2
             OR (length($3)>=10 AND length(regexp_replace(number,'\\D','','g'))>=10 AND right(regexp_replace(number,'\\D','','g'),10)=right($3,10))
             OR (length($3)<10 AND regexp_replace(number,'\\D','','g')=$3)
           )
       )
     ) AS known`,
    [tenantId, normalized, digits]
  );
  return Boolean(r?.known);
}

async function getKnownNumbersSet(tenantId, items) {
  const norms = [];
  const tails = [];
  const seen = new Set();
  for (const item of items) {
    if (item.isTest || !item.number) continue;
    const normalized = normPhone(item.number);
    const digits = normalized.replace(/\D/g, "");
    if (!digits) continue;
    const tail = digits.length >= 10 ? digits.slice(-10) : digits;
    if (!seen.has(tail)) {
      seen.add(tail);
      norms.push(normalized);
      tails.push(tail);
    }
  }
  const known = new Set();
  if (!tails.length) return known;
  const matched = await rows(
    `SELECT num FROM (
       SELECT phone AS num FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND phone IS NOT NULL
       UNION ALL
       SELECT phone AS num FROM contacts WHERE tenant_id=$1 AND phone IS NOT NULL
       UNION ALL
       SELECT whatsapp AS num FROM contacts WHERE tenant_id=$1 AND whatsapp IS NOT NULL
       UNION ALL
       SELECT to_number AS num FROM exotel_call_logs WHERE tenant_id=$1 AND to_number IS NOT NULL
       UNION ALL
       SELECT from_number AS num FROM exotel_call_logs WHERE tenant_id=$1 AND from_number IS NOT NULL
       UNION ALL
       SELECT number AS num FROM mobile_call_logs WHERE tenant_id=$1 AND number IS NOT NULL
     ) s
     WHERE s.num = ANY($2::text[])
        OR right(regexp_replace(s.num, '\\D', '', 'g'), 10) = ANY($3::text[])
        OR regexp_replace(s.num, '\\D', '', 'g') = ANY($3::text[])`,
    [tenantId, norms, tails]
  );
  for (const row of matched) {
    const d = String(row.num || "").replace(/\D/g, "");
    if (!d) continue;
    known.add(d.length >= 10 ? d.slice(-10) : d);
  }
  return known;
}

// 3. Pending unexpired 'sent' commands for this device (fallback polling when FCM unavailable)
r.get(
  "/commands/pending",
  wrap(async (req, res) => {
    await lazyExpireCommands({ tenantId: req.device.tenant_id, deviceId: req.device.id });
    const list = await rows(
      `SELECT c.id, c.number, c.is_test AS "isTest", c.contact_name AS "contactName", c.note, c.status, c.expires_at AS "expiresAt", c.created_at AS "createdAt",
       u.full_name AS requester_name
       FROM call_commands c
       JOIN users u ON u.id=c.requested_by
       WHERE c.tenant_id=$1 AND c.device_id=$2 AND c.status='sent' AND c.expires_at > now()
       ORDER BY c.created_at DESC LIMIT 20`,
      [req.device.tenant_id, req.device.id]
    );
    const knownSet = await getKnownNumbersSet(req.device.tenant_id, list);
    res.json(
      list.map((c) => {
        const d = normPhone(c.number || "").replace(/\D/g, "");
        const tail = d.length >= 10 ? d.slice(-10) : d;
        return {
          id: c.id,
          ...(c.isTest ? {} : { number: c.number }),
          isTest: Boolean(c.isTest),
          isKnownNumber: !c.isTest && Boolean(tail && knownSet.has(tail)),
          contactName: c.contactName,
          note: c.note,
          status: c.status,
          expiresAt: c.expiresAt,
          requestedBy: { name: c.requester_name },
        };
      })
    );
  })
);

// 4. Fetch full dial command details securely over HTTPS (authenticated device only)
r.get(
  "/commands/:id",
  wrap(async (req, res) => {
    await lazyExpireCommands({ tenantId: req.device.tenant_id, deviceId: req.device.id, commandId: req.params.id });
    const c = await one(
      `SELECT c.*, u.full_name AS requester_name
       FROM call_commands c
       JOIN users u ON u.id=c.requested_by
       WHERE c.id=$1 AND c.device_id=$2 AND c.tenant_id=$3`,
      [req.params.id, req.device.id, req.device.tenant_id]
    );
    if (!c) throw bad("Command not found", 404);
    const [rawPolicy, isKnownNumber] = await Promise.all([
      getSetting(req.device.tenant_id, "dial_policy", {}),
      isKnownNumberInTenant(req.device.tenant_id, c.number, Boolean(c.is_test)),
    ]);
    res.json({
      id: c.id,
      ...(c.is_test ? {} : { number: c.number }),
      isTest: Boolean(c.is_test),
      isKnownNumber,
      contactName: c.contact_name || undefined,
      note: c.note || undefined,
      requestedBy: { name: c.requester_name },
      expiresAt: c.expires_at,
      status: c.status,
      policy: formatDevicePolicy(rawPolicy),
    });
  })
);

// 5. Acknowledge state transitions strictly
r.post(
  "/commands/:id/ack",
  wrap(async (req, res) => {
    const parsed = AckSchema.safeParse(req.body || {});
    if (!parsed.success) throw bad("Invalid ack state");
    const { state, reason } = parsed.data;

    await lazyExpireCommands({ tenantId: req.device.tenant_id, deviceId: req.device.id, commandId: req.params.id });

    const c = await one(
      "SELECT * FROM call_commands WHERE id=$1 AND device_id=$2 AND tenant_id=$3",
      [req.params.id, req.device.id, req.device.tenant_id]
    );
    if (!c) throw bad("Command not found", 404);

    // Repeating same ack is safe & idempotent
    if (c.status === state) {
      return res.json({ id: c.id, status: c.status, reason: c.reason || null });
    }

    if (c.is_test && state !== "delivered") {
      throw bad("Test commands may only be acknowledged as 'delivered' and cannot be dialed", 409);
    }

    if (c.status === "expired" && state === "dialing") {
      throw bad("Expired commands cannot transition to dialing", 409);
    }
    if (FINAL_STATES.has(c.status)) {
      throw bad(`Invalid transition from final state '${c.status}' to '${state}'`, 409);
    }

    // Valid forward transitions:
    // queued|sent -> delivered
    // queued|sent|delivered -> dialing | declined | failed | expired
    if (state === "delivered" && !["queued", "sent"].includes(c.status)) {
      throw bad(`Invalid transition from '${c.status}' to 'delivered'`, 409);
    }

    const updated = await one(
      `UPDATE call_commands SET
         status=$1,
         reason=COALESCE($2, reason),
         delivered_at=CASE WHEN $1='delivered' THEN COALESCE(delivered_at, now()) ELSE delivered_at END,
         dialing_at=CASE WHEN $1='dialing' THEN COALESCE(dialing_at, now()) ELSE dialing_at END,
         updated_at=now()
       WHERE id=$3 RETURNING id, status, reason, delivered_at AS "deliveredAt", dialing_at AS "dialingAt"`,
      [state, reason || null, c.id]
    );

    await q(
      "INSERT INTO audit_log(tenant_id,user_id,action,entity,entity_id,changed_fields,ip) VALUES($1,$2,'call.dial.ack','call_command',$3,$4,$5)",
      [
        req.device.tenant_id,
        req.device.user_id,
        String(c.id),
        JSON.stringify({ deviceId: req.device.id, state, number: maskPhone(c.number) }),
        req.ip,
      ]
    );

    res.json(updated);
  })
);

// 6. Presigned S3/R2 upload URL for Android device recording audio
r.post(
  "/upload-url",
  wrap(async (req, res) => {
    if (!isR2Configured()) {
      throw bad("Object storage is not configured on the server (set AWS_ENDPOINT_URL_S3/AWS_* or R2_* env vars)", 412);
    }
    const { filename = "call.m4a", content_type = "audio/mp4" } = req.body || {};
    const signed = await createUploadPresignedUrl({
      tenantId: req.device.tenant_id,
      filename,
      contentType: content_type,
    });
    res.status(201).json(signed);
  })
);

// 7. Recording sync init from Android app with optional callRequestId linking
r.post(
  "/sync/init",
  wrap(async (req, res) => {
    const parsed = MobileSyncInitSchema.safeParse(req.body || {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw bad(`Invalid sync payload (${issue?.path?.join(".") || "body"}: ${issue?.message || "invalid"})`);
    }
    const b = parsed.data;
    const startedAt = b.started_at && String(b.started_at).trim() ? String(b.started_at).trim() : null;
    const recordingKey = b.recording_key && String(b.recording_key).trim() ? String(b.recording_key).trim() : null;
    const recordingUrl = b.recording_url && String(b.recording_url).trim() ? String(b.recording_url).trim() : null;
    if (!b.phone && !b.lead_id) throw bad("phone or lead_id required");

    const tid = req.device.tenant_id;
    const clean = normPhone(b.phone || "");
    const tail = clean.replace(/\D/g, "").slice(-10);
    let lead = null;
    if (b.lead_id) {
      lead = await one("SELECT * FROM leads WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL", [b.lead_id, tid]);
    }
    if (!lead && tail) {
      lead = await one(
        "SELECT * FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND (phone=$2 OR right(regexp_replace(COALESCE(phone,''),'\\D','','g'),10)=$3) ORDER BY created_at LIMIT 1",
        [tid, clean, tail]
      );
    }
    if (!lead && clean) {
      lead = await one(
        "INSERT INTO leads(tenant_id,name,phone,source,last_activity_at,stage) VALUES($1,$2,$3,$4,now(),COALESCE((SELECT slug FROM pipeline_stages WHERE tenant_id=$1 AND is_default LIMIT 1),'new_inquiry')) RETURNING *",
        [tid, b.name || clean, clean, b.direction === "inbound" ? "inbound_call" : "manual"]
      );
    }

    const policy = { ...DEFAULT_DIAL_POLICY, ...(await getSetting(tid, "dial_policy", {})) };
    const matchedCmd = await matchCallCommandForRecording({
      tid,
      deviceId: req.device.id,
      phone: clean || lead?.phone,
      callRequestId: b.callRequestId || null,
      windowMinutes: policy.recording_match_window_min,
    });

    const durSec = Math.max(0, Number(b.duration_sec) || 0);

    // Deduplicate when DialCallOutcomeReporter logs the call first and UploadEngine syncs the recording seconds later
    let existingCall = null;
    if (matchedCmd?.id) {
      existingCall = await one(
        "SELECT id, call_sid, lead_id, recording_key, recording_url, transcript FROM exotel_call_logs WHERE tenant_id=$1 AND call_command_id=$2 ORDER BY started_at DESC LIMIT 1",
        [tid, matchedCmd.id]
      );
    }
    if (!existingCall && startedAt && tail) {
      existingCall = await one(
        `SELECT id, call_sid, lead_id, recording_key, recording_url, transcript
         FROM exotel_call_logs
         WHERE tenant_id=$1 AND agent_id=$2 AND COALESCE(call_method,'exotel')='android_sim'
           AND right(regexp_replace(COALESCE(to_number,''),'\\D','','g'),10)=$3
           AND abs(extract(epoch from (started_at - $4::timestamptz))) <= 15
         ORDER BY started_at DESC LIMIT 1`,
        [tid, req.device.user_id, tail, startedAt]
      );
    }

    if (existingCall) {
      const merged = await one(
        `UPDATE exotel_call_logs SET
           recording_key = COALESCE($1, recording_key),
           recording_url = COALESCE($2, recording_url),
           transcript = COALESCE($3, transcript),
           translated_text = COALESCE($4, translated_text),
           duration_sec = GREATEST(COALESCE(duration_sec, 0), $5),
           outcome = COALESCE(NULLIF($6, ''), outcome),
           analysis_status = CASE WHEN $3 IS NOT NULL AND analysis_status='none' THEN 'transcribed' ELSE analysis_status END
         WHERE id=$7
         RETURNING id, lead_id, recording_key, recording_url, transcript`,
        [
          recordingKey,
          recordingUrl,
          b.transcript || null,
          b.translated_text || null,
          durSec,
          b.outcome || null,
          existingCall.id,
        ]
      );
      if (existingCall.call_sid?.startsWith("mob_")) {
        const mobId = existingCall.call_sid.slice(4);
        await q(
          `UPDATE mobile_call_logs SET
             recording_key = COALESCE($1, recording_key),
             recording_url = COALESCE($2, recording_url),
             transcript = COALESCE($3, transcript),
             translated_text = COALESCE($4, translated_text),
             duration_sec = GREATEST(COALESCE(duration_sec, 0), $5),
             notes = COALESCE($6, notes)
           WHERE id=$7 AND tenant_id=$8`,
          [recordingKey, recordingUrl, b.transcript || null, b.translated_text || null, durSec, b.notes || null, mobId, tid]
        ).catch(() => {});
      }
      if (!merged.transcript && (merged.recording_key || merged.recording_url) && (!existingCall.recording_key && !existingCall.recording_url)) {
        const autoCfg = await getSetting(tid, "automation", {});
        if (autoCfg.auto_transcribe_calls) {
          const queued = await enqueueJob("call-analysis", "transcribe-call", {
            callId: merged.id,
            tenantId: tid,
            autoTranscribe: true,
          });
          if (!queued) {
            import("./calls.js").then((m) => m.autoTranscribeAndScoreCall(tid, merged.id, { score: true }).catch(() => {}));
          }
        }
      }
      await invalidateTenantCache(tid);
      return res.status(201).json({
        ok: true,
        id: merged.id,
        lead_id: merged.lead_id || lead?.id || null,
        recording_key: merged.recording_key || null,
        has_recording: Boolean(merged.recording_key || merged.recording_url),
        callCommandId: matchedCmd?.id || null,
        deduplicated: true,
      });
    }

    const mob = await one(
      `INSERT INTO mobile_call_logs(tenant_id,agent_id,lead_id,number,direction,outcome,duration_sec,started_at,recording_key,recording_url,transcript,translated_text,notes,call_command_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz,now()),$9,$10,$11,$12,$13,$14) RETURNING id`,
      [
        tid,
        req.device.user_id,
        lead?.id || null,
        clean || lead?.phone || "",
        b.direction || "outbound",
        b.outcome || "connected",
        durSec,
        startedAt,
        recordingKey,
        recordingUrl,
        b.transcript || null,
        b.translated_text || null,
        b.notes || null,
        matchedCmd?.id || null,
      ]
    );

    const callRow = await one(
      `INSERT INTO exotel_call_logs(tenant_id,call_sid,lead_id,agent_id,call_method,direction,from_number,to_number,outcome,duration_sec,recording_key,recording_url,transcript,translated_text,country_group,started_at,analysis_status,call_command_id)
       VALUES($1,$2,$3,$4,'android_sim',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15::timestamptz,now()),$16,$17) RETURNING id`,
      [
        tid,
        `mob_${mob.id}`,
        lead?.id || null,
        req.device.user_id,
        b.direction || "outbound",
        req.device.name,
        clean || lead?.phone || "",
        b.outcome || "connected",
        durSec,
        recordingKey,
        recordingUrl,
        b.transcript || null,
        b.translated_text || null,
        countryGroup(clean || lead?.phone || ""),
        startedAt,
        b.transcript ? "transcribed" : "none",
        matchedCmd?.id || null,
      ]
    );

    if (lead) {
      await logActivity(tid, lead.id, req.device.user_id, "call", "Android SIM call synced", b.notes || null, {
        call_method: "android_sim",
        duration_sec: durSec,
        outcome: b.outcome || "connected",
        call_command_id: matchedCmd?.id || null,
      });
      await recomputeLeadScore(tid, lead.id);
    } else {
      await invalidateTenantCache(tid);
    }

    if (!b.transcript && (recordingKey || recordingUrl)) {
      const autoCfg = await getSetting(tid, "automation", {});
      if (autoCfg.auto_transcribe_calls) {
        const queued = await enqueueJob("call-analysis", "transcribe-call", {
          callId: callRow.id,
          tenantId: tid,
          autoTranscribe: true,
        });
        if (!queued) {
          import("./calls.js").then((m) => m.autoTranscribeAndScoreCall(tid, callRow.id, { score: true }).catch(() => {}));
        }
      }
    }

    res.status(201).json({
      ok: true,
      id: callRow.id,
      mobile_log_id: mob.id,
      lead_id: lead?.id || null,
      recording_key: recordingKey,
      has_recording: Boolean(recordingKey || recordingUrl),
      callCommandId: matchedCmd?.id || null,
    });
  })
);

export default r;
