import { pool } from "./db.js";
import { q, one, rows, getSetting } from "./util.js";
import { sendTemplate } from "./integrations/whatsapp.js";
import { graph, accountId } from "./integrations/meta.js";
import { invalidateTenantCache } from "./redis.js";
import { deleteR2Object, isR2Configured } from "./storage.js";

/** Clean up expired single-use replay tokens from consumed_tokens. */
export async function purgeExpiredTokens() {
  const res = await q("DELETE FROM consumed_tokens WHERE expires_at < now()");
  return res.rowCount || 0;
}

/** Notify 7 days ahead and optionally purge expired call recordings (default 90d, opt-in only). */
export async function processRecordingRetention() {
  const settings = await rows("SELECT tenant_id, value FROM tenant_settings WHERE key='retention_policy'");
  let purged = 0;
  for (const row of settings) {
    const cfg = { recording_retention_days: 90, opt_in_purge: false, notify_days_before: 7, ...(row.value || {}) };
    if (!cfg.opt_in_purge) continue;
    const days = Math.max(7, Number(cfg.recording_retention_days || 90));
    const warnDays = Math.max(1, days - Math.max(1, Number(cfg.notify_days_before || 7)));

    const upcoming = await one(
      "SELECT count(*)::int n FROM exotel_call_logs WHERE tenant_id=$1 AND (recording_key IS NOT NULL OR recording_url IS NOT NULL) AND started_at < now() - ($2 || ' days')::interval AND started_at >= now() - ($3 || ' days')::interval",
      [row.tenant_id, String(warnDays), String(days)]
    );
    if (upcoming?.n > 0) {
      const title = "Call recordings scheduled for retention purge";
      const exists = await one(
        "SELECT 1 FROM notifications WHERE tenant_id=$1 AND title=$2 AND created_at > now() - interval '6 days'",
        [row.tenant_id, title]
      ).catch(() => null);
      if (!exists) {
        await q(
          "INSERT INTO notifications(tenant_id,title,body,link) VALUES($1,$2,$3,'/settings')",
          [row.tenant_id, title, `${upcoming.n} recording(s) will be purged in ~${cfg.notify_days_before} days under your ${days}-day retention policy.`]
        ).catch(() => {});
      }
    }

    const expired = await rows(
      "SELECT id, recording_key FROM exotel_call_logs WHERE tenant_id=$1 AND (recording_key IS NOT NULL OR recording_url IS NOT NULL) AND started_at < now() - ($2 || ' days')::interval LIMIT 50",
      [row.tenant_id, String(days)]
    );
    for (const c of expired) {
      if (c.recording_key && isR2Configured()) {
        await deleteR2Object(c.recording_key).catch(() => {});
      }
      await q("UPDATE exotel_call_logs SET recording_key=NULL, recording_url=NULL WHERE id=$1 AND tenant_id=$2", [c.id, row.tenant_id]);
      purged++;
    }
  }
  return purged;
}

/** Run a scheduled task under a Postgres advisory lock so worker & in-process loops never collide. */
export async function withAdvisoryLock(lockKey, fn) {
  const client = await pool.connect();
  let acquired = false;
  try {
    const res = await client.query("SELECT pg_try_advisory_lock($1) AS ok", [lockKey]);
    acquired = Boolean(res.rows[0]?.ok);
    if (!acquired) return null;
    return await fn();
  } finally {
    if (acquired) {
      await client.query("SELECT pg_advisory_unlock($1)", [lockKey]).catch(() => {});
    }
    client.release();
  }
}

/** Alert employee and tenant managers when an open break lasts over 1 hour. */
export async function checkOverlongBreaks(onlyUserId = null) {
  const params = [];
  const userClause = onlyUserId ? (params.push(onlyUserId), ` AND user_id=$${params.length}`) : "";
  const claimed = await rows(
    `UPDATE work_activity_segments
     SET alert_1h_sent = true
     WHERE state = 'on_break'
       AND ended_at IS NULL
       AND NOT COALESCE(alert_1h_sent, false)
       AND started_at <= now() - interval '60 minutes'${userClause}
     RETURNING id, tenant_id, user_id, break_kind, started_at`,
    params
  );

  for (const seg of claimed) {
    const u = await one("SELECT full_name FROM users WHERE id=$1", [seg.user_id]);
    const label = seg.break_kind ? `${seg.break_kind} break` : "break";
    const name = u?.full_name || "Team member";

    await q(
      "INSERT INTO notifications(tenant_id,user_id,title,body,link) VALUES($1,$2,$3,$4,'/overview')",
      [
        seg.tenant_id,
        seg.user_id,
        "Break exceeded 1 hour",
        `You have been on a ${label} for over 60 minutes. Click End break when you resume.`,
      ]
    ).catch(() => {});

    const managers = await rows(
      "SELECT id FROM users WHERE tenant_id=$1 AND is_active AND role IN ('admin','sub_admin','manager') AND id<>$2",
      [seg.tenant_id, seg.user_id]
    );
    for (const mgr of managers) {
      await q(
        "INSERT INTO notifications(tenant_id,user_id,title,body,link) VALUES($1,$2,$3,$4,'/reports?tab=work-activity')",
        [
          seg.tenant_id,
          mgr.id,
          `Long break alert: ${name}`,
          `${name} has been on a ${label} for over 1 hour.`,
        ]
      ).catch(() => {});
    }
  }
  return claimed.length;
}

