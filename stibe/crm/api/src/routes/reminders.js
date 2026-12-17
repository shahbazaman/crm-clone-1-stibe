import { Router } from "express"; import { q, one, rows, wrap, bad, audit, logActivity, range, paginate } from "../util.js"; import { isManager } from "../auth.js"; import { syncGoogleCalendar, saveGoogleCalendarConnection } from "../integrations/google.js"; import { invalidateTenantCache } from "../redis.js";
const r = Router();
function filt(req) { const p = [req.user.tid], w = ["r.tenant_id=$1"], f = req.query; const add = (s, v) => { p.push(v); w.push(s.replaceAll("?", "$" + p.length)); };
  if (!isManager(req.user)) add("r.assigned_to=?", req.user.uid); else if (f.assigned) add("r.assigned_to=?", f.assigned);
  if (f.status && f.status !== "all") add("r.status=?", f.status); if (f.filter === "overdue") w.push("r.status='pending' AND r.due_at<now()"); if (f.type) add("r.type=?", f.type);
  if (f.q) add("(r.title ILIKE ? OR r.description ILIKE ?)", `%${f.q}%`); return [w.join(" AND "), p]; }
r.get("/", wrap(async (req, res) => {
  const [w, p] = filt(req);
  const { limit: lim, offset: off } = paginate(req, 25, 100);
  const data = await rows(
    `SELECT r.*, l.name lead_name, u.full_name assignee_name
     FROM reminders r
     LEFT JOIN leads l ON l.id=r.lead_id
     LEFT JOIN users u ON u.id=r.assigned_to
     WHERE ${w}
     ORDER BY r.due_at ASC
     LIMIT $${p.length + 1} OFFSET $${p.length + 2}`,
    [...p, lim, off]
  );
  res.json({ data, total: (await one(`SELECT count(*)::int n FROM reminders r WHERE ${w}`, p)).n });
}));
r.get("/summary", wrap(async (req, res) => res.json(await one(`SELECT count(*) FILTER (WHERE status='pending')::int pending, count(*) FILTER (WHERE status='pending' AND due_at<now())::int overdue, count(*) FILTER (WHERE status='pending' AND due_at::date=current_date)::int due_today FROM reminders WHERE tenant_id=$1 ${isManager(req.user) ? "" : "AND assigned_to=$2"}`, isManager(req.user) ? [req.user.tid] : [req.user.tid, req.user.uid]))));
r.post("/", wrap(async (req, res) => { const b = req.body; if (!b.title || !b.due_at) throw bad("Title and due date required");
  const x = await one("INSERT INTO reminders(tenant_id,title,description,type,due_at,lead_id,assigned_to,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *", [req.user.tid, b.title, b.description, b.type || "general", b.due_at, b.lead_id || null, b.assigned_to || req.user.uid, req.user.uid]);
  if (b.lead_id) await logActivity(req.user.tid, b.lead_id, req.user.uid, "task", "Task assigned: " + b.title, null); await invalidateTenantCache(req.user.tid); await audit(req, "reminder.create", "reminder", x.id); res.status(201).json(x); }));
r.patch("/:id", wrap(async (req, res) => { const b = req.body; const m = { complete: ["completed", "completed_at=now()"], cancel: ["cancelled", "completed_at=NULL"], snooze: ["snoozed", "snoozed_until=now()+interval '1 day', due_at=now()+interval '1 day'"], reopen: ["pending", "completed_at=NULL"] }[b.action];
  const x = m ? await one(`UPDATE reminders SET status=$1, ${m[1]} WHERE id=$2 AND tenant_id=$3 RETURNING *`, [m[0], req.params.id, req.user.tid])
    : await one("UPDATE reminders SET title=COALESCE($1,title), description=COALESCE($2,description), due_at=COALESCE($3,due_at), assigned_to=COALESCE($4,assigned_to), type=COALESCE($5,type) WHERE id=$6 AND tenant_id=$7 RETURNING *", [b.title, b.description, b.due_at, b.assigned_to, b.type, req.params.id, req.user.tid]);
  if (!x) throw bad("Not found", 404); await invalidateTenantCache(req.user.tid); res.json(x); }));
r.get("/calendar/events", wrap(async (req, res) => { const [a, b] = range(req); const kind = req.query.kind || "tasks";
  const t = await rows("SELECT r.id,r.title,r.type,r.status,r.due_at at,l.name lead_name,'task' kind FROM reminders r LEFT JOIN leads l ON l.id=r.lead_id WHERE r.tenant_id=$1 AND r.due_at>=$2 AND r.due_at<$3 ORDER BY r.due_at", [req.user.tid, a, b]);
  const act = kind === "activity" ? await rows("SELECT id,type,title,created_at at,'activity' kind FROM activities WHERE tenant_id=$1 AND created_at>=$2 AND created_at<$3 ORDER BY created_at LIMIT 500", [req.user.tid, a, b]) : []; res.json(kind === "activity" ? act : t); }));
r.get("/calendar/sync-status", wrap(async (req, res) => {
  const conn = await one("SELECT id, email, calendar_id, sync_enabled, last_sync_at FROM google_calendar_connections WHERE tenant_id=$1 AND (user_id=$2 OR user_id IS NULL) LIMIT 1", [req.user.tid, req.user.uid]);
  res.json({ connected: Boolean(conn), connection: conn || null });
}));
r.put("/calendar/connect", wrap(async (req, res) => {
  const saved = await saveGoogleCalendarConnection(req.user.tid, req.user.uid, req.body || {});
  res.json({ ok: true, connection: saved });
}));
r.post("/calendar/sync", wrap(async (req, res) => {
  const out = await syncGoogleCalendar(req.user.tid, req.user.uid);
  res.json(out);
}));
r.get("/calendar/export.ics", wrap(async (req, res) => { const d = await rows("SELECT id,title,description,due_at FROM reminders WHERE tenant_id=$1 AND status<>'cancelled'", [req.user.tid]); const f = (x) => new Date(x).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  res.type("text/calendar").send(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Naume CRM//Calendar//EN", ...d.flatMap((e) => ["BEGIN:VEVENT", `UID:reminder-${e.id}@naume-crm`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(e.due_at)}`, `SUMMARY:${e.title}`, `DESCRIPTION:${(e.description || "").replace(/\n/g, "\\n")}`, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n")); }));
export default r;
