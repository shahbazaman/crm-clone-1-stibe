import { Router } from "express";
import { one, rows, wrap, range } from "../util.js";
import { balance } from "../integrations/meta.js";
import { isManager } from "../auth.js";
import { cacheWrap } from "../redis.js";

const r = Router();
const SC = `LEFT JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage`;

r.get(
  "/overview",
  wrap(async (req, res) => {
    const [a, b] = range(req);
    const t = req.user.tid;
    const manager = isManager(req.user);
    const scope = manager ? "all" : req.user.uid;
    const uid = manager ? null : req.user.uid;

    const data = await cacheWrap(
      t,
      `ov:${scope}:${a.toISOString()}:${b.toISOString()}`,
      45,
      async () => {
        const [
          k,
          calls,
          rev,
          sources,
          funnel,
          rem,
          wa,
          workAct,
          leaderboard,
          recentCalls,
          unassignedRow,
          ads,
        ] = await Promise.all([
          one(
            `SELECT
              count(*) FILTER (WHERE l.created_at>=$2 AND l.created_at<$3)::int new_leads,
              count(*) FILTER (WHERE l.created_at>=date_trunc('day',now()))::int today_new,
              count(*) FILTER (WHERE NOT COALESCE(s.is_won,false) AND NOT COALESCE(s.is_lost,false))::int open_pipeline,
              count(*) FILTER (WHERE s.is_won AND l.converted_at>=$2 AND l.converted_at<$3)::int closed,
              count(*) FILTER (WHERE l.stage='new_inquiry')::int new_enquiry
            FROM leads l ${SC}
            WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND ($4::uuid IS NULL OR l.assigned_to=$4)`,
            [t, a, b, uid]
          ),
          one(
            "SELECT count(*)::int total, count(*) FILTER (WHERE outcome='connected')::int connected, COALESCE(sum(duration_sec),0)::int talk FROM exotel_call_logs WHERE tenant_id=$1 AND started_at>=$2 AND started_at<$3",
            [t, a, b]
          ),
          one(
            "SELECT COALESCE(sum(paid),0)::float revenue FROM fee_admission_records WHERE tenant_id=$1 AND admission_date>=$2::date AND admission_date<$3::date",
            [t, a, b]
          ),
          rows(
            `SELECT l.source, count(*)::int n
            FROM leads l
            WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND l.created_at>=$2 AND l.created_at<$3
              AND ($4::uuid IS NULL OR l.assigned_to=$4)
            GROUP BY 1 ORDER BY n DESC`,
            [t, a, b, uid]
          ),
          rows(
            `WITH stage_counts AS (
              SELECT l.stage, count(*)::int AS n
              FROM leads l
              WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND ($2::uuid IS NULL OR l.assigned_to=$2)
              GROUP BY l.stage
            )
            SELECT s.slug, s.label, s.color, COALESCE(sc.n, 0)::int AS n
            FROM pipeline_stages s
            LEFT JOIN stage_counts sc ON sc.stage=s.slug
            WHERE s.tenant_id=$1
            ORDER BY s.position`,
            [t, uid]
          ),
          one(
            "SELECT count(*) FILTER (WHERE status='pending')::int pending, count(*) FILTER (WHERE status='pending' AND due_at::date=current_date)::int due_today, count(*) FILTER (WHERE status='pending' AND due_at<now())::int overdue, count(*) FILTER (WHERE status='pending' AND type='follow_up' AND due_at::date=current_date)::int followups_today, count(*) FILTER (WHERE status='pending' AND type='meeting' AND due_at>=now() AND due_at<now()+interval '7 days')::int meetings_7d FROM reminders WHERE tenant_id=$1",
            [t]
          ),
          one(
            "SELECT count(DISTINCT wa_number) FILTER (WHERE direction='in' AND NOT is_read)::int unread_chats, count(*) FILTER (WHERE direction='in' AND NOT is_read)::int unread, count(*) FILTER (WHERE direction='in' AND created_at>=$2 AND created_at<$3)::int inbound, count(*) FILTER (WHERE direction='out' AND created_at>=$2 AND created_at<$3)::int outbound, count(DISTINCT wa_number)::int conversations FROM whatsapp_messages WHERE tenant_id=$1",
            [t, a, b]
          ),
          one(
            "SELECT (SELECT count(DISTINCT user_id)::int FROM work_activity_sessions WHERE tenant_id=$1 AND ended_at IS NULL AND last_heartbeat_at>now()-interval '5 minutes') online, COALESCE((SELECT sum(active_sec)::int FROM work_activity_daily WHERE tenant_id=$1 AND day>=$2::date AND day<$3::date),0) active_sec",
            [t, a, b]
          ),
          rows(
            `WITH l_stats AS (
              SELECT l.assigned_to AS uid,
                count(*) FILTER (WHERE l.created_at>=$2 AND l.created_at<$3)::int AS leads,
                count(*) FILTER (WHERE s.is_won AND l.converted_at>=$2 AND l.converted_at<$3)::int AS won
              FROM leads l ${SC}
              WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND l.assigned_to IS NOT NULL
                AND ((l.created_at>=$2 AND l.created_at<$3) OR (l.converted_at>=$2 AND l.converted_at<$3))
              GROUP BY l.assigned_to
            ),
            c_stats AS (
              SELECT c.agent_id AS uid,
                count(*)::int AS calls,
                COALESCE(sum(c.duration_sec),0)::int AS talk_sec
              FROM exotel_call_logs c
              WHERE c.tenant_id=$1 AND c.started_at>=$2 AND c.started_at<$3 AND c.agent_id IS NOT NULL
              GROUP BY c.agent_id
            )
            SELECT u.id, u.full_name, u.role,
              COALESCE(ls.leads,0)::int AS leads,
              COALESCE(ls.won,0)::int AS won,
              COALESCE(cs.calls,0)::int AS calls,
              COALESCE(cs.talk_sec,0)::int AS talk_sec
            FROM users u
            LEFT JOIN l_stats ls ON ls.uid=u.id
            LEFT JOIN c_stats cs ON cs.uid=u.id
            WHERE u.tenant_id=$1 AND u.is_active
            ORDER BY won DESC, leads DESC, u.full_name
            LIMIT 8`,
            [t, a, b]
          ),
          rows(
            `WITH latest AS (
              SELECT c.lead_id, c.from_number, c.to_number, c.started_at
              FROM exotel_call_logs c
              WHERE c.tenant_id=$1 AND c.outcome='connected'
              ORDER BY c.started_at DESC
              LIMIT 500
            )
            SELECT l.id lead_id, l.name lead_name, COALESCE(l.phone, c.from_number, c.to_number) phone, l.stage,
              count(*)::int calls_count, max(c.started_at) last_call_at
            FROM latest c
            LEFT JOIN leads l ON l.id=c.lead_id AND l.deleted_at IS NULL
            GROUP BY l.id, l.name, COALESCE(l.phone, c.from_number, c.to_number), l.stage
            ORDER BY last_call_at DESC
            LIMIT 8`,
            [t]
          ),
          one(
            "SELECT count(*)::int n FROM leads WHERE tenant_id=$1 AND assigned_to IS NULL AND deleted_at IS NULL",
            [t]
          ),
          balance(t),
        ]);

        const top = leaderboard[0] ? { full_name: leaderboard[0].full_name, won: leaderboard[0].won } : null;
        return {
          ...k,
          conversion: k.new_leads ? +((100 * k.closed) / k.new_leads).toFixed(1) : 0,
          calls,
          revenue: rev.revenue,
          sources,
          funnel,
          reminders: rem,
          whatsapp: wa,
          work_activity: workAct,
          leaderboard,
          recent_calls: recentCalls,
          topPerformer: top,
          unassigned: unassignedRow.n,
          ads,
        };
      },
      req.query.nocache === "1"
    );
    res.json(data);
  })
);

