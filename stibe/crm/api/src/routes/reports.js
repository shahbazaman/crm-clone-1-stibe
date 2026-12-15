import { Router } from "express"; import { q, one, rows, wrap, range, toCsv } from "../util.js"; import { need } from "../auth.js"; import { cacheWrap } from "../redis.js";
const r = Router();
r.get("/pulse", wrap(async (req, res) => { const [a, b] = range(req); const t = req.user.tid;
  const data = await cacheWrap(t, `rep:pulse:${a.toISOString()}:${b.toISOString()}`, 25, async () => {
    const leads = await one(`SELECT count(*) FILTER (WHERE l.created_at>=$2 AND l.created_at<$3)::int new_leads, count(*) FILTER (WHERE s.is_won AND l.converted_at>=$2 AND l.converted_at<$3)::int won, count(*) FILTER (WHERE s.is_lost AND l.updated_at>=$2 AND l.updated_at<$3)::int lost, count(*) FILTER (WHERE NOT s.is_won AND NOT s.is_lost)::int active FROM leads l LEFT JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage WHERE l.tenant_id=$1 AND l.deleted_at IS NULL`, [t, a, b]);
    const calls = await one("SELECT count(*)::int total, count(*) FILTER (WHERE outcome='connected')::int connected, COALESCE(sum(duration_sec),0)::int talk FROM exotel_call_logs WHERE tenant_id=$1 AND started_at>=$2 AND started_at<$3", [t, a, b]);
    const wa = await one("SELECT count(*) FILTER (WHERE direction='in')::int received, count(*) FILTER (WHERE direction='out')::int sent FROM whatsapp_messages WHERE tenant_id=$1 AND created_at>=$2 AND created_at<$3", [t, a, b]);
    const overdue = (await one("SELECT count(*)::int n FROM reminders WHERE tenant_id=$1 AND status='pending' AND due_at<now()", [t])).n;
    const atRisk = await rows(`SELECT l.id,l.name,l.phone,l.stage,u.full_name owner,l.last_activity_at,GREATEST(0,(now()::date - COALESCE(l.last_activity_at,l.created_at)::date))::int silent_days FROM leads l LEFT JOIN users u ON u.id=l.assigned_to LEFT JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND NOT COALESCE(s.is_won,false) AND NOT COALESCE(s.is_lost,false) AND COALESCE(l.last_activity_at,l.created_at)<now()-interval '3 days' ORDER BY COALESCE(l.last_activity_at,l.created_at) LIMIT 20`, [t]);
    return { leads, calls, whatsapp: wa, overdue, atRisk, avgCloseDays: (await one("SELECT round(avg(extract(epoch from converted_at-created_at)/86400)::numeric,1) d FROM leads WHERE tenant_id=$1 AND converted_at>=$2 AND converted_at<$3", [t, a, b])).d };
  }, req.query.nocache === "1");
  res.json(data); }));
r.get("/agent-analysis", need("admin", "sub_admin", "manager"), wrap(async (req, res) => { const [a, b] = range(req);
  res.json(await cacheWrap(req.user.tid, `rep:agent:${a.toISOString()}:${b.toISOString()}`, 25, () => rows(`SELECT u.id,u.full_name,u.email, round(avg(p.score))::int score, count(p.id)::int analyzed, round(avg(p.conversion_pct))::int avg_conversion, round(100.0*count(*) FILTER (WHERE p.sentiment='positive')/NULLIF(count(p.id),0))::int positive_pct FROM users u LEFT JOIN agent_call_performance p ON p.agent_id=u.id AND p.created_at>=$2 AND p.created_at<$3 WHERE u.tenant_id=$1 AND u.role IN ('agent','manager') GROUP BY u.id ORDER BY score DESC NULLS LAST`, [req.user.tid, a, b]), req.query.nocache === "1")); }));