/** Create near-due (next 60 min) and due/overdue callback/task notifications for all tenants without duplicating alerts. */
export async function scanDueReminders() {
  const nearAndDue = await rows(
    `SELECT r.id, r.tenant_id, COALESCE(r.assigned_to, r.created_by) AS target_uid, r.lead_id, r.title, r.due_at,
            (r.due_at > now()) AS is_upcoming,
            CASE
              WHEN r.due_at > now() THEN 'Task due soon: ' || r.title
              ELSE 'Reminder due: ' || r.title
            END AS notif_title,
            CASE
              WHEN r.due_at > now() THEN 'Due at ' || to_char(r.due_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon, HH12:MI AM') || ' IST'
              ELSE 'Follow-up task requires attention'
            END AS notif_body
     FROM reminders r
     WHERE r.status='pending'
       AND r.due_at <= now() + interval '60 minutes'
       AND r.due_at >= now() - interval '24 hours'
       AND COALESCE(r.assigned_to, r.created_by) IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM notifications n
         WHERE n.tenant_id=r.tenant_id
           AND n.user_id=COALESCE(r.assigned_to, r.created_by)
           AND n.link='/reminders'
           AND n.title IN ('Task due soon: ' || r.title, 'Reminder due: ' || r.title)
           AND n.created_at > now() - interval '6 hours'
       )
     LIMIT 200`
  );
  if (!nearAndDue.length) return 0;
  await q(
    `INSERT INTO notifications(tenant_id,user_id,title,body,link)
     SELECT tid, uid, title, body, '/reminders'
     FROM unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[]) AS t(tid, uid, title, body)`,
    [
      nearAndDue.map((d) => d.tenant_id),
      nearAndDue.map((d) => d.target_uid),
      nearAndDue.map((d) => d.notif_title),
      nearAndDue.map((d) => d.notif_body),
    ]
  ).catch(() => {});
  return nearAndDue.length;
}

/** Alert counselors/admins when open leads sit untouched past configured inactive_hours. */
export async function scanInactiveLeads() {
  const tenants = await rows("SELECT tenant_id, value FROM tenant_settings WHERE key='automation'");
  let nudged = 0;
  for (const row of tenants) {
    const cfg = row.value || {};
    if (!cfg.inactive_nudge_enabled) continue;
    const hours = Math.max(1, Number(cfg.inactive_hours || 72));
    const stale = await rows(
      `SELECT l.id, l.name, l.phone, l.assigned_to
       FROM leads l
       LEFT JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage
       WHERE l.tenant_id=$1 AND l.deleted_at IS NULL
         AND COALESCE(s.is_won,false)=false AND COALESCE(s.is_lost,false)=false
         AND COALESCE(l.last_activity_at, l.created_at) < now() - ($2 || ' hours')::interval
         AND NOT EXISTS (
           SELECT 1 FROM notifications n
           WHERE n.tenant_id=l.tenant_id AND n.link='/leads?open=' || l.id::text AND n.created_at > now() - interval '24 hours'
         )
       LIMIT 30`,
      [row.tenant_id, String(hours)]
    );
    for (const l of stale) {
      await q(
        "INSERT INTO notifications(tenant_id,user_id,title,body,link) VALUES($1,$2,$3,$4,$5)",
        [row.tenant_id, l.assigned_to || null, `Inactive lead (${hours}h+): ${l.name || l.phone}`, "No call or message recorded recently — follow up today", `/leads?open=${l.id}`]
      ).catch(() => {});
      nudged++;
    }
  }
  return nudged;
}

/** Dispatch any scheduled WhatsApp broadcasts whose scheduled_at has arrived. */
export async function processScheduledBroadcasts() {
  const due = await rows(
    "SELECT * FROM whatsapp_campaigns WHERE status='scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= now() LIMIT 10"
  );
  let dispatched = 0;
  for (const camp of due) {
    const claimed = await one("UPDATE whatsapp_campaigns SET status='sending' WHERE id=$1 AND status='scheduled' RETURNING *", [camp.id]);
    if (!claimed) continue;
    const recips = await rows("SELECT * FROM whatsapp_campaign_recipients WHERE campaign_id=$1 AND status='queued'", [camp.id]);
    for (const rec of recips) {
      try {
        const msgId = await sendTemplate(camp.tenant_id, rec.wa_number, camp.template_name, "en");
        await q("UPDATE whatsapp_campaign_recipients SET status='sent', wa_message_id=$1, updated_at=now() WHERE id=$2", [msgId, rec.id]);
      } catch (e) {
        await q("UPDATE whatsapp_campaign_recipients SET status='failed', error_text=$1, updated_at=now() WHERE id=$2", [e.message || "Send failed", rec.id]);
      }
    }
    await q("UPDATE whatsapp_campaigns SET status='sent' WHERE id=$1", [camp.id]);
    await invalidateTenantCache(camp.tenant_id);
    dispatched++;
  }
  return dispatched;
}

