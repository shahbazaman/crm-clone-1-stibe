import { Router } from "express"; import bcrypt from "bcryptjs"; import { q, one, rows, wrap, bad, audit, range } from "../util.js"; import { need } from "../auth.js";
const r = Router();
r.get("/", wrap(async (req, res) => { const [a, b] = range(req); const t = await one("SELECT max_users FROM tenants WHERE id=$1", [req.user.tid]);
  const data = await rows(`SELECT u.id,u.full_name,u.email,u.phone,u.role,u.category,u.is_active,u.last_login_at,
    (SELECT count(*)::int FROM leads l WHERE l.assigned_to=u.id AND l.deleted_at IS NULL AND l.created_at>=$2 AND l.created_at<$3) leads,
    (SELECT count(*)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.started_at>=$2 AND c.started_at<$3) calls,
    (SELECT count(*)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.outcome='connected' AND c.started_at>=$2 AND c.started_at<$3) connected,
    (SELECT COALESCE(sum(duration_sec),0)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.started_at>=$2 AND c.started_at<$3) talk_sec,
    (SELECT count(*)::int FROM leads l JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage WHERE l.assigned_to=u.id AND s.is_won AND l.converted_at>=$2 AND l.converted_at<$3) conversions
    FROM users u WHERE u.tenant_id=$1 ORDER BY u.created_at`, [req.user.tid, a, b]);
  res.json({ data, seats: { used: data.filter((u) => u.is_active).length, max: t.max_users } }); }));
r.post("/", need("admin", "sub_admin"), wrap(async (req, res) => { const b = req.body; if (!b.email || !b.full_name || (b.password || "").length < 8) throw bad("Name, email and an 8+ character password required");
  const t = await one("SELECT max_users FROM tenants WHERE id=$1", [req.user.tid]); const used = (await one("SELECT count(*)::int n FROM users WHERE tenant_id=$1 AND is_active", [req.user.tid])).n; if (used >= t.max_users) throw bad("Seat limit reached", 402);
  const u = await one("INSERT INTO users(tenant_id,email,password_hash,full_name,phone,role,category) VALUES($1,lower($2),$3,$4,$5,$6,$7) RETURNING id,full_name,email,role", [req.user.tid, b.email, await bcrypt.hash(b.password, 10), b.full_name, b.phone, b.role || "agent", b.category]).catch((e) => { throw bad(e.code === "23505" ? "Email already used" : e.message); });
  await audit(req, "user.create", "user", u.id); res.status(201).json(u); }));
r.patch("/:id", need("admin", "sub_admin"), wrap(async (req, res) => { const b = req.body; const u = await one("UPDATE users SET full_name=COALESCE($1,full_name), phone=COALESCE($2,phone), role=COALESCE($3,role), category=COALESCE($4,category), is_active=COALESCE($5,is_active) WHERE id=$6 AND tenant_id=$7 RETURNING id,full_name,role,is_active", [b.full_name, b.phone, b.role, b.category, b.is_active, req.params.id, req.user.tid]);
  if (b.password) await q("UPDATE users SET password_hash=$1 WHERE id=$2 AND tenant_id=$3", [await bcrypt.hash(b.password, 10), req.params.id, req.user.tid]); if (!u) throw bad("Not found", 404); await audit(req, "user.update", "user", u.id); res.json(u); }));
export default r;