r.get("/team", need("admin", "sub_admin", "manager"), wrap(async (req, res) => { const [a, b] = range(req);
  res.json(await cacheWrap(req.user.tid, `rep:team:${a.toISOString()}:${b.toISOString()}`, 25, () => rows(`SELECT u.id,u.full_name,u.role,
    (SELECT count(*)::int FROM leads l WHERE l.assigned_to=u.id AND l.deleted_at IS NULL) leads,
    (SELECT count(*)::int FROM leads l JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage WHERE l.assigned_to=u.id AND s.is_won AND l.converted_at>=$2 AND l.converted_at<$3) won,
    (SELECT count(*)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.started_at>=$2 AND c.started_at<$3) calls,
    (SELECT count(*)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.outcome='connected' AND c.started_at>=$2 AND c.started_at<$3) connected,
    (SELECT COALESCE(sum(duration_sec),0)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.started_at>=$2 AND c.started_at<$3) talk_sec,
    (SELECT count(*)::int FROM whatsapp_messages m WHERE m.sent_by=u.id AND m.created_at>=$2 AND m.created_at<$3) wa_sent,
    (SELECT count(*)::int FROM reminders x WHERE x.assigned_to=u.id AND x.status='completed' AND x.created_at>=$2 AND x.created_at<$3) tasks_done,
    (SELECT count(*)::int FROM reminders x WHERE x.assigned_to=u.id AND x.status='pending' AND x.due_at<now()) overdue
    FROM users u WHERE u.tenant_id=$1 AND u.is_active ORDER BY u.full_name`, [req.user.tid, a, b]), req.query.nocache === "1")); }));