r.get(
  "/marketing",
  wrap(async (req, res) => {
    const [a, b] = range(req);
    const t = req.user.tid;
    const data = await cacheWrap(
      t,
      `mkt:${a.toISOString()}:${b.toISOString()}`,
      45,
      async () => {
        const [k, missedRow, revRow, top, rem, trend, campaigns, waRow, ads] = await Promise.all([
          one(
            `SELECT count(*) FILTER (WHERE l.created_at>=$2 AND l.created_at<$3)::int total_leads,
              count(*) FILTER (WHERE l.source='whatsapp' AND l.created_at>=$2 AND l.created_at<$3)::int whatsapp_leads,
              count(*) FILTER (WHERE s.is_won AND l.converted_at>=$2 AND l.converted_at<$3)::int closed,
              count(*) FILTER (WHERE s.is_won AND l.converted_at>=date_trunc('day',now()))::int closed_today,
              count(*) FILTER (WHERE l.stage='new_inquiry')::int new_enquiry,
              count(*) FILTER (WHERE l.routed_from IS NOT NULL AND l.created_at>=$2 AND l.created_at<$3)::int routed_leads
            FROM leads l ${SC}
            WHERE l.tenant_id=$1 AND l.deleted_at IS NULL`,
            [t, a, b]
          ),
          one(
            "SELECT count(*)::int n FROM exotel_call_logs WHERE tenant_id=$1 AND outcome<>'connected' AND started_at>=$2 AND started_at<$3",
            [t, a, b]
          ),
          one(
            "SELECT COALESCE(sum(paid),0)::float r FROM fee_admission_records WHERE tenant_id=$1 AND admission_date>=$2::date AND admission_date<$3::date",
            [t, a, b]
          ),
          one(
            `SELECT u.full_name FROM leads l JOIN users u ON u.id=l.assigned_to ${SC} WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND s.is_won AND l.converted_at>=$2 AND l.converted_at<$3 GROUP BY u.id ORDER BY count(*) DESC LIMIT 1`,
            [t, a, b]
          ),
          one(
            "SELECT count(*) FILTER (WHERE status='pending' AND due_at::date=current_date)::int due_today, count(*) FILTER (WHERE status='pending' AND due_at<now())::int overdue FROM reminders WHERE tenant_id=$1",
            [t]
          ),
          rows(
            `WITH days AS (
              SELECT d::date AS day FROM generate_series($2::date, GREATEST($2::date, ($3::date - 1)), '1 day'::interval) d
            ),
            l_agg AS (
              SELECT created_at::date AS day, count(*)::int AS n
              FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND created_at>=$2 AND created_at<$3
              GROUP BY 1
            ),
            w_agg AS (
              SELECT created_at::date AS day, count(DISTINCT wa_number)::int AS n
              FROM whatsapp_messages WHERE tenant_id=$1 AND direction='in' AND created_at>=$2 AND created_at<$3
              GROUP BY 1
            )
            SELECT to_char(days.day, 'YYYY-MM-DD') AS day, COALESCE(l_agg.n,0) AS leads, COALESCE(w_agg.n,0) AS chats
            FROM days LEFT JOIN l_agg USING (day) LEFT JOIN w_agg USING (day)
            ORDER BY days.day`,
            [t, a, b]
          ),
          rows(
            "SELECT COALESCE(campaign,'(none)') campaign, count(*)::int leads FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND created_at>=$2 AND created_at<$3 GROUP BY 1 ORDER BY 2 DESC LIMIT 20",
            [t, a, b]
          ),
          one(
            "SELECT count(DISTINCT wa_number)::int n FROM whatsapp_messages WHERE tenant_id=$1 AND created_at>=$2 AND created_at<$3",
            [t, a, b]
          ),
          balance(t),
        ]);
        return {
          summary: {
            ...k,
            conversion_rate: k.total_leads ? +((100 * k.closed) / k.total_leads).toFixed(1) : 0,
            missed_calls: missedRow.n,
            revenue: revRow.r,
            top_performer: top?.full_name || "—",
          },
          reminders: rem,
          leads_vs_messages: { leads: k.total_leads, messages: waRow.n },
          trend,
          campaigns,
          ads,
        };
      },
      req.query.nocache === "1"
    );
    res.json(data);
  })
);

