import { q, one } from "./db.js";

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

/** Recompute lead scores for up to 500 active leads in a tenant using one set-based CTE update. */
export async function recomputeAllScores(tid, limit = 500) {
  if (!tid) return 0;
  const res = await q(
    `WITH target AS (
      SELECT l.id, l.phone, l.email, l.priority, COALESCE(s.is_won,false) AS is_won, COALESCE(s.is_lost,false) AS is_lost
      FROM leads l
      LEFT JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage
      WHERE l.tenant_id=$1 AND l.deleted_at IS NULL
      ORDER BY l.updated_at DESC
      LIMIT $2
    ),
    c_agg AS (
      SELECT c.lead_id,
        count(*) FILTER (WHERE c.outcome='connected')::int AS connected_calls,
        count(*)::int AS total_calls
      FROM exotel_call_logs c
      JOIN target t ON t.id=c.lead_id
      WHERE c.tenant_id=$1
      GROUP BY c.lead_id
    ),
    w_agg AS (
      SELECT w.lead_id,
        count(*) FILTER (WHERE w.direction='in')::int AS wa_in,
        count(*)::int AS wa_total
      FROM whatsapp_messages w
      JOIN target t ON t.id=w.lead_id
      WHERE w.tenant_id=$1
      GROUP BY w.lead_id
    ),
    a_agg AS (
      SELECT a.lead_id, count(*)::int AS acts
      FROM activities a
      JOIN target t ON t.id=a.lead_id
      WHERE a.tenant_id=$1
      GROUP BY a.lead_id
    ),
    f_agg AS (
      SELECT f.lead_id, COALESCE(sum(f.paid),0)::float AS paid
      FROM fee_admission_records f
      JOIN target t ON t.id=f.lead_id
      WHERE f.tenant_id=$1
      GROUP BY f.lead_id
    ),
    raw_scores AS (
      SELECT t.id, t.is_won, t.is_lost, COALESCE(fa.paid,0) AS paid,
        (
          10
          + CASE WHEN t.phone IS NOT NULL AND t.phone <> '' THEN 10 ELSE 0 END
          + CASE WHEN t.email IS NOT NULL AND t.email <> '' THEN 8 ELSE 0 END
          + LEAST(20, COALESCE(ca.connected_calls,0) * 10 + GREATEST(0, COALESCE(ca.total_calls,0) - COALESCE(ca.connected_calls,0)) * 2)
          + LEAST(20, COALESCE(wa.wa_in,0) * 8 + GREATEST(0, COALESCE(wa.wa_total,0) - COALESCE(wa.wa_in,0)) * 2)
          + LEAST(12, COALESCE(aa.acts,0) * 2)
          + CASE t.priority WHEN 'urgent' THEN 15 WHEN 'high' THEN 10 WHEN 'medium' THEN 5 ELSE 0 END
        )::numeric AS raw_val
      FROM target t
      LEFT JOIN c_agg ca ON ca.lead_id=t.id
      LEFT JOIN w_agg wa ON wa.lead_id=t.id
      LEFT JOIN a_agg aa ON aa.lead_id=t.id
      LEFT JOIN f_agg fa ON fa.lead_id=t.id
    ),
    final_scores AS (
      SELECT id,
        GREATEST(0, LEAST(100, ROUND(
          CASE WHEN is_lost THEN LEAST(CASE WHEN paid > 0 OR is_won THEN GREATEST(raw_val, 90) ELSE raw_val END, 15)
               WHEN paid > 0 OR is_won THEN GREATEST(raw_val, 90)
               ELSE raw_val
          END
        )))::int AS score
      FROM raw_scores
    )
    UPDATE leads l
    SET score = fs.score
    FROM final_scores fs
    WHERE l.id = fs.id AND l.tenant_id = $1`,
    [tid, Math.max(1, Math.min(2000, Number(limit) || 500))]
  );
  return res.rowCount || 0;
}