r.get("/work-activity", need("admin", "sub_admin", "manager"), wrap(async (req, res) => {
  const [a, b] = range(req);
  const t = req.user.tid;
  const [online, daily, breaks, teamPerformance] = await Promise.all([
    rows(
      `SELECT DISTINCT ON (s.user_id) s.user_id, u.full_name, u.role, s.state, s.last_heartbeat_at,
              seg.break_kind, seg.started_at AS break_started_at,
              GREATEST(0, extract(epoch FROM (now() - seg.started_at))::int) AS break_elapsed_sec
       FROM work_activity_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN work_activity_segments seg ON seg.user_id = s.user_id AND seg.ended_at IS NULL AND seg.state = 'on_break'
       WHERE s.tenant_id = $1 AND s.ended_at IS NULL AND s.last_heartbeat_at > now() - interval '3 minutes'
       ORDER BY s.user_id, s.last_heartbeat_at DESC`,
      [t]
    ),
    rows(
      `SELECT d.day, d.user_id, u.full_name, d.active_sec, d.idle_sec, COALESCE(d.break_sec,0)::int AS break_sec, d.away_sec, d.tab_switches
       FROM work_activity_daily d
       JOIN users u ON u.id = d.user_id
       WHERE d.tenant_id = $1 AND d.day >= $2::date AND d.day < $3::date
       ORDER BY d.day DESC, u.full_name`,
      [t, a, b]
    ),
    rows(
      `SELECT seg.id, seg.user_id, u.full_name, seg.break_kind, seg.started_at, seg.ended_at,
              GREATEST(0, extract(epoch FROM (COALESCE(seg.ended_at, now()) - seg.started_at))::int) AS duration_sec,
              (COALESCE(seg.ended_at, now()) - seg.started_at) >= interval '60 minutes' AS over_1h
       FROM work_activity_segments seg
       JOIN users u ON u.id = seg.user_id
       WHERE seg.tenant_id = $1 AND seg.state = 'on_break' AND seg.started_at >= $2 AND seg.started_at < $3
       ORDER BY seg.started_at DESC
       LIMIT 100`,
      [t, a, b]
    ),
    rows(
      `SELECT u.id, u.full_name, u.role,
              (SELECT s.state FROM work_activity_sessions s WHERE s.user_id=u.id AND s.ended_at IS NULL AND s.last_heartbeat_at > now() - interval '3 minutes' ORDER BY s.last_heartbeat_at DESC LIMIT 1) AS current_state,
              (SELECT seg.break_kind FROM work_activity_segments seg WHERE seg.user_id=u.id AND seg.ended_at IS NULL AND seg.state='on_break' ORDER BY seg.started_at DESC LIMIT 1) AS current_break_kind,
              COALESCE((SELECT sum(d.active_sec)::int FROM work_activity_daily d WHERE d.user_id=u.id AND d.tenant_id=$1 AND d.day >= $2::date AND d.day < $3::date), 0) AS active_sec,
              COALESCE((SELECT sum(COALESCE(d.break_sec,0))::int FROM work_activity_daily d WHERE d.user_id=u.id AND d.tenant_id=$1 AND d.day >= $2::date AND d.day < $3::date), 0) AS break_sec,
              COALESCE((SELECT sum(d.idle_sec)::int FROM work_activity_daily d WHERE d.user_id=u.id AND d.tenant_id=$1 AND d.day >= $2::date AND d.day < $3::date), 0) AS idle_sec,
              COALESCE((SELECT sum(d.away_sec)::int FROM work_activity_daily d WHERE d.user_id=u.id AND d.tenant_id=$1 AND d.day >= $2::date AND d.day < $3::date), 0) AS away_sec,
              (SELECT count(*)::int FROM leads l WHERE l.assigned_to=u.id AND l.deleted_at IS NULL) AS leads,
              (SELECT count(*)::int FROM leads l JOIN pipeline_stages st ON st.tenant_id=l.tenant_id AND st.slug=l.stage WHERE l.assigned_to=u.id AND st.is_won AND l.converted_at>=$2 AND l.converted_at<$3) AS won,
              (SELECT count(*)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.started_at>=$2 AND c.started_at<$3) AS calls,
              (SELECT count(*)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.outcome='connected' AND c.started_at>=$2 AND c.started_at<$3) AS connected,
              (SELECT COALESCE(sum(c.duration_sec),0)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.started_at>=$2 AND c.started_at<$3) AS talk_sec,
              (SELECT count(*)::int FROM whatsapp_messages m WHERE m.sent_by=u.id AND m.created_at>=$2 AND m.created_at<$3) AS wa_sent,
              (SELECT count(*)::int FROM reminders rm WHERE rm.assigned_to=u.id AND rm.status='completed' AND rm.created_at>=$2 AND rm.created_at<$3) AS tasks_done,
              (SELECT round(avg(p.score))::int FROM agent_call_performance p WHERE p.agent_id=u.id AND p.created_at>=$2 AND p.created_at<$3) AS ai_score
       FROM users u
       WHERE u.tenant_id=$1 AND u.is_active
       ORDER BY active_sec DESC, calls DESC, u.full_name`,
      [t, a, b]
    ),
  ]);
  const totals = daily.reduce(
    (tot, d) => ({
      active: tot.active + (d.active_sec || 0),
      breaks: tot.breaks + (d.break_sec || 0),
      idle: tot.idle + (d.idle_sec || 0),
      away: tot.away + (d.away_sec || 0),
      tabs: tot.tabs + (d.tab_switches || 0),
    }),
    { active: 0, breaks: 0, idle: 0, away: 0, tabs: 0 }
  );
  res.json({ online, daily, breaks, teamPerformance, totals });
}));
r.get("/audit", need("admin", "sub_admin"), wrap(async (req, res) => { const [a, b] = range(req); const p = [req.user.tid, a, b]; let w = ""; if (req.query.q) { p.push(`%${req.query.q}%`); w = ` AND (action ILIKE $4 OR entity ILIKE $4 OR user_name ILIKE $4)`; }
  res.json(await rows(`SELECT * FROM audit_log WHERE tenant_id=$1 AND created_at>=$2 AND created_at<$3${w} ORDER BY created_at DESC LIMIT 500`, p)); }));
r.get("/pulse.csv", wrap(async (req, res) => { const [a, b] = range(req); res.type("text/csv").send(toCsv(["stage", "n"], await rows("SELECT stage, count(*)::int n FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND created_at>=$2 AND created_at<$3 GROUP BY stage", [req.user.tid, a, b]))); }));
export default r;
