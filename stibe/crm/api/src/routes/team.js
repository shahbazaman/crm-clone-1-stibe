import { Router } from "express"; import bcrypt from "bcryptjs"; import { q, one, rows, wrap, bad, audit, range, normPhone, getStaticCached, invalidateStaticCache } from "../util.js"; import { need, invalidateUserAuthCache } from "../auth.js";
const r = Router();
r.get("/", wrap(async (req, res) => {
  const isDefaultRange = !req.query.from && !req.query.to && (!req.query.range || req.query.range === "30d");
  const load = async () => {
    const [a, b] = range(req);
    const t = await one("SELECT max_users FROM tenants WHERE id=$1", [req.user.tid]);
    const data = await rows(`SELECT u.id,u.full_name,u.email,u.phone,u.role,u.category,u.is_active,u.last_login_at,COALESCE(u.privileges,'{}'::jsonb) privileges,
      (SELECT count(*)::int FROM leads l WHERE l.assigned_to=u.id AND l.deleted_at IS NULL AND l.created_at>=$2 AND l.created_at<$3) leads,
      (SELECT count(*)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.started_at>=$2 AND c.started_at<$3) calls,
      (SELECT count(*)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.outcome='connected' AND c.started_at>=$2 AND c.started_at<$3) connected,
      (SELECT COALESCE(sum(duration_sec),0)::int FROM exotel_call_logs c WHERE c.agent_id=u.id AND c.started_at>=$2 AND c.started_at<$3) talk_sec,
      (SELECT count(*)::int FROM leads l JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage WHERE l.assigned_to=u.id AND s.is_won AND l.converted_at>=$2 AND l.converted_at<$3) conversions
      FROM users u WHERE u.tenant_id=$1 ORDER BY u.created_at`, [req.user.tid, a, b]);
    return { data, seats: { used: data.filter((u) => u.is_active).length, max: t.max_users } };
  };
  res.json(isDefaultRange ? await getStaticCached(req.user.tid, "team_list", load, 30_000) : await load());
}));
r.post("/", need("admin", "sub_admin"), wrap(async (req, res) => { const b = req.body; if (!b.email || !b.full_name || (b.password || "").length < 10) throw bad("Name, email and a 10+ character password required");
  const t = await one("SELECT max_users FROM tenants WHERE id=$1", [req.user.tid]); const used = (await one("SELECT count(*)::int n FROM users WHERE tenant_id=$1 AND is_active", [req.user.tid])).n; if (used >= t.max_users) throw bad("Seat limit reached", 402);
  const phone = b.phone ? normPhone(b.phone) || null : null;
  const u = await one("INSERT INTO users(tenant_id,email,password_hash,full_name,phone,role,category,privileges) VALUES($1,lower($2),$3,$4,$5,$6,$7,$8) RETURNING id,full_name,email,phone,role,privileges", [req.user.tid, b.email, await bcrypt.hash(b.password, 12), b.full_name, phone, b.role || "agent", b.category, JSON.stringify(b.privileges || {})]).catch((e) => { throw bad(e.code === "23505" ? (String(e.constraint || "").includes("phone") ? "Phone number already assigned to another team member" : "Email already used") : e.message, e.code === "23505" ? 409 : 400); });
  invalidateStaticCache(req.user.tid, "team_list"); await audit(req, "user.create", "user", u.id); res.status(201).json(u); }));
r.patch("/:id", need("admin", "sub_admin"), wrap(async (req, res) => { const b = req.body; const phone = b.phone === undefined ? undefined : (b.phone ? normPhone(b.phone) || null : null);
  const u = await one("UPDATE users SET full_name=COALESCE($1,full_name), phone=CASE WHEN $9::boolean THEN $2 ELSE phone END, role=COALESCE($3,role), category=COALESCE($4,category), is_active=COALESCE($5,is_active), privileges=COALESCE($6::jsonb,privileges) WHERE id=$7 AND tenant_id=$8 RETURNING id,full_name,phone,role,is_active,privileges", [b.full_name, phone ?? null, b.role, b.category, b.is_active, b.privileges ? JSON.stringify(b.privileges) : null, req.params.id, req.user.tid, phone !== undefined]).catch((e) => { throw bad(e.code === "23505" ? "Phone number already assigned to another team member" : e.message, e.code === "23505" ? 409 : 400); });
  if (b.password) {
    if (String(b.password).length < 10) throw bad("Password must be at least 10 characters");
    await q("UPDATE users SET password_hash=$1 WHERE id=$2 AND tenant_id=$3", [await bcrypt.hash(b.password, 12), req.params.id, req.user.tid]);
  }
  if (!u) throw bad("Not found", 404); invalidateStaticCache(req.user.tid, "team_list"); await invalidateUserAuthCache(u.id); await audit(req, "user.update", "user", u.id); res.json(u); }));
export default r;
