import { q, one, rows } from "./db.js";
import { encrypt, decrypt } from "./crypto.js";
import { invalidateTenantCache } from "./redis.js";
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => { if (!e.status || e.status >= 500) console.error(e); res.status(e.status || 500).json({ error: e.message || "Server error" }); });
export const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
export async function audit(req, action, entity, entityId, changed) {
  await q("INSERT INTO audit_log(tenant_id,user_id,user_name,action,entity,entity_id,changed_fields,ip) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [req.user?.tid, req.user?.uid, req.user?.name, action, entity, entityId ? String(entityId) : null, changed ? JSON.stringify(changed) : null, req.ip]);
}
export async function logActivity(tid, leadId, uid, type, title, body, meta = {}) {
  await q("INSERT INTO activities(tenant_id,lead_id,user_id,type,title,body,meta) VALUES($1,$2,$3,$4,$5,$6,$7)", [tid, leadId, uid, type, title, body, meta]);
  if (leadId) await q("UPDATE leads SET last_activity_at=now() WHERE id=$1", [leadId]);
  await invalidateTenantCache(tid);
}
const LRU_TTL_MS = 30_000;
const LRU_MAX = 500;
const cfgCache = new Map();

function lruGet(key) {
  const hit = cfgCache.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.exp) {
    cfgCache.delete(key);
    return undefined;
  }
  cfgCache.delete(key);
  cfgCache.set(key, hit);
  return structuredClone(hit.val);
}

function lruSet(key, val) {
  if (cfgCache.has(key)) cfgCache.delete(key);
  while (cfgCache.size >= LRU_MAX) {
    const oldest = cfgCache.keys().next().value;
    if (oldest === undefined) break;
    cfgCache.delete(oldest);
  }
  cfgCache.set(key, { val: structuredClone(val), exp: Date.now() + LRU_TTL_MS });
}

export function invalidateConfigCache(key) {
  if (key) cfgCache.delete(key);
}

export async function getIntegration(tid, provider) {
  const ck = `int:${tid}:${provider}`;
  const hit = lruGet(ck);
  if (hit !== undefined) return hit;
  const r = await one("SELECT config_enc FROM tenant_integrations WHERE tenant_id=$1 AND provider=$2", [tid, provider]);
  const val = r ? decrypt(r.config_enc) : {};
  lruSet(ck, val);
  return val;
}
export async function setIntegration(tid, provider, cfg) {
  await q(
    "INSERT INTO tenant_integrations(tenant_id,provider,config_enc) VALUES($1,$2,$3) ON CONFLICT (tenant_id,provider) DO UPDATE SET config_enc=$3, updated_at=now()",
    [tid, provider, encrypt(cfg)]
  );
  cfgCache.delete(`int:${tid}:${provider}`);
}
export async function platform(key) {
  const ck = `plat:${key}`;
  const hit = lruGet(ck);
  if (hit !== undefined) return hit;
  const r = await one("SELECT value FROM platform_settings WHERE key=$1", [key]);
  const val = r ? (r.value.enc ? decrypt(r.value.enc) : r.value) : {};
  lruSet(ck, val);
  return val;
}
export async function getSetting(tid, key, dflt = {}) {
  const ck = `set:${tid}:${key}`;
  const hit = lruGet(ck);
  if (hit !== undefined) return hit === null ? dflt : hit;
  const r = await one("SELECT value FROM tenant_settings WHERE tenant_id=$1 AND key=$2", [tid, key]);
  lruSet(ck, r ? r.value : null);
  return r ? structuredClone(r.value) : dflt;
}
export async function setSetting(tid, key, value) {
  await q(
    "INSERT INTO tenant_settings(tenant_id,key,value) VALUES($1,$2,$3) ON CONFLICT (tenant_id,key) DO UPDATE SET value=$3, updated_at=now()",
    [tid, key, JSON.stringify(value)]
  );
  cfgCache.delete(`set:${tid}:${key}`);
}
export async function getStaticCached(tid, name, loader, ttlMs = 120_000) {
  const ck = `st:${tid}:${name}`;
  const hit = lruGet(ck);
  if (hit !== undefined) return hit;
  const val = await loader();
  if (cfgCache.has(ck)) cfgCache.delete(ck);
  cfgCache.set(ck, { val: structuredClone(val), exp: Date.now() + ttlMs });
  return val;
}
export function invalidateStaticCache(tid, name) {
  if (tid && name) cfgCache.delete(`st:${tid}:${name}`);
}
export async function getStages(tid) {
  const ck = `stages:${tid}`;
  const hit = lruGet(ck);
  if (hit !== undefined) return hit;
  const list = await rows("SELECT * FROM pipeline_stages WHERE tenant_id=$1 ORDER BY position", [tid]);
  lruSet(ck, list);
  return list;
}
export function invalidateStages(tid) {
  cfgCache.delete(`stages:${tid}`);
}
export const mask = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, /key|secret|token|password/i.test(k) && v ? "••••••" : v]));
export function range(req) { // ?from=YYYY-MM-DD&to=YYYY-MM-DD (IST day bounds) or ?range=today|yesterday|7d|30d|90d|month|all
  const { from, to, range: r } = req.query; const now = new Date(); const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (from && to) return [new Date(from + "T00:00:00+05:30"), new Date(new Date(to + "T00:00:00+05:30").getTime() + 864e5)];
  const t = day(now), end = new Date(t.getTime() + 864e5);
  const back = { today: 0, yesterday: 1, "7d": 6, "15d": 14, "30d": 29, "90d": 89 }[r];
  if (r === "yesterday") return [new Date(t - 864e5), t]; if (r === "month") return [new Date(t.getFullYear(), t.getMonth(), 1), end];
  if (r === "all") return [new Date(2000, 0, 1), end]; return [new Date(t - (back ?? 29) * 864e5), end];
}
export const toCsv = (cols, data) => [cols.join(","), ...data.map((r) => cols.map((c) => `"${String(r[c] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
export const normPhone = (p) => (p || "").replace(/[^\d+]/g, "").replace(/^00/, "+");
export function paginate(req, defaultLim = 25, maxLim = 100) {
  const rawLim = Number(req.query?.limit);
  const rawPage = Number(req.query?.page);
  const limit = Number.isFinite(rawLim) && rawLim > 0 ? Math.min(Math.floor(rawLim), maxLim) : defaultLim;
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 0;
  return { limit, page, offset: page * limit };
}
export { q, one, rows };
