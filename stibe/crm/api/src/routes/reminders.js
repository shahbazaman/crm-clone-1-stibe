import { Router } from "express";
import { q, one, rows, wrap, bad, audit, logActivity, range, paginate } from "../util.js";
import { isManager } from "../auth.js";
import { syncGoogleCalendar, saveGoogleCalendarConnection } from "../integrations/google.js";
import { cacheWrap, invalidateTenantCache } from "../redis.js";

const r = Router();

function filt(req) {
  const p = [req.user.tid];
  const w = ["r.tenant_id=$1"];
  const f = req.query;
  const add = (s, v) => {
    p.push(v);
    w.push(s.replaceAll("?", "$" + p.length));
  };
  if (!isManager(req.user)) add("r.assigned_to=?", req.user.uid);
  else if (f.assigned) add("r.assigned_to=?", f.assigned);
  if (f.status && f.status !== "all") add("r.status=?", f.status);
  if (f.filter === "overdue") w.push("r.status='pending' AND r.due_at<now()");
  if (f.type) add("r.type=?", f.type);
  if (f.day && /^\d{4}-\d{2}-\d{2}$/.test(String(f.day))) {
    add("(r.due_at AT TIME ZONE 'Asia/Kolkata')::date=?", String(f.day));
  }
  if (f.q) add("(r.title ILIKE ? OR r.description ILIKE ?)", `%${f.q}%`);
  return [w.join(" AND "), p];
}

function getWeekBounds(rawStart) {
  let base;
  if (rawStart && /^\d{4}-\d{2}-\d{2}$/.test(String(rawStart))) {
    base = new Date(`${rawStart}T00:00:00+05:30`);
  } else {
    const nowIst = new Date(Date.now() + 5.5 * 3600e3);
    const isoDay = (nowIst.getUTCDay() + 6) % 7; // 0 = Mon, 6 = Sun
    nowIst.setUTCDate(nowIst.getUTCDate() - isoDay);
    const y = nowIst.getUTCFullYear();
    const m = String(nowIst.getUTCMonth() + 1).padStart(2, "0");
    const d = String(nowIst.getUTCDate()).padStart(2, "0");
    base = new Date(`${y}-${m}-${d}T00:00:00+05:30`);
  }
  const end = new Date(base.getTime() + 7 * 86400e3);
  const pad = (n) => String(n).padStart(2, "0");
  const startIst = new Date(base.getTime() + 5.5 * 3600e3);
  const startYmd = `${startIst.getUTCFullYear()}-${pad(startIst.getUTCMonth() + 1)}-${pad(startIst.getUTCDate())}`;
  return { start: base, end, startYmd };
}

r.get(
  "/",
  wrap(async (req, res) => {
    const [w, p] = filt(req);
    const { limit: lim, offset: off } = paginate(req, 25, 100);
    const [data, tot] = await Promise.all([
      rows(
        `SELECT r.*, l.name lead_name, u.full_name assignee_name
         FROM reminders r
         LEFT JOIN leads l ON l.id=r.lead_id
         LEFT JOIN users u ON u.id=r.assigned_to
         WHERE ${w}
         ORDER BY r.due_at ASC
         LIMIT $${p.length + 1} OFFSET $${p.length + 2}`,
        [...p, lim, off]
      ),
      one(`SELECT count(*)::int n FROM reminders r WHERE ${w}`, p),
    ]);
    res.json({ data, total: tot.n });
  })
);

r.get(
  "/summary",
  wrap(async (req, res) =>
    res.json(
      await one(
        `SELECT count(*) FILTER (WHERE status='pending')::int pending,
                count(*) FILTER (WHERE status='pending' AND due_at<now())::int overdue,
                count(*) FILTER (WHERE status='pending' AND due_at::date=current_date)::int due_today
         FROM reminders
         WHERE tenant_id=$1 ${isManager(req.user) ? "" : "AND assigned_to=$2"}`,
        isManager(req.user) ? [req.user.tid] : [req.user.tid, req.user.uid]
      )
    )
  )
);

