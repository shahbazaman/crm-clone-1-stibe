import { Worker, Queue } from "bullmq";
import { q, one, rows, logActivity } from "./util.js";
import { sendTemplate } from "./integrations/whatsapp.js";
import { ai } from "./integrations/ai.js";
import { decrypt } from "./crypto.js";
import { invalidateTenantCache } from "./redis.js";

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const connection = { url: REDIS_URL };

// 1. WhatsApp bulk broadcasts worker
const waWorker = new Worker(
  "wa-broadcasts",
  async (job) => {
    const { campaignId, tenantId, templateName, language = "en", contactIds = [], userId = null } = job.data;
    const ct = await rows(
      "SELECT * FROM contacts WHERE tenant_id=$1 AND id=ANY($2::uuid[]) AND whatsapp IS NOT NULL",
      [tenantId, contactIds]
    );
    let sent = 0;
    let failed = 0;
    for (const x of ct) {
      try {
        const id = await sendTemplate(tenantId, x.whatsapp, templateName, language);
        await q(
          "INSERT INTO whatsapp_campaign_recipients(campaign_id,tenant_id,contact_id,wa_number,status,wa_message_id) VALUES($1,$2,$3,$4,'sent',$5)",
          [campaignId, tenantId, x.id, x.whatsapp, id]
        );
        sent++;
      } catch (e) {
        await q(
          "INSERT INTO whatsapp_campaign_recipients(campaign_id,tenant_id,contact_id,wa_number,status,error_code,error_text) VALUES($1,$2,$3,$4,'failed',$5,$6)",
          [campaignId, tenantId, x.id, x.whatsapp, String(e.code || ""), e.message || "Send failed"]
        );
        failed++;
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    await q("UPDATE whatsapp_campaigns SET status='sent' WHERE id=$1 AND tenant_id=$2", [campaignId, tenantId]);
    await q(
      "INSERT INTO audit_log(tenant_id,user_id,action,entity,entity_id,changed_fields) VALUES($1,$2,'broadcast.send','campaign',$3,$4)",
      [tenantId, userId, String(campaignId), JSON.stringify({ sent, failed, worker: true })]
    );
    await invalidateTenantCache(tenantId);
    return { sent, failed };
  },
  { connection, concurrency: 3 }
);

// 2. Meta lead/ads sync worker
const metaWorker = new Worker(
  "meta-sync",
  async (job) => {
    const { tenantId } = job.data;
    const pg = await one(
      "SELECT page_id, page_token_enc FROM page_connections WHERE tenant_id=$1 AND is_active LIMIT 1",
      [tenantId]
    );
    if (!pg) return { skipped: "no active page" };
    const token = decrypt(pg.page_token_enc)?.token;
    if (!token) return { skipped: "missing token" };
    const formsRes = await fetch(`https://graph.facebook.com/v21.0/${pg.page_id}/leadgen_forms?access_token=${token}`);
    const forms = await formsRes.json().catch(() => ({ data: [] }));
    await q(
      "INSERT INTO meta_sync_runs(tenant_id, trigger_type, status, finished_at) VALUES($1, 'worker', 'completed', now())",
      [tenantId]
    ).catch(() => {});
    return { forms: (forms.data || []).length };
  },
  { connection, concurrency: 2 }
);

// 3. Reminder alerts scheduler worker
const reminderWorker = new Worker(
  "reminder-alerts",
  async () => {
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
        [r.tenant_id, r.assigned_to, "Reminder due: " + r.title, "Follow-up task requires attention", ]
      ).catch(() => {});
    }
    return { alerted: due.length };
  },
  { connection, concurrency: 1 }
);

// 4. Async AI call analysis worker
const callWorker = new Worker(
  "call-analysis",
  async (job) => {
    const { callId, tenantId, transcript } = job.data;
    const c = await one("SELECT * FROM exotel_call_logs WHERE id=$1 AND tenant_id=$2", [callId, tenantId]);
    if (!c || !transcript) return { skipped: true };
    const out = await ai(
      tenantId,
      [
        {
          role: "system",
          content:
            'You coach sales counselors. Return JSON: {"score":0-100,"conversion_pct":0-100,"sentiment":"positive|neutral|negative","strengths":[string],"objections":[string],"summary":string}',
        },
        { role: "user", content: transcript },
      ],
      { json: true }
    );
    const a = JSON.parse(out);
    await q(
      "UPDATE exotel_call_logs SET transcript=COALESCE($1,transcript), analysis=$2, analysis_status='done', analyzed_at=now() WHERE id=$3",
      [transcript, a, c.id]
    );
    await q(
      "INSERT INTO agent_call_performance(tenant_id,agent_id,call_id,score,conversion_pct,sentiment,strengths,objections) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [tenantId, c.agent_id, c.id, a.score, a.conversion_pct, a.sentiment, JSON.stringify(a.strengths || []), JSON.stringify(a.objections || [])]
    );
    await logActivity(tenantId, c.lead_id, c.agent_id, "call", "AI Call Analysis completed", a.summary || null, {
      score: a.score,
      sentiment: a.sentiment,
    });
    return a;
  },
  { connection, concurrency: 3 }
);

const reminderQueue = new Queue("reminder-alerts", { connection });
reminderQueue
  .add("scan-due-reminders", {}, { repeat: { every: 300_000 }, jobId: "recurring-reminder-scan" })
  .catch((e) => console.error("[worker] failed to schedule reminders:", e.message));

for (const [name, w] of [
  ["wa-broadcasts", waWorker],
  ["meta-sync", metaWorker],
  ["reminder-alerts", reminderWorker],
  ["call-analysis", callWorker],
]) {
  w.on("failed", (job, err) => console.error(`[worker:${name}] job ${job?.id} failed:`, err.message));
}

console.log("Stibe CRM BullMQ worker started (wa-broadcasts, meta-sync, reminder-alerts, call-analysis)");
