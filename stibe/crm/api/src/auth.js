import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { one, q } from "./db.js";
import { wrap, bad } from "./util.js";
import { assertEncryptionKey } from "./crypto.js";
import { getRedis, isRedisReady } from "./redis.js";

const WEAK_SECRETS = new Set([
  "",
  "dev-secret-change-me",
  "change-me-in-production",
  "change-me-long-random",
  "replace-with-64-char-random-hex",
  "replace-with-another-64-char-random-hex",
]);

export function assertJwtSecret() {
  const raw = (process.env.JWT_SECRET || "").trim();
  if (process.env.NODE_ENV === "production") {
    if (!raw || WEAK_SECRETS.has(raw) || raw.length < 16) {
      throw new Error("JWT_SECRET must be set to a strong secret (16+ chars) in production");
    }
  }
  return raw || "dev-secret-change-me";
}

export function assertProdSecrets() {
  assertJwtSecret();
  assertEncryptionKey();
}

async function claimSingleUseJti(jti) {
  if (!jti) return false;
  const r = getRedis();
  if (r && isRedisReady()) {
    const alreadyCached = await r.get(`imp:jti:${jti}`).catch(() => null);
    if (alreadyCached) return false;
  }
  const inserted = await one(
    "INSERT INTO consumed_tokens(jti, expires_at) VALUES($1, now() + interval '5 minutes') ON CONFLICT (jti) DO NOTHING RETURNING jti",
    [jti]
  );
  if (!inserted) return false;
  if (r && isRedisReady()) {
    await r.set(`imp:jti:${jti}`, "1", "EX", 300).catch(() => {});
  }
  return true;
}

const SESSION_COOKIE = "naume_crm_session";

function parseCookies(req) {
  const raw = String(req.headers.cookie || "");
  if (!raw) return {};
  const out = {};
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function isHttpsRequest(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return Boolean(req.secure || proto === "https");
}

function setSessionCookie(res, req, jwtToken) {
  res.cookie(SESSION_COOKIE, jwtToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && isHttpsRequest(req),
    path: "/api",
    maxAge: 12 * 3600 * 1000,
  });
}

export const logout = (req, res) => {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && isHttpsRequest(req),
    path: "/api",
  });
  res.json({ ok: true });
};

export const sign = (u) =>
  jwt.sign(
    { uid: u.id, tid: u.tenant_id, role: u.role, name: u.full_name },
    assertJwtSecret(),
    { expiresIn: "12h" }
  );

const AUTH_CACHE_TTL_MS = 5_000;
const AUTH_CACHE_MAX = 2000;
const localAuthCache = new Map();

export async function invalidateUserAuthCache(uid) {
  if (!uid) return;
  localAuthCache.delete(uid);
  const r = getRedis();
  if (r && isRedisReady()) {
    await r.del(`auth:u:${uid}`).catch(() => {});
  }
}

export function invalidateTenantAuthCache(tid) {
  if (!tid) return;
  for (const [uid, entry] of localAuthCache.entries()) {
    if (entry.row?.tenant_id === tid) localAuthCache.delete(uid);
  }
}

async function getLiveAuthState(uid) {
  const r = getRedis();
  const cacheKey = `auth:u:${uid}`;
  if (r && isRedisReady()) {
    try {
      const hit = await r.get(cacheKey);
      if (hit) return JSON.parse(hit);
    } catch {
      // fall through
    }
  } else {
    const hit = localAuthCache.get(uid);
    if (hit && Date.now() <= hit.exp) {
      return hit.row;
    }
    if (hit) localAuthCache.delete(uid);
  }
  const row = await one(
    "SELECT u.tenant_id, u.is_active, u.role, t.status AS tstatus FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.id=$1",
    [uid]
  );
  if (row) {
    if (r && isRedisReady()) {
      await r.set(cacheKey, JSON.stringify(row), "EX", 15).catch(() => {});
    } else {
      if (localAuthCache.size >= AUTH_CACHE_MAX) {
        const oldest = localAuthCache.keys().next().value;
        if (oldest !== undefined) localAuthCache.delete(oldest);
      }
      localAuthCache.set(uid, { row, exp: Date.now() + AUTH_CACHE_TTL_MS });
    }
  }
  return row;
}

