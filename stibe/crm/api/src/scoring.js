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

/** Recompute lead scores for up to 500 active leads in a tenant in a single batched CTE query. */
export async function recomputeAllScores(tid, limit = 500) {
  const res = await q(
    `WITH target AS (
       SELECT l.id, l.phone, l.email, l.priority, s.is_won, s.is_lost
       FROM leads l
       LEFT JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage
       WHERE l.tenant_id=$1 AND l.deleted_at IS NULL
       ORDER BY l.updated_at DESC
       LIMIT $2
     ),
     call_agg AS (
       SELECT lead_id,
              count(*) FILTER (WHERE outcome='connected')::int AS connected_calls,
              count(*)::int AS total_calls
       FROM exotel_call_logs
       WHERE tenant_id=$1 AND lead_id IN (SELECT id FROM target)
       GROUP BY lead_id
     ),
     wa_agg AS (
       SELECT lead_id,
              count(*) FILTER (WHERE direction='in')::int AS wa_in,
              count(*)::int AS wa_total
       FROM whatsapp_messages
       WHERE tenant_id=$1 AND lead_id IN (SELECT id FROM target)
       GROUP BY lead_id
     ),
     act_agg AS (
       SELECT lead_id, count(*)::int AS acts
       FROM activities
       WHERE tenant_id=$1 AND lead_id IN (SELECT id FROM target)
       GROUP BY lead_id
     ),
     fee_agg AS (
       SELECT lead_id, COALESCE(sum(paid),0)::float AS paid
       FROM fee_admission_records
       WHERE tenant_id=$1 AND lead_id IN (SELECT id FROM target)
       GROUP BY lead_id
     ),
     scored AS (
       SELECT t.id,
         GREATEST(0, LEAST(100, ROUND(
           CASE
             WHEN t.is_lost THEN LEAST(15,
               10
               + CASE WHEN t.phone IS NOT NULL AND t.phone<>'' THEN 10 ELSE 0 END
               + CASE WHEN t.email IS NOT NULL AND t.email<>'' THEN 8 ELSE 0 END
               + LEAST(20, COALESCE(c.connected_calls,0) * 10 + GREATEST(0, COALESCE(c.total_calls,0) - COALESCE(c.connected_calls,0)) * 2)
               + LEAST(20, COALESCE(w.wa_in,0) * 8 + GREATEST(0, COALESCE(w.wa_total,0) - COALESCE(w.wa_in,0)) * 2)
               + LEAST(12, COALESCE(a.acts,0) * 2)
               + CASE t.priority WHEN 'urgent' THEN 15 WHEN 'high' THEN 10 WHEN 'medium' THEN 5 ELSE 0 END
             )
             WHEN COALESCE(f.paid,0) > 0 OR t.is_won THEN GREATEST(90,
               10
               + CASE WHEN t.phone IS NOT NULL AND t.phone<>'' THEN 10 ELSE 0 END
               + CASE WHEN t.email IS NOT NULL AND t.email<>'' THEN 8 ELSE 0 END
               + LEAST(20, COALESCE(c.connected_calls,0) * 10 + GREATEST(0, COALESCE(c.total_calls,0) - COALESCE(c.connected_calls,0)) * 2)
               + LEAST(20, COALESCE(w.wa_in,0) * 8 + GREATEST(0, COALESCE(w.wa_total,0) - COALESCE(w.wa_in,0)) * 2)
               + LEAST(12, COALESCE(a.acts,0) * 2)
               + CASE t.priority WHEN 'urgent' THEN 15 WHEN 'high' THEN 10 WHEN 'medium' THEN 5 ELSE 0 END
             )
             ELSE
               10
               + CASE WHEN t.phone IS NOT NULL AND t.phone<>'' THEN 10 ELSE 0 END
               + CASE WHEN t.email IS NOT NULL AND t.email<>'' THEN 8 ELSE 0 END
               + LEAST(20, COALESCE(c.connected_calls,0) * 10 + GREATEST(0, COALESCE(c.total_calls,0) - COALESCE(c.connected_calls,0)) * 2)
               + LEAST(20, COALESCE(w.wa_in,0) * 8 + GREATEST(0, COALESCE(w.wa_total,0) - COALESCE(w.wa_in,0)) * 2)
               + LEAST(12, COALESCE(a.acts,0) * 2)
               + CASE t.priority WHEN 'urgent' THEN 15 WHEN 'high' THEN 10 WHEN 'medium' THEN 5 ELSE 0 END
           END
         )))::int AS next_score
       FROM target t
       LEFT JOIN call_agg c ON c.lead_id=t.id
       LEFT JOIN wa_agg w ON w.lead_id=t.id
       LEFT JOIN act_agg a ON a.lead_id=t.id
       LEFT JOIN fee_agg f ON f.lead_id=t.id
     )
     UPDATE leads l SET score = s.next_score FROM scored s WHERE l.id = s.id`,
    [tid, limit]
  );
  return res.rowCount || 0;
}
