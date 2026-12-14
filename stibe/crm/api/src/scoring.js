import { q, one, rows } from "./db.js";

/** Compute a bounded 0-100 lead priority/engagement score from profile + activity signals. */
export async function recomputeLeadScore(tid, leadId) {
  if (!tid || !leadId) return 0;
  const row = await one(
    `SELECT l.phone, l.email, l.priority, l.stage, s.is_won, s.is_lost,
            (SELECT count(*) FILTER (WHERE c.outcome='connected')::int FROM exotel_call_logs c WHERE c.lead_id=l.id AND c.tenant_id=l.tenant_id) AS connected_calls,
            (SELECT count(*)::int FROM exotel_call_logs c WHERE c.lead_id=l.id AND c.tenant_id=l.tenant_id) AS total_calls,
            (SELECT count(*) FILTER (WHERE w.direction='in')::int FROM whatsapp_messages w WHERE w.lead_id=l.id AND w.tenant_id=l.tenant_id) AS wa_in,
            (SELECT count(*)::int FROM whatsapp_messages w WHERE w.lead_id=l.id AND w.tenant_id=l.tenant_id) AS wa_total,
            (SELECT count(*)::int FROM activities a WHERE a.lead_id=l.id AND a.tenant_id=l.tenant_id) AS acts,
            (SELECT COALESCE(sum(f.paid),0)::float FROM fee_admission_records f WHERE f.lead_id=l.id AND f.tenant_id=l.tenant_id) AS paid
     FROM leads l
     LEFT JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage
     WHERE l.id=$1 AND l.tenant_id=$2 AND l.deleted_at IS NULL`,
    [leadId, tid]
  );
  if (!row) return 0;

  let score = 10;
  if (row.phone) score += 10;
  if (row.email) score += 8;
  score += Math.min(20, (row.connected_calls || 0) * 10 + Math.max(0, (row.total_calls || 0) - (row.connected_calls || 0)) * 2);
  score += Math.min(20, (row.wa_in || 0) * 8 + Math.max(0, (row.wa_total || 0) - (row.wa_in || 0)) * 2);
  score += Math.min(12, (row.acts || 0) * 2);
  score += { urgent: 15, high: 10, medium: 5, low: 0 }[row.priority || "medium"] || 0;
  if ((row.paid || 0) > 0 || row.is_won) score = Math.max(score, 90);
  if (row.is_lost) score = Math.min(score, 15);

  score = Math.max(0, Math.min(100, Math.round(score)));
  await q("UPDATE leads SET score=$1 WHERE id=$2 AND tenant_id=$3", [score, leadId, tid]);
  return score;
}

/** Recompute lead scores for up to 500 active leads in a tenant. */
export async function recomputeAllScores(tid, limit = 500) {
  const list = await rows(
    "SELECT id FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT $2",
    [tid, limit]
  );
  for (const r of list) {
    await recomputeLeadScore(tid, r.id);
  }
  return list.length;
}