/** Evaluate and execute Meta Ads Autopilot rules for a tenant (or all enabled tenants). */
export async function runAdsAutopilot(tenantId = null) {
  const rules = tenantId
    ? await rows("SELECT * FROM ads_autopilot_rules WHERE tenant_id=$1 AND enabled=true", [tenantId])
    : await rows("SELECT * FROM ads_autopilot_rules WHERE enabled=true");
  const results = [];
  for (const rule of rules) {
    const cfg = rule.config || {};
    const acct = await accountId(rule.tenant_id);
    if (!acct) {
      results.push({ tenantId: rule.tenant_id, skipped: "no_ad_account" });
      continue;
    }
    try {
      const ins = await graph(rule.tenant_id, `/${acct}/insights`, {
        params: { level: "adset", date_preset: "last_7d", fields: "adset_id,adset_name,spend,actions", limit: 100 },
      });
      const minSpendNoLead = Number(cfg.max_spend_zero_leads || 0);
      const maxCpr = Number(cfg.max_cpr || 0);
      let pausedCount = 0;
      for (const a of ins.data || []) {
        const spend = Number(a.spend || 0);
        const leads = Number((a.actions || []).find((x) => ["lead", "onsite_conversion.lead_grouped"].includes(x.action_type))?.value || 0);
        const cpr = leads ? spend / leads : Infinity;
        const shouldPause =
          (minSpendNoLead > 0 && spend >= minSpendNoLead && leads === 0) ||
          (maxCpr > 0 && leads > 0 && cpr > maxCpr);
        if (shouldPause && cfg.auto_pause) {
          await graph(rule.tenant_id, `/${a.adset_id}`, { method: "POST", params: { status: "PAUSED" } }).catch(() => {});
          await q(
            "INSERT INTO ads_autopilot_events(tenant_id, action, detail) VALUES($1, 'auto_pause', $2)",
            [rule.tenant_id, { adset_id: a.adset_id, adset_name: a.adset_name, spend, leads }]
          );
          pausedCount++;
        }
      }
      await q("INSERT INTO ads_autopilot_events(tenant_id, action, detail) VALUES($1, 'run_checked', $2)", [
        rule.tenant_id,
        { checked: (ins.data || []).length, paused: pausedCount },
      ]);
      results.push({ tenantId: rule.tenant_id, checked: (ins.data || []).length, paused: pausedCount });
    } catch (e) {
      results.push({ tenantId: rule.tenant_id, error: e.message });
    }
  }
  return results;
}

/** Process transient call-pipeline failures scheduled for queue-level auto-retry. */
export async function processRetryableCallJobs() {
  const due = await rows(
    `SELECT id, tenant_id FROM exotel_call_logs
     WHERE pipeline_stage = 'failed'
       AND COALESCE(retry_exhausted, false) = false
       AND next_retry_at IS NOT NULL
       AND next_retry_at <= now()
     ORDER BY next_retry_at ASC
     LIMIT 5`
  );
  if (!due.length) return 0;
  const { autoTranscribeAndScoreCall } = await import("./routes/calls.js");
  let retried = 0;
  for (const job of due) {
    try {
      await autoTranscribeAndScoreCall(job.tenant_id, job.id, { score: true, force: false });
      retried++;
    } catch {
      // Failure state & next_retry_at are already updated cleanly inside autoTranscribeAndScoreCall
    }
  }
  return retried;
}

/** Prune old audit_log entries past 365 days in bounded batches. */
export async function purgeOldOperationalLogs() {
  const res = await q(
    "DELETE FROM audit_log WHERE id IN (SELECT id FROM audit_log WHERE created_at < now() - interval '365 days' LIMIT 1000)"
  );
  return res.rowCount || 0;
}

let timer = null;
/** Start lightweight background cron inside API when Redis/worker isn't used (e.g. Render Free). */
export async function startInProcessScheduler() {
  if (timer || process.env.NODE_ENV === "test" || process.env.DISABLE_SCHEDULER === "true") return;
  if (process.env.REDIS_URL && process.env.FORCE_IN_PROCESS_SCHEDULER !== "true") return;
  timer = setInterval(async () => {
    try {
      await withAdvisoryLock(7104201, async () => {
        await scanDueReminders();
        await scanInactiveLeads();
        await processScheduledBroadcasts();
        await checkOverlongBreaks();
        await purgeExpiredTokens();
        await processRecordingRetention();
        await purgeOldOperationalLogs();
        await processRetryableCallJobs();
      });
    } catch (e) {
      console.error("[scheduler]", e.message);
    }
  }, 60_000);
  timer.unref?.();
}