export async function auth(req, res, next) {
  const h = req.headers.authorization || "";
  const bearerToken = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  const cookieToken = !bearerToken ? parseCookies(req)[SESSION_COOKIE] || "" : "";
  const t = bearerToken || cookieToken;
  if (!t) return res.status(401).json({ error: "Unauthorized" });

  // Require custom X-Requested-With header for state-changing requests authenticated by cookie
  if (!bearerToken && cookieToken && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    if (req.headers["x-requested-with"] !== "fetch") {
      return res.status(403).json({ error: "CSRF check failed" });
    }
  }

  let decoded;
  try {
    decoded = jwt.verify(t, assertJwtSecret());
  } catch {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (decoded.purpose === "impersonate_exchange") {
    return res.status(401).json({ error: "Impersonation token must be exchanged first" });
  }

  try {
    const state = await getLiveAuthState(decoded.uid);
    if (!state || !state.is_active) {
      return res.status(401).json({ error: "Account inactive or not found" });
    }
    if (state.tstatus !== "active") {
      return res.status(403).json({ error: "Workspace is not active" });
    }
    req.user = { ...decoded, role: state.role };
    return next();
  } catch (e) {
    return next(e);
  }
}

export const need = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: "Forbidden" });

export const isManager = (u) => ["admin", "sub_admin", "manager"].includes(u.role);

export const login = wrap(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw bad("Email and password required");
  const u = await one(
    "SELECT u.*, t.status tstatus FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE lower(u.email)=lower($1) AND u.is_active ORDER BY u.created_at LIMIT 1",
    [email]
  );
  if (!u || !(await bcrypt.compare(password, u.password_hash))) {
    throw bad("Invalid email or password", 401);
  }
  if (u.tstatus !== "active") throw bad("Workspace is not active", 403);
  await q("UPDATE users SET last_login_at=now() WHERE id=$1", [u.id]);
  await q("INSERT INTO audit_log(tenant_id,user_id,user_name,action,ip) VALUES($1,$2,$3,'auth.login',$4)", [
    u.tenant_id,
    u.id,
    u.full_name,
    req.ip,
  ]);
  const jwtToken = sign(u);
  setSessionCookie(res, req, jwtToken);
  res.json({ token: jwtToken, user: { id: u.id, name: u.full_name, email: u.email, role: u.role } });
});

export const exchangeImpersonation = wrap(async (req, res) => {
  const raw = String(req.body?.token || "").trim();
  if (!raw) throw bad("Impersonation token required", 400);

  let decoded;
  try {
    decoded = jwt.verify(raw, assertJwtSecret());
  } catch {
    throw bad("Invalid or expired impersonation token", 401);
  }

  if (decoded.purpose && decoded.purpose !== "impersonate_exchange") {
    throw bad("Invalid impersonation token purpose", 401);
  }
  const jti = decoded.jti;
  if (!jti || !(await claimSingleUseJti(jti))) {
    throw bad("Impersonation link has already been used", 401);
  }

  const targetId = decoded.imp_uid || decoded.uid;
  const u = await one(
    "SELECT u.*, t.status tstatus FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.id=$1 AND u.is_active",
    [targetId]
  );
  if (!u) throw bad("Target user not found or inactive", 404);
  if (u.tstatus !== "active") throw bad("Workspace is not active", 403);

  await q("INSERT INTO audit_log(tenant_id,user_id,user_name,action,entity,entity_id,ip) VALUES($1,$2,$3,'auth.impersonate','user',$4,$5)", [
    u.tenant_id,
    u.id,
    `impersonated:${decoded.imp || "platform"}`,
    String(u.id),
    req.ip,
  ]);

  const jwtToken = sign({ ...u, imp: decoded.imp });
  setSessionCookie(res, req, jwtToken);
  res.json({
    token: jwtToken,
    user: { id: u.id, name: u.full_name, email: u.email, role: u.role },
  });
});

export const forgot = wrap(async (req, res) => {
  const u = await one("SELECT id FROM users WHERE lower(email)=lower($1)", [req.body?.email || ""]);
  if (u) {
    const raw = crypto.randomBytes(24).toString("hex");
    await q("INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')", [
      crypto.createHash("sha256").update(raw).digest("hex"),
      u.id,
    ]);
    const { sendMail } = await import("./integrations/mail.js");
    await sendMail(
      req.body.email,
      "Reset your Naume password",
      `Reset link: ${process.env.APP_URL || "http://localhost:3000"}/reset-password?token=${raw}`
    ).catch((e) => console.error("mail", e.message));
  }
  res.json({ ok: true }); // never reveal whether the email exists
});

export const reset = wrap(async (req, res) => {
  const h = crypto.createHash("sha256").update(req.body?.token || "").digest("hex");
  const r = await one("SELECT * FROM password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now()", [h]);
  if (!r) throw bad("Invalid or expired link");
  if ((req.body.password || "").length < 10) throw bad("Password must be at least 10 characters");
  await q("UPDATE users SET password_hash=$1 WHERE id=$2", [await bcrypt.hash(req.body.password, 12), r.user_id]);
  await q("UPDATE password_resets SET used_at=now() WHERE token_hash=$1", [h]);
  res.json({ ok: true });
});