/** 7-day Monday..Sunday reminder progress strip (own or tenant/team). */
r.get(
  "/week",
  wrap(async (req, res) => {
    const t = req.user.tid;
    const manager = isManager(req.user);
    const scope = !manager ? req.user.uid : req.query.scope === "me" ? req.user.uid : req.query.scope || "all";
    const wantTeam = manager && req.query.team === "1";
    const { start, end, startYmd } = getWeekBounds(req.query.start);

    const cacheKey = `remwk:${scope}:${wantTeam ? 1 : 0}:${startYmd}`;
    const payload = await cacheWrap(
      t,
      cacheKey,
      30,
      async () => {
        const uidFilter =
          scope === "all" ? null : /^[0-9a-f-]{36}$/i.test(String(scope)) ? String(scope) : req.user.uid;
        const dayRows = await rows(
          `WITH days AS (
             SELECT generate_series($2::date, ($2::date + 6), '1 day'::interval)::date AS d
           ),
           agg AS (
             SELECT (due_at AT TIME ZONE 'Asia/Kolkata')::date AS d,
                    count(*) FILTER (WHERE status<>'cancelled')::int AS total,
                    count(*) FILTER (WHERE status='completed')::int AS completed
             FROM reminders
             WHERE tenant_id=$1
               AND due_at >= $3::timestamptz
               AND due_at < $4::timestamptz
               AND ($5::uuid IS NULL OR assigned_to=$5)
             GROUP BY 1
           )
           SELECT to_char(days.d, 'YYYY-MM-DD') AS date,
                  COALESCE(agg.total, 0)::int AS total,
                  COALESCE(agg.completed, 0)::int AS completed
           FROM days LEFT JOIN agg USING (d)
           ORDER BY days.d`,
          [t, startYmd, start.toISOString(), end.toISOString(), uidFilter]
        );

        let team = [];
        if (wantTeam) {
          const teamRows = await rows(
            `SELECT assigned_to AS user_id,
                    to_char((due_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS date,
                    count(*) FILTER (WHERE status<>'cancelled')::int AS total,
                    count(*) FILTER (WHERE status='completed')::int AS completed
             FROM reminders
             WHERE tenant_id=$1 AND assigned_to IS NOT NULL AND due_at >= $2::timestamptz AND due_at < $3::timestamptz
             GROUP BY 1, 2`,
            [t, start.toISOString(), end.toISOString()]
          );
          const map = new Map();
          for (const row of teamRows) {
            if (!map.has(row.user_id)) map.set(row.user_id, {});
            map.get(row.user_id)[row.date] = { total: row.total, completed: row.completed };
          }
          team = Array.from(map.entries()).map(([user_id, byDate]) => ({
            user_id,
            days: dayRows.map((dr) => ({
              date: dr.date,
              total: byDate[dr.date]?.total || 0,
              completed: byDate[dr.date]?.completed || 0,
            })),
          }));
        }

        const total = dayRows.reduce((s, d) => s + d.total, 0);
        const completed = dayRows.reduce((s, d) => s + d.completed, 0);
        return { weekStart: startYmd, total, completed, days: dayRows, team };
      },
      req.query.nocache === "1"
    );
    res.json(payload);
  })
);

r.post(
  "/",
  wrap(async (req, res) => {
    const b = req.body;
    if (!b.title || !b.due_at) throw bad("Title and due date required");
    const x = await one(
      "INSERT INTO reminders(tenant_id,title,description,type,due_at,lead_id,assigned_to,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
      [req.user.tid, b.title, b.description, b.type || "general", b.due_at, b.lead_id || null, b.assigned_to || req.user.uid, req.user.uid]
    );
    if (b.lead_id) await logActivity(req.user.tid, b.lead_id, req.user.uid, "task", "Task assigned: " + b.title, null);
    await invalidateTenantCache(req.user.tid);
    await audit(req, "reminder.create", "reminder", x.id);
    res.status(201).json(x);
  })
);

