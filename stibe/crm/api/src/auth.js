import jwt from "jsonwebtoken"; import bcrypt from "bcryptjs"; import crypto from "crypto";
import { one, q } from "./db.js"; import { wrap, bad } from "./util.js";
const SECRET = () => process.env.JWT_SECRET || "dev-secret-change-me";
export const sign = (u) => jwt.sign({ uid: u.id, tid: u.tenant_id, role: u.role, name: u.full_name }, SECRET(), { expiresIn: "12h" });
export function auth(req, res, next) {
  const h = req.headers.authorization || ""; const t = h.startsWith("Bearer ") ? h.slice(7) : req.query.token;
  try { req.user = jwt.verify(t, SECRET()); next(); } catch { res.status(401).json({ error: "Unauthorized" }); }
}
export const need = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).json({ error: "Forbidden" }));
export const isManager = (u) => ["admin", "sub_admin", "manager"].includes(u.role);
export const login = wrap(async (req, res) => {
  const { email, password } = req.body || {}; if (!email || !password) throw bad("Email and password required");
  const u = await one("SELECT u.*, t.status tstatus FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE lower(u.email)=lower($1) AND u.is_active ORDER BY u.created_at LIMIT 1", [email]);
  if (!u || !(await bcrypt.compare(password, u.password_hash))) throw bad("Invalid email or password", 401);
  if (u.tstatus !== "active") throw bad("Workspace is not active", 403);
  await q("UPDATE users SET last_login_at=now() WHERE id=$1", [u.id]);
  await q("INSERT INTO audit_log(tenant_id,user_id,user_name,action,ip) VALUES($1,$2,$3,'auth.login',$4)", [u.tenant_id, u.id, u.full_name, req.ip]);
  res.json({ token: sign(u), user: { id: u.id, name: u.full_name, email: u.email, role: u.role } });
});
export const forgot = wrap(async (req, res) => {
  const u = await one("SELECT id FROM users WHERE lower(email)=lower($1)", [req.body?.email || ""]);
  if (u) { const raw = crypto.randomBytes(24).toString("hex"); await q("INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')", [crypto.createHash("sha256").update(raw).digest("hex"), u.id]);
    const { sendMail } = await import("./integrations/mail.js"); await sendMail(req.body.email, "Reset your Stibe password", `Reset link: ${process.env.APP_URL || "http://localhost:3000"}/reset-password?token=${raw}`).catch((e) => console.error("mail", e.message)); }
  res.json({ ok: true }); // never reveal whether the email exists
});
export const reset = wrap(async (req, res) => {
  const h = crypto.createHash("sha256").update(req.body?.token || "").digest("hex");
  const r = await one("SELECT * FROM password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now()", [h]); if (!r) throw bad("Invalid or expired link");
  if ((req.body.password || "").length < 8) throw bad("Password must be at least 8 characters");
  await q("UPDATE users SET password_hash=$1 WHERE id=$2", [await bcrypt.hash(req.body.password, 10), r.user_id]); await q("UPDATE password_resets SET used_at=now() WHERE token_hash=$1", [h]); res.json({ ok: true });
});
