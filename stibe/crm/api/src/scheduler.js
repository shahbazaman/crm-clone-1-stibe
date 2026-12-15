import { pool } from "./db.js";
import { q, one, rows, getSetting } from "./util.js";
import { sendTemplate } from "./integrations/whatsapp.js";
import { graph, accountId } from "./integrations/meta.js";
import { invalidateTenantCache } from "./redis.js";

/** Clean up expired single-use replay tokens from consumed_tokens. */
export async function purgeExpiredTokens() {
  const res = await q("DELETE FROM consumed_tokens WHERE expires_at < now()");
  return res.rowCount || 0;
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

/** Create due callback/task notifications for all tenants without duplicating alerts. */
export async function scanDueReminders() {
  const due = await rows(
    `SELECT r.id, r.tenant_id, r.assigned_to, r.lead_id, r.title
     FROM reminders r
     WHERE r.status='pending'
       AND r.due_at <= now()
       AND r.due_at >= now() - interval '24 hours'
       AND r.assigned_to IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM notifications n
         WHERE n.tenant_id=r.tenant_id AND n.user_id=r.assigned_to AND n.link='/reminders'
           AND n.title='Reminder due: ' || r.title AND n.created_at > now() - interval '6 hours'
       )
     LIMIT 200`
  );
  for (const r of due) {
    await q(
      "INSERT INTO notifications(tenant_id,user_id,title,body,link) VALUES($1,$2,$3,$4,'/reminders')",
      [r.tenant_id, r.assigned_to, "Reminder due: " + r.title, "Follow-up task requires attention"]
    ).catch(() => {});
  }
  return due.length;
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
        await purgeExpiredTokens();
      });
    } catch (e) {
      console.error("[scheduler]", e.message);
    }
  }, 60_000);
  timer.unref?.();
}