r.get(
  "/sales",
  wrap(async (req, res) => {
    const [a, b] = range(req);
    const t = req.user.tid;
    const span = b - a;
    const pa = new Date(a - span);
    const data = await cacheWrap(
      t,
      `sales:${a.toISOString()}:${b.toISOString()}`,
      45,
      async () => {
        const m = (f, t2) =>
          one(
            `SELECT
              (SELECT count(*)::int FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND created_at>=$2 AND created_at<$3) leads,
              (SELECT count(DISTINCT wa_number)::int FROM whatsapp_messages WHERE tenant_id=$1 AND direction='in' AND created_at>=$2 AND created_at<$3) chats,
              (SELECT count(*)::int FROM exotel_call_logs WHERE tenant_id=$1 AND started_at>=$2 AND started_at<$3) calls,
              (SELECT count(*)::int FROM fee_admission_records WHERE tenant_id=$1 AND admission_date>=$2::date AND admission_date<$3::date) admissions,
              (SELECT COALESCE(sum(paid),0)::float FROM fee_admission_records WHERE tenant_id=$1 AND admission_date>=$2::date AND admission_date<$3::date) revenue`,
            [t, f, t2]
          );

        const [
          cur,
          prev,
          hotRow,
          overdueRow,
          inactiveRow,
          waUnRow,
          alerts,
          fn,
          trend,
          channels,
          lifecycle,
          counselors,
          heatmap,
          aging,
          callOutcomes,
          liveInquiries,
          mtd,
          vel,
          ads,
        ] = await Promise.all([
          m(a, b),
          m(pa, a),
          one(
            "SELECT count(*)::int n FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND priority IN ('high','urgent')",
            [t]
          ),
          one(
            "SELECT count(*)::int n FROM reminders WHERE tenant_id=$1 AND status='pending' AND due_at<now()",
            [t]
          ),
          one(
            "SELECT count(*)::int n FROM leads l " +
              SC +
              " WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND NOT COALESCE(s.is_won,false) AND NOT COALESCE(s.is_lost,false) AND COALESCE(l.last_activity_at,l.created_at)<now()-interval '72 hours'",
            [t]
          ),
          one(
            "SELECT count(DISTINCT wa_number)::int n FROM whatsapp_messages WHERE tenant_id=$1 AND direction='in' AND NOT is_read",
            [t]
          ),
          rows(
            "SELECT l.id,l.name,r.due_at FROM reminders r JOIN leads l ON l.id=r.lead_id WHERE r.tenant_id=$1 AND r.status='pending' AND r.due_at<now() ORDER BY r.due_at DESC LIMIT 5",
            [t]
          ),
          one(
            `SELECT count(*)::int created, count(*) FILTER (WHERE l.stage<>'new_inquiry')::int contacted, count(*) FILTER (WHERE l.stage IN ('demo_registered','demo_scheduled','demo_success'))::int demo, count(*) FILTER (WHERE s.is_won)::int converted FROM leads l ${SC} WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND l.created_at>=$2 AND l.created_at<$3`,
            [t, a, b]
          ),
          rows(
            `WITH days AS (
              SELECT d::date AS day FROM generate_series($2::date, GREATEST($2::date, ($3::date - 1)), '1 day'::interval) d
            ),
            l_agg AS (
              SELECT created_at::date AS day, count(*)::int AS n FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND created_at>=$2 AND created_at<$3 GROUP BY 1
            ),
            w_agg AS (
              SELECT created_at::date AS day, count(DISTINCT wa_number)::int AS n FROM whatsapp_messages WHERE tenant_id=$1 AND created_at>=$2 AND created_at<$3 GROUP BY 1
            ),
            c_agg AS (
              SELECT started_at::date AS day, count(*)::int AS n FROM exotel_call_logs WHERE tenant_id=$1 AND started_at>=$2 AND started_at<$3 GROUP BY 1
            ),
            conv_agg AS (
              SELECT l.converted_at::date AS day, count(*)::int AS n FROM leads l ${SC} WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND s.is_won AND l.converted_at>=$2 AND l.converted_at<$3 GROUP BY 1
            ),
            r_agg AS (
              SELECT admission_date AS day, COALESCE(sum(paid),0)::float AS rev FROM fee_admission_records WHERE tenant_id=$1 AND admission_date>=$2::date AND admission_date<$3::date GROUP BY 1
            )
            SELECT to_char(days.day, 'YYYY-MM-DD') AS day,
              COALESCE(l_agg.n,0) AS leads,
              COALESCE(w_agg.n,0) AS chats,
              COALESCE(c_agg.n,0) AS calls,
              COALESCE(conv_agg.n,0) AS conversions,
              COALESCE(r_agg.rev,0)::float AS revenue
            FROM days
            LEFT JOIN l_agg USING (day)
            LEFT JOIN w_agg USING (day)
            LEFT JOIN c_agg USING (day)
            LEFT JOIN conv_agg USING (day)
            LEFT JOIN r_agg USING (day)
            ORDER BY days.day`,
            [t, a, b]
          ),
          rows(
            `WITH l_base AS (
              SELECT l.id, l.source, COALESCE(s.is_won,false) AS is_won
              FROM leads l ${SC}
              WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND l.created_at>=$2 AND l.created_at<$3
            ),
            l_agg AS (
              SELECT source, count(*)::int AS leads, count(*) FILTER (WHERE is_won)::int AS conv
              FROM l_base GROUP BY source
            ),
            w_agg AS (
              SELECT lb.source, count(DISTINCT w.wa_number)::int AS chats
              FROM l_base lb
              JOIN whatsapp_messages w ON w.tenant_id=$1 AND w.lead_id=lb.id
              GROUP BY lb.source
            )
            SELECT la.source, la.leads, COALESCE(wa.chats,0)::int AS chats, la.conv
            FROM l_agg la LEFT JOIN w_agg wa USING (source)
            ORDER BY la.leads DESC`,
            [t, a, b]
          ),
          rows(
            `WITH stage_counts AS (
              SELECT l.stage, count(*)::int AS n
              FROM leads l WHERE l.tenant_id=$1 AND l.deleted_at IS NULL GROUP BY l.stage
            )
            SELECT s.slug, s.label, s.color, COALESCE(sc.n,0)::int AS n
            FROM pipeline_stages s LEFT JOIN stage_counts sc ON sc.stage=s.slug
            WHERE s.tenant_id=$1 ORDER BY s.position`,
            [t]
          ),
          rows(
            `WITH l_stats AS (
              SELECT l.assigned_to AS uid,
                count(*) FILTER (WHERE l.created_at>=$2 AND l.created_at<$3)::int AS leads,
                count(*) FILTER (WHERE s.is_won AND l.converted_at>=$2 AND l.converted_at<$3)::int AS conv
              FROM leads l ${SC}
              WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND l.assigned_to IS NOT NULL
                AND ((l.created_at>=$2 AND l.created_at<$3) OR (l.converted_at>=$2 AND l.converted_at<$3))
              GROUP BY l.assigned_to
            ),
            w_stats AS (
              SELECT l.assigned_to AS uid, count(DISTINCT w.wa_number)::int AS chats
              FROM whatsapp_messages w
              JOIN leads l ON l.id=w.lead_id AND l.tenant_id=$1 AND l.deleted_at IS NULL
              WHERE w.tenant_id=$1 AND w.created_at>=$2 AND w.created_at<$3 AND l.assigned_to IS NOT NULL
              GROUP BY l.assigned_to
            ),
            r_stats AS (
              SELECT associate_id AS uid, COALESCE(sum(paid),0)::float AS revenue
              FROM fee_admission_records
              WHERE tenant_id=$1 AND admission_date>=$2::date AND admission_date<$3::date AND associate_id IS NOT NULL
              GROUP BY associate_id
            )
            SELECT u.id, u.full_name,
              COALESCE(ls.leads,0)::int AS leads,
              COALESCE(ws.chats,0)::int AS chats,
              COALESCE(ls.conv,0)::int AS conv,
              COALESCE(rs.revenue,0)::float AS revenue
            FROM users u
            LEFT JOIN l_stats ls ON ls.uid=u.id
            LEFT JOIN w_stats ws ON ws.uid=u.id
            LEFT JOIN r_stats rs ON rs.uid=u.id
            WHERE u.tenant_id=$1 AND u.is_active
            ORDER BY conv DESC, leads DESC
            LIMIT 12`,
            [t, a, b]
          ),
          rows(
            `SELECT extract(dow FROM (started_at AT TIME ZONE 'Asia/Kolkata'))::int dow,
              CASE WHEN extract(hour FROM (started_at AT TIME ZONE 'Asia/Kolkata'))<12 THEN '09-12'
                   WHEN extract(hour FROM (started_at AT TIME ZONE 'Asia/Kolkata'))<16 THEN '12-16' ELSE '16-20' END slot,
              count(*)::int total, count(*) FILTER (WHERE outcome='connected')::int connected
            FROM exotel_call_logs WHERE tenant_id=$1 AND started_at>=$2 AND started_at<$3 GROUP BY 1,2`,
            [t, a, b]
          ),
          one(
            `SELECT
              count(*) FILTER (WHERE now()-COALESCE(l.last_activity_at,l.created_at)<interval '3 days')::int d0_2,
              count(*) FILTER (WHERE now()-COALESCE(l.last_activity_at,l.created_at)>=interval '3 days' AND now()-COALESCE(l.last_activity_at,l.created_at)<interval '8 days')::int d3_7,
              count(*) FILTER (WHERE now()-COALESCE(l.last_activity_at,l.created_at)>=interval '8 days' AND now()-COALESCE(l.last_activity_at,l.created_at)<interval '15 days')::int d8_14,
              count(*) FILTER (WHERE now()-COALESCE(l.last_activity_at,l.created_at)>=interval '15 days')::int d15_plus
            FROM leads l ${SC}
            WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND NOT COALESCE(s.is_won,false) AND NOT COALESCE(s.is_lost,false)`,
            [t]
          ),
          rows(
            "SELECT outcome, count(*)::int n FROM exotel_call_logs WHERE tenant_id=$1 AND started_at>=$2 AND started_at<$3 GROUP BY 1 ORDER BY n DESC",
            [t, a, b]
          ),
          rows(
            "SELECT l.id, l.name, l.phone, l.source, l.stage, l.created_at, u.full_name owner FROM leads l LEFT JOIN users u ON u.id=l.assigned_to WHERE l.tenant_id=$1 AND l.deleted_at IS NULL ORDER BY l.created_at DESC LIMIT 8",
            [t]
          ),
          one(
            "SELECT count(*)::int admissions, COALESCE(sum(paid),0)::float revenue FROM fee_admission_records WHERE tenant_id=$1 AND admission_date>=date_trunc('month',now())",
            [t]
          ),
          rows(
            `WITH l_win AS (
              SELECT id, assigned_to, created_at, last_activity_at
              FROM leads
              WHERE tenant_id=$1 AND deleted_at IS NULL AND assigned_to IS NOT NULL AND created_at>=$2 AND created_at<$3
            ),
            fc AS (
              SELECT c.lead_id, min(c.started_at) AS first_call
              FROM exotel_call_logs c
              JOIN l_win lw ON lw.id=c.lead_id
              WHERE c.tenant_id=$1
              GROUP BY c.lead_id
            )
            SELECT u.full_name, avg(extract(epoch FROM (COALESCE(fc.first_call, lw.last_activity_at) - lw.created_at))/60)::float avg_min
            FROM l_win lw
            JOIN users u ON u.id=lw.assigned_to
            LEFT JOIN fc ON fc.lead_id=lw.id
            WHERE COALESCE(fc.first_call, lw.last_activity_at) > lw.created_at
            GROUP BY u.id, u.full_name
            ORDER BY avg_min`,
            [t, a, b]
          ),
          balance(t),
        ]);

        const hot = hotRow.n;
        const overdue = overdueRow.n;
        const inactive = inactiveRow.n;
        const waUn = waUnRow.n;
        const avgVel = vel.length ? +(vel.reduce((s, x) => s + x.avg_min, 0) / vel.length).toFixed(1) : null;
        return {
          cur,
          prev,
          alerts: { hot, overdue, inactive, waUnanswered: waUn, total: hot + overdue + inactive + waUn, recent: alerts },
          funnel: fn,
          velocity: { avg_min: avgVel, fastest: vel[0] || null, slowest: vel[vel.length - 1] || null },
          forecast_mtd: mtd,
          trend,
          channels,
          lifecycle,
          counselors: counselors.map((c) => ({
            ...c,
            conv_pct: c.leads ? +((100 * c.conv) / c.leads).toFixed(1) : 0,
            score: +(c.conv * 25 + (c.leads ? (100 * c.conv) / c.leads : 0)).toFixed(1),
          })),
          heatmap,
          aging,
          call_outcomes: callOutcomes,
          wa_stats: {
            total_chats: cur.chats,
            unread: waUn,
            chat_to_conv_pct: cur.chats ? +((100 * cur.admissions) / cur.chats).toFixed(1) : 0,
          },
          live_inquiries: liveInquiries,
          ads,
        };
      },
      req.query.nocache === "1"
    );
    res.json(data);
  })
);