r.patch(
  "/:id",
  wrap(async (req, res) => {
    const cur = await one("SELECT * FROM reminders WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]);
    if (!cur) throw bad("Not found", 404);
    if (!isManager(req.user) && cur.assigned_to !== req.user.uid && cur.created_by !== req.user.uid) {
      throw bad("You can only modify reminders assigned to you", 403);
    }

    const b = req.body || {};
    if (b.due_at !== undefined && Number.isNaN(new Date(b.due_at).getTime())) {
      throw bad("Invalid due_at date");
    }

    const m = {
      complete: ["completed", "completed_at=now()"],
      cancel: ["cancelled", "completed_at=NULL"],
      snooze: ["snoozed", "snoozed_until=now()+interval '1 day', due_at=now()+interval '1 day'"],
      reopen: ["pending", "completed_at=NULL"],
    }[b.action];

    const x = m
      ? await one(`UPDATE reminders SET status=$1, ${m[1]} WHERE id=$2 AND tenant_id=$3 RETURNING *`, [
          m[0],
          req.params.id,
          req.user.tid,
        ])
      : await one(
          "UPDATE reminders SET title=COALESCE($1,title), description=COALESCE($2,description), due_at=COALESCE($3,due_at), assigned_to=COALESCE($4,assigned_to), type=COALESCE($5,type) WHERE id=$6 AND tenant_id=$7 RETURNING *",
          [b.title, b.description, b.due_at, b.assigned_to, b.type, req.params.id, req.user.tid]
        );

    const actionName = b.action
      ? `reminder.${b.action}`
      : b.due_at !== undefined
      ? "reminder.reschedule"
      : "reminder.update";
    await audit(req, actionName, "reminder", x.id, b.due_at !== undefined ? { from: cur.due_at, to: x.due_at } : undefined);
    if (x.lead_id && b.due_at !== undefined && String(cur.due_at) !== String(x.due_at)) {
      await logActivity(req.user.tid, x.lead_id, req.user.uid, "task", "Task rescheduled", `Moved to ${new Date(x.due_at).toLocaleDateString("en-IN")}`);
    }
    await invalidateTenantCache(req.user.tid);
    res.json(x);
  })
);

r.get(
  "/calendar/events",
  wrap(async (req, res) => {
    const [a, b] = range(req);
    const kind = req.query.kind || "tasks";
    const ownFilter = isManager(req.user) ? "" : " AND r.assigned_to=$4";
    const tParams = isManager(req.user) ? [req.user.tid, a, b] : [req.user.tid, a, b, req.user.uid];
    const t = await rows(
      `SELECT r.id,r.title,r.type,r.status,r.due_at at,r.assigned_to,l.name lead_name,'task' kind
       FROM reminders r LEFT JOIN leads l ON l.id=r.lead_id
       WHERE r.tenant_id=$1 AND r.due_at>=$2 AND r.due_at<$3${ownFilter}
       ORDER BY r.due_at`,
      tParams
    );
    const act =
      kind === "activity"
        ? await rows(
            "SELECT id,type,title,created_at at,'activity' kind FROM activities WHERE tenant_id=$1 AND created_at>=$2 AND created_at<$3 ORDER BY created_at LIMIT 500",
            [req.user.tid, a, b]
          )
        : [];
    res.json(kind === "activity" ? act : t);
  })
);

r.get(
  "/calendar/sync-status",
  wrap(async (req, res) => {
    const conn = await one(
      "SELECT id, email, calendar_id, sync_enabled, last_sync_at FROM google_calendar_connections WHERE tenant_id=$1 AND (user_id=$2 OR user_id IS NULL) LIMIT 1",
      [req.user.tid, req.user.uid]
    );
    res.json({ connected: Boolean(conn), connection: conn || null });
  })
);

r.put(
  "/calendar/connect",
  wrap(async (req, res) => {
    const saved = await saveGoogleCalendarConnection(req.user.tid, req.user.uid, req.body || {});
    res.json({ ok: true, connection: saved });
  })
);

r.post(
  "/calendar/sync",
  wrap(async (req, res) => {
    const out = await syncGoogleCalendar(req.user.tid, req.user.uid);
    res.json(out);
  })
);

r.get(
  "/calendar/export.ics",
  wrap(async (req, res) => {
    const d = await rows("SELECT id,title,description,due_at FROM reminders WHERE tenant_id=$1 AND status<>'cancelled'", [
      req.user.tid,
    ]);
    const f = (x) => new Date(x).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    res
      .type("text/calendar")
      .send(
        [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "PRODID:-//Naume CRM//Calendar//EN",
          ...d.flatMap((e) => [
            "BEGIN:VEVENT",
            `UID:reminder-${e.id}@naume-crm`,
            `DTSTAMP:${f(new Date())}`,
            `DTSTART:${f(e.due_at)}`,
            `SUMMARY:${e.title}`,
            `DESCRIPTION:${(e.description || "").replace(/\n/g, "\\n")}`,
            "END:VEVENT",
          ]),
          "END:VCALENDAR",
        ].join("\r\n")
      );
  })
);

export default r;