r.get(
  "/forecast",
  wrap(async (req, res) => {
    const t = req.user.tid;
    const data = await cacheWrap(
      t,
      "forecast",
      45,
      async () => {
        const [avgRow, hist, stages, mtd, trend, wonLostTrend] = await Promise.all([
          one("SELECT COALESCE(avg(total),0)::float v FROM fee_admission_records WHERE tenant_id=$1 AND total>0", [t]),
          one(
            `SELECT count(*) FILTER (WHERE s.is_won)::int won, count(*)::int total FROM leads l ${SC} WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND l.created_at>now()-interval '12 months'`,
            [t]
          ),
          rows(
            `WITH stage_counts AS (
              SELECT l.stage, count(*)::int AS leads, count(*) FILTER (WHERE l.converted_at IS NOT NULL)::int AS won_hist
              FROM leads l WHERE l.tenant_id=$1 AND l.deleted_at IS NULL GROUP BY l.stage
            )
            SELECT s.label, s.slug, CASE WHEN s.is_won THEN 'won' WHEN s.is_lost THEN 'lost' ELSE 'open' END grp,
              COALESCE(sc.leads,0)::int AS leads, COALESCE(sc.won_hist,0)::int AS won_hist
            FROM pipeline_stages s LEFT JOIN stage_counts sc ON sc.stage=s.slug
            WHERE s.tenant_id=$1 ORDER BY s.position`,
            [t]
          ),
          one(
            "SELECT count(*)::int n, COALESCE(sum(paid),0)::float rev FROM fee_admission_records WHERE tenant_id=$1 AND admission_date>=date_trunc('month',now())",
            [t]
          ),
          rows(
            "SELECT to_char(date_trunc('month',admission_date),'Mon YY') m, count(*)::int admissions, COALESCE(sum(paid),0)::float revenue FROM fee_admission_records WHERE tenant_id=$1 AND admission_date>now()-interval '12 months' GROUP BY date_trunc('month',admission_date) ORDER BY date_trunc('month',admission_date)",
            [t]
          ),
          rows(
            `SELECT to_char(date_trunc('month',l.created_at),'Mon YY') m,
              count(*) FILTER (WHERE s.is_won)::int won,
              count(*) FILTER (WHERE s.is_lost)::int lost
            FROM leads l ${SC}
            WHERE l.tenant_id=$1 AND l.deleted_at IS NULL AND l.created_at>now()-interval '6 months'
            GROUP BY date_trunc('month',l.created_at) ORDER BY date_trunc('month',l.created_at)`,
            [t]
          ),
        ]);
        const avg = avgRow.v;
        const rate = hist.total ? hist.won / hist.total : 0;
        const open = stages
          .filter((s) => s.grp === "open")
          .map((s) => ({
            ...s,
            win_pct: +(rate * 100).toFixed(1),
            weighted: +(s.leads * rate).toFixed(1),
            weighted_revenue: Math.round(s.leads * rate * avg),
          }));
        return {
          avgAdmission: avg,
          conversion12m: +(rate * 100).toFixed(1),
          openPipeline: open.reduce((s, x) => s + x.leads, 0),
          weightedAdmissions: +open.reduce((s, x) => s + x.weighted, 0).toFixed(0),
          weightedRevenue: open.reduce((s, x) => s + x.weighted_revenue, 0),
          mtd,
          stages: open,
          trend,
          wonLostTrend,
        };
      },
      req.query.nocache === "1"
    );
    res.json(data);
  })
);

export default r;
