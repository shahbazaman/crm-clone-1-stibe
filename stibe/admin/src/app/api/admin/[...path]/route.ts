import { NextRequest, NextResponse } from "next/server"; import jwt from "jsonwebtoken"; import bcrypt from "bcryptjs"; import crypto from "crypto"; import os from "os"; import net from "net"; import tls from "tls";
import { pool, q, one, rows } from "@/lib/db"; import { encrypt, decrypt } from "@/lib/crypto";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
const WEAK_SECRETS = new Set(["", "dev-secret-change-me", "change-me-in-production", "change-me-long-random", "replace-with-64-char-random-hex", "replace-with-another-64-char-random-hex"]);
const SECRET = () => { const raw = (process.env.JWT_SECRET || "").trim(); if (process.env.NODE_ENV === "production" && (!raw || WEAK_SECRETS.has(raw) || raw.length < 16)) throw new Error("JWT_SECRET must be set to a strong secret in production"); return raw || "dev-secret-change-me"; }; const J = (d: any, s = 200) => NextResponse.json(d, { status: s }); const fail = (m: string, s = 400) => J({ error: m }, s);
const STAGES: [string, string, string, string?][] = [["new_inquiry", "New Inquiry", "#3b82f6"], ["contact", "Contact", "#6366f1"], ["connected", "Connected", "#10b981"], ["not_connected", "Not Connected", "#f59e0b"], ["junk", "Junk", "#71717a", "lost"], ["demo_cancelled", "Demo Cancelled", "#ef4444", "lost"], ["missed_call", "Missed Call", "#f97316"], ["followup", "Followup", "#a5513f"], ["interested", "Interested", "#22c55e"], ["demo_registered", "Demo Registered", "#8b5cf6"], ["demo_scheduled", "Demo Scheduled", "#a855f7"], ["demo_success", "Demo Success", "#14b8a6"], ["not_interested", "Not Interested", "#a1a1aa", "lost"], ["closed", "Closed", "#16a34a", "won"], ["offline", "Offline", "#52525b"], ["hiring", "Hiring", "#0ea5e9"], ["not_qualified", "Not Qualified", "#dc2626", "lost"]];
const DEFAULT_AUDIO_POLICY: any = {
  transcription_order: ["groq", "openai", "gemini", "openrouter"],
  translation_order: ["groq", "gemini", "openrouter"],
  enabled_providers: { groq: true, openai: true, gemini: true, openrouter: true, self_hosted: false, libretranslate: false },
  groq_stt_model: "whisper-large-v3-turbo",
  groq_indic_model: "whisper-large-v3",
  timeout_ms: 90_000,
  max_retries: 2,
  min_duration_sec: 10,
  whisper_url: "",
  whisper_model: "Systran/faster-whisper-large-v3",
  whisper_api_key: "",
  libretranslate_url: "",
  libretranslate_api_key: "",
};
const STT_PROVIDERS = ["groq", "openai", "gemini", "openrouter", "self_hosted"];
const TR_PROVIDERS = ["groq", "gemini", "openrouter", "libretranslate"];
function normalizeAudioPolicyInput(raw: any, cur: any = {}) {
  const clamp = (v: any, min: number, max: number, dflt: number) => Math.max(min, Math.min(max, Number.isFinite(Number(v)) ? Math.round(Number(v)) : dflt));
  const mergeOrder = (arr: any, allowed: string[], dflt: string[]) => {
    const clean = Array.isArray(arr) ? [...new Set(arr.map((x) => String(x || "").trim()).filter((x) => allowed.includes(x)))] : [];
    for (const id of dflt) if (!clean.includes(id)) clean.push(id);
    return clean;
  };
  const nextEn = { ...DEFAULT_AUDIO_POLICY.enabled_providers, ...(cur.enabled_providers || {}) };
  if (raw.enabled_providers && typeof raw.enabled_providers === "object") {
    for (const k of Object.keys(nextEn)) if (typeof raw.enabled_providers[k] === "boolean") nextEn[k] = raw.enabled_providers[k];
  }
  return {
    transcription_order: mergeOrder(raw.transcription_order ?? cur.transcription_order, STT_PROVIDERS, DEFAULT_AUDIO_POLICY.transcription_order),
    translation_order: mergeOrder(raw.translation_order ?? cur.translation_order, TR_PROVIDERS, DEFAULT_AUDIO_POLICY.translation_order),
    enabled_providers: nextEn,
    groq_stt_model: String(raw.groq_stt_model ?? cur.groq_stt_model ?? DEFAULT_AUDIO_POLICY.groq_stt_model).trim().slice(0, 80) || DEFAULT_AUDIO_POLICY.groq_stt_model,
    groq_indic_model: String(raw.groq_indic_model ?? cur.groq_indic_model ?? DEFAULT_AUDIO_POLICY.groq_indic_model).trim().slice(0, 80) || DEFAULT_AUDIO_POLICY.groq_indic_model,
    timeout_ms: clamp(raw.timeout_ms ?? cur.timeout_ms, 5000, 180000, DEFAULT_AUDIO_POLICY.timeout_ms),
    max_retries: clamp(raw.max_retries ?? cur.max_retries, 1, 5, DEFAULT_AUDIO_POLICY.max_retries),
    min_duration_sec: clamp(raw.min_duration_sec ?? cur.min_duration_sec, 0, 60, DEFAULT_AUDIO_POLICY.min_duration_sec),
    whisper_url: String(raw.whisper_url ?? cur.whisper_url ?? "").trim().slice(0, 240),
    whisper_model: String(raw.whisper_model ?? cur.whisper_model ?? DEFAULT_AUDIO_POLICY.whisper_model).trim().slice(0, 120) || DEFAULT_AUDIO_POLICY.whisper_model,
    whisper_api_key: raw.whisper_api_key === "••••••" ? cur.whisper_api_key || "" : String(raw.whisper_api_key ?? cur.whisper_api_key ?? "").trim(),
    libretranslate_url: String(raw.libretranslate_url ?? cur.libretranslate_url ?? "").trim().slice(0, 240),
    libretranslate_api_key: raw.libretranslate_api_key === "••••••" ? cur.libretranslate_api_key || "" : String(raw.libretranslate_api_key ?? cur.libretranslate_api_key ?? "").trim(),
  };
}
const log = (admin: any, action: string, entity: string, id: any, detail?: any) => q("INSERT INTO audit_log(tenant_id,user_name,action,entity,entity_id,changed_fields) VALUES($1,$2,$3,$4,$5,$6)", [detail?.tenant_id ?? null, "platform:" + admin.email, action, entity, id ? String(id) : null, detail ? JSON.stringify(detail) : null]);
async function createTenant(b: any, hosting = "shared") {
  const c = await pool.connect(); try { await c.query("BEGIN"); if (!b.company_name || !b.slug || !b.admin_email || (b.admin_password || "").length < 10) throw new Error("company_name, slug, admin_email and a 10+ char admin_password are required");
    const t = (await c.query("INSERT INTO tenants(company_name,slug,industry,contact_name,contact_email,contact_phone,account_type,plan,hosting,max_users,monthly_amount,crm_url,premium_v2,notes) VALUES($1,lower($2),$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *", [b.company_name, b.slug, b.industry, b.contact_name, b.contact_email || b.admin_email, b.contact_phone, b.account_type || "individual", b.plan || "premium", hosting, b.max_users || 50, b.monthly_amount || 0, b.crm_url, !!b.premium_v2, b.notes])).rows[0];
    await c.query("INSERT INTO users(tenant_id,email,password_hash,full_name,role) VALUES($1,lower($2),$3,$4,'admin')", [t.id, b.admin_email, await bcrypt.hash(b.admin_password, 12), b.admin_name || b.contact_name || "Admin"]);
    for (const [i, s] of STAGES.entries()) await c.query("INSERT INTO pipeline_stages(tenant_id,slug,label,color,position,is_default,is_won,is_lost) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [t.id, s[0], s[1], s[2], i, i === 0, s[3] === "won", s[3] === "lost"]);
    const feats: string[] | null = b.features; await c.query("INSERT INTO tenant_features(tenant_id,feature_key,enabled) SELECT $1,key,($2::text[] IS NULL OR key=ANY($2)) FROM feature_definitions", [t.id, feats]); await c.query("COMMIT"); return t; } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); } }
async function handle(req: NextRequest, path: string[]) {
  const [a, b, c2] = path; const method = req.method; const body = ["POST", "PUT", "PATCH"].includes(method) ? await req.json().catch(() => ({})) : {}; const sp = req.nextUrl.searchParams;
  const ADMIN_COOKIE = "naume_admin_session";
  const isHttps = req.nextUrl.protocol === "https:" || String(req.headers.get("x-forwarded-proto") || "").split(",")[0].trim() === "https";
  if (a === "auth" && b === "login") {
    const u = await one("SELECT * FROM platform_admins WHERE email=lower($1)", [body.email || ""]);
    if (!u || !(await bcrypt.compare(body.password || "", u.password_hash))) return fail("Invalid email or password", 401);
    const tok = jwt.sign({ admin: true, id: u.id, email: u.email, name: u.full_name }, SECRET(), { expiresIn: "8h" });
    const res = J({ token: tok, name: u.full_name });
    res.cookies.set(ADMIN_COOKIE, tok, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && isHttps, path: "/api/admin", maxAge: 8 * 3600 });
    return res;
  }
  if (a === "auth" && b === "logout" && method === "POST") {
    const res = J({ ok: true });
    res.cookies.delete({ name: ADMIN_COOKIE, path: "/api/admin" });
    return res;
  }
  if (a === "enquiries" && method === "POST" && !req.headers.get("authorization") && !req.cookies.get(ADMIN_COOKIE)?.value) { if (!body.company || !body.email) return fail("company and email required"); await q("INSERT INTO subscription_enquiries(company,plan,contact,email,team_size,details) VALUES($1,$2,$3,$4,$5,$6)", [body.company, body.plan, body.contact, body.email, body.team_size, body.details]); return J({ ok: true }, 201); }
  const bearerTok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const cookieTok = !bearerTok ? req.cookies.get(ADMIN_COOKIE)?.value || "" : "";
  if (!bearerTok && cookieTok && ["POST", "PUT", "PATCH", "DELETE"].includes(method) && req.headers.get("x-requested-with") !== "fetch") {
    return fail("CSRF check failed", 403);
  }
  let admin: any; try { admin = jwt.verify(bearerTok || cookieTok, SECRET()); if (!admin.admin) throw 0; } catch { return fail("Unauthorized", 401); }
  if (a === "auth" && b === "me") return J({ id: admin.id, email: admin.email, name: admin.name });
  switch (a) {
    case "dashboard": { const t0 = Date.now(); const k = await one(`SELECT (SELECT count(*)::int FROM tenants) tenants,(SELECT count(*)::int FROM tenants WHERE status='active') active,(SELECT count(*)::int FROM tenants WHERE status='trial') trial,(SELECT count(*)::int FROM tenants WHERE status='suspended') suspended,(SELECT count(*)::int FROM users) users,(SELECT count(*)::int FROM leads WHERE deleted_at IS NULL) leads,(SELECT COALESCE(sum(monthly_amount),0)::float FROM tenants WHERE status='active') mrr,(SELECT count(*)::int FROM subscription_enquiries WHERE status='new') new_enquiries,(SELECT COALESCE(sum(amount_inr),0)::float FROM crm_billing_invoices WHERE status='PENDING') pending_invoices`);
      const revTrend = await rows("SELECT to_char(date_trunc('month',created_at),'Mon YY') m, COALESCE(sum(amount_inr) FILTER (WHERE status='PAID'),0)::float revenue FROM crm_billing_invoices WHERE created_at>now()-interval '12 months' GROUP BY date_trunc('month',created_at) ORDER BY date_trunc('month',created_at)");
      return J({ ...k, plans: await rows("SELECT plan, count(*)::int n FROM tenants GROUP BY plan ORDER BY n DESC"), statuses: await rows("SELECT status, count(*)::int n FROM tenants GROUP BY status ORDER BY n DESC"), recent: await rows("SELECT id,company_name,slug,status,plan,created_at FROM tenants ORDER BY created_at DESC LIMIT 6"), audit: await rows("SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 8"), revenue_trend: revTrend, system: { db_ok: true, db_latency_ms: Date.now() - t0, redis: process.env.REDIS_URL ? "configured" : "not configured" } }); }
    case "tenants": case "platform-tenants": {
      if (!b && method === "GET") { const w = a === "platform-tenants" ? "WHERE t.hosting<>'shared'" : ""; return J(await rows(`SELECT t.*, (SELECT count(*)::int FROM users u WHERE u.tenant_id=t.id AND u.is_active) users, (SELECT count(*)::int FROM leads l WHERE l.tenant_id=t.id AND l.deleted_at IS NULL) leads FROM tenants t ${w} ORDER BY t.created_at DESC`)); }
      if (!b && method === "POST") { try { const t = await createTenant(body, a === "platform-tenants" ? body.hosting || "vps" : "shared"); await log(admin, "Tenant Created", "tenant", t.id, { tenant_id: t.id, company: t.company_name }); return J(t, 201); } catch (e: any) { return fail(e.code === "23505" ? "Slug or admin email already exists" : e.message); } }
      if (b && !c2 && method === "GET") { const t = await one("SELECT * FROM tenants WHERE id=$1", [b]); if (!t) return fail("Not found", 404); return J({ ...t, users: await rows("SELECT id,full_name,email,role,is_active,last_login_at FROM users WHERE tenant_id=$1 ORDER BY created_at", [b]), features: await rows("SELECT d.key,d.label,COALESCE(f.enabled,false) enabled FROM feature_definitions d LEFT JOIN tenant_features f ON f.feature_key=d.key AND f.tenant_id=$1 ORDER BY d.label", [b]), invoices: await rows("SELECT * FROM crm_billing_invoices WHERE tenant_id=$1 ORDER BY created_at DESC", [b]), stats: await one("SELECT (SELECT count(*)::int FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL) leads,(SELECT count(*)::int FROM exotel_call_logs WHERE tenant_id=$1) calls,(SELECT count(*)::int FROM whatsapp_messages WHERE tenant_id=$1) messages", [b]), audit: await rows("SELECT * FROM audit_log WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 20", [b]) }); }
      if (b && !c2 && method === "PATCH") { const allowed = ["status", "plan", "company_name", "industry", "contact_name", "contact_email", "contact_phone", "max_users", "monthly_amount", "notes", "crm_url", "premium_v2", "billing_email", "gstin", "trial_ends_at", "hosting"]; const sets: string[] = [], p: any[] = []; for (const k of allowed) if (k in body) { p.push(body[k]); sets.push(`${k}=$${p.length}`); } if (!sets.length) return fail("Nothing to update"); p.push(b); const t = await one(`UPDATE tenants SET ${sets.join(",")} WHERE id=$${p.length} RETURNING *`, p); await log(admin, "status" in body ? "Status Changed" : "Tenant Updated", "tenant", b, { tenant_id: b, ...body }); return J(t); }
      if (b && c2 === "features" && method === "PUT") { for (const [k, v] of Object.entries(body.features || {})) await q("INSERT INTO tenant_features(tenant_id,feature_key,enabled) VALUES($1,$2,$3) ON CONFLICT (tenant_id,feature_key) DO UPDATE SET enabled=$3", [b, k, !!v]); await log(admin, "Features Updated", "tenant", b, { tenant_id: b }); return J({ ok: true }); }
      if (b && method === "DELETE") { await q("DELETE FROM tenants WHERE id=$1", [b]); await log(admin, "Tenant Deleted", "tenant", b); return J({ ok: true }); } break; }
    case "users": { if (!b && method === "GET") { const p: any[] = []; let w = "TRUE"; if (sp.get("role")) { p.push(sp.get("role")); w += ` AND u.role=$${p.length}`; } if (sp.get("q")) { p.push(`%${sp.get("q")}%`); w += ` AND (u.full_name ILIKE $${p.length} OR u.email ILIKE $${p.length})`; } return J(await rows(`SELECT u.id,u.full_name,u.email,u.role,u.is_active,u.last_login_at,u.tenant_id,t.company_name FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE ${w} ORDER BY u.created_at DESC LIMIT 500`, p)); }
      if (b && !c2 && method === "PATCH") { if (body.password) { if (body.password.length < 10) return fail("Password must be 10+ characters"); await q("UPDATE users SET password_hash=$1 WHERE id=$2", [await bcrypt.hash(body.password, 12), b]); } const u = await one("UPDATE users SET full_name=COALESCE($1,full_name), role=COALESCE($2,role), is_active=COALESCE($3,is_active) WHERE id=$4 RETURNING id,full_name,role,is_active", [body.full_name, body.role, body.is_active, b]); await log(admin, "User Updated", "user", b); return J(u); }
      if (b && c2 === "impersonate" && method === "POST") { const u = await one("SELECT * FROM users WHERE id=$1 AND is_active", [b]); if (!u) return fail("User not found", 404); await log(admin, "Impersonation", "user", b, { tenant_id: u.tenant_id, user: u.email }); const exToken = jwt.sign({ imp_uid: u.id, tid: u.tenant_id, imp: admin.email, purpose: "impersonate_exchange", jti: crypto.randomUUID() }, SECRET(), { expiresIn: "60s" }); return J({ url: `${process.env.CRM_WEB_URL || "http://localhost:3000"}/impersonate?token=${exToken}` }); } break; }
    case "billing": { if (method === "GET") return J(await rows("SELECT i.*, t.company_name FROM invoices i JOIN tenants t ON t.id=i.tenant_id ORDER BY i.due_date DESC NULLS LAST LIMIT 500")); if (method === "POST") return J(await one("INSERT INTO invoices(tenant_id,period,amount,due_date) VALUES($1,$2,$3,$4) RETURNING *", [body.tenant_id, body.period, body.amount, body.due_date]), 201); if (method === "PATCH" && b) { await log(admin, "Invoice Paid", "invoice", b); return J(await one("UPDATE invoices SET status=$1, paid_at=CASE WHEN $1='paid' THEN now() END WHERE id=$2 RETURNING *", [body.status, b])); } break; }
    case "accounts": { if (!b && method === "GET") { const inv = await rows("SELECT i.*, t.company_name FROM crm_billing_invoices i JOIN tenants t ON t.id=i.tenant_id ORDER BY i.created_at DESC LIMIT 500"); return J({ invoices: inv, collected: inv.filter((i) => i.status === "PAID").reduce((s, i) => s + +i.amount_inr, 0), pending: inv.filter((i) => i.status === "PENDING").reduce((s, i) => s + +i.amount_inr, 0), open: inv.filter((i) => i.status === "PENDING").length, subscriptions: await rows("SELECT s.*, t.company_name FROM crm_subscriptions s JOIN tenants t ON t.id=s.tenant_id") }); }
      if (!b && method === "POST") { const n = "INV-" + new Date().getFullYear() + "-" + String(Date.now()).slice(-6); const gst = Math.round(body.amount_inr * 0.18 * 100) / 100; const inv = await one("INSERT INTO crm_billing_invoices(tenant_id,number,period_start,period_end,amount_inr,gst_inr,due_date,gstin) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *", [body.tenant_id, n, body.period_start, body.period_end, body.amount_inr, gst, body.due_date, body.gstin]); await log(admin, "Invoice Created", "invoice", inv.id, { tenant_id: body.tenant_id }); return J(inv, 201); }
      if (b && c2 === "close" && method === "POST") { const inv = await one("UPDATE crm_billing_invoices SET status='PAID', paid_at=now() WHERE id=$1 RETURNING *", [b]); await q("INSERT INTO subscription_payments(invoice_id,amount_inr,method) VALUES($1,$2,$3)", [b, inv.amount_inr, body.method || "manual"]); await log(admin, "Invoice Paid", "invoice", b, { tenant_id: inv.tenant_id }); return J(inv); }
      if (b && c2 === "payment-link" && method === "POST") { const s = await platformCfg("razorpay"); if (!s.key_id || !s.key_secret) return fail("Razorpay is not configured (Settings → Billing & Email)", 412); const inv = await one("SELECT i.*, t.company_name, t.contact_email FROM crm_billing_invoices i JOIN tenants t ON t.id=i.tenant_id WHERE i.id=$1", [b]); const r = await fetch("https://api.razorpay.com/v1/payment_links", { method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${s.key_id}:${s.key_secret}`).toString("base64"), "Content-Type": "application/json" }, body: JSON.stringify({ amount: Math.round((+inv.amount_inr + +inv.gst_inr) * 100), currency: "INR", description: `Naume CRM ${inv.number}`, customer: { name: inv.company_name, email: inv.contact_email }, reference_id: inv.number }) }); const j = await r.json(); if (!r.ok) return fail(j.error?.description || "Razorpay error", 502); await q("UPDATE crm_billing_invoices SET razorpay_link_id=$1 WHERE id=$2", [j.id, b]); return J({ url: j.short_url }); } break; }
    case "enquiries": { if (method === "GET") return J(await rows("SELECT * FROM subscription_enquiries ORDER BY created_at DESC")); if (method === "PATCH" && b) return J(await one("UPDATE subscription_enquiries SET status=$1 WHERE id=$2 RETURNING *", [body.status, b])); break; }
    case "audit": { const p: any[] = []; let w = "TRUE"; if (sp.get("q")) { p.push(`%${sp.get("q")}%`); w = `(action ILIKE $1 OR entity ILIKE $1 OR user_name ILIKE $1)`; } return J(await rows(`SELECT a.*, t.company_name FROM audit_log a LEFT JOIN tenants t ON t.id=a.tenant_id WHERE ${w} ORDER BY a.created_at DESC LIMIT 500`, p)); }
    case "database": { if (b === "overview") return J({ size: (await one("SELECT pg_size_pretty(pg_database_size(current_database())) s")).s, version: (await one("SHOW server_version")).server_version, connections: await one("SELECT count(*)::int total, count(*) FILTER (WHERE state='active')::int active FROM pg_stat_activity WHERE datname=current_database()"), tables: await rows("SELECT relname name, n_live_tup::int rows, pg_size_pretty(pg_total_relation_size(relid)) size, pg_total_relation_size(relid)::float bytes, last_autovacuum, last_autoanalyze FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC") });
      if (b === "queries") return J(await rows("SELECT pid, state, now()-query_start AS running_for, left(query,300) query FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND state<>'idle' ORDER BY query_start LIMIT 50"));
      if (b === "slow-queries") {
        const ext = await one("SELECT extname FROM pg_extension WHERE extname='pg_stat_statements'");
        if (!ext) {
          return J({
            enabled: false,
            queries: [],
            message: "Enable pg_stat_statements in Neon SQL Editor: CREATE EXTENSION IF NOT EXISTS pg_stat_statements;",
          });
        }
        try {
          const queries = await rows(
            `SELECT calls::bigint::int AS calls,
                    round(total_exec_time::numeric, 2)::float AS total_ms,
                    round(mean_exec_time::numeric, 2)::float AS mean_ms,
                    round(max_exec_time::numeric, 2)::float AS max_ms,
                    rows::bigint::int AS rows,
                    left(query, 400) AS query
             FROM pg_stat_statements
             WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
               AND query NOT ILIKE '%pg_stat_statements%'
             ORDER BY mean_exec_time DESC
             LIMIT 25`
          );
          return J({ enabled: true, queries });
        } catch (e: any) {
          return J({ enabled: false, queries: [], message: e?.message || "pg_stat_statements unavailable" });
        }
      }
      if (b === "indexes") return J(await rows("SELECT s.relname tbl, s.indexrelname name, pg_size_pretty(pg_relation_size(s.indexrelid)) size, s.idx_scan::int scans, i.indexdef FROM pg_stat_user_indexes s JOIN pg_indexes i ON i.indexname=s.indexrelname AND i.schemaname=s.schemaname ORDER BY s.idx_scan, pg_relation_size(s.indexrelid) DESC LIMIT 200"));
      if (b === "maintenance" && method === "POST") { const known = (await rows("SELECT relname FROM pg_stat_user_tables")).map((r) => r.relname); const t = body.table; if (t && !known.includes(t)) return fail("Unknown table"); const op = body.op; if (!["vacuum", "analyze", "reindex"].includes(op)) return fail("Unknown operation"); const ident = t ? `"${t}"` : ""; await q(op === "reindex" ? `REINDEX TABLE ${ident || "leads"}` : `${op === "vacuum" ? "VACUUM (ANALYZE)" : "ANALYZE"} ${ident}`); await log(admin, "DB Maintenance", "database", t || "all", { op }); return J({ ok: true }); } break; }
    case "settings": { const key = b; if (!["integrations", "ai", "audio_policy", "smtp", "razorpay", "meta", "cloudflare", "google"].includes(key)) return fail("Unknown settings group", 404);
      if (key === "smtp" && c2 === "test" && method === "POST") {
        const s = await platformCfg("smtp");
        const hasResend = Boolean(s.resend_api_key || ((s.host || "").toLowerCase().includes("resend") || String(s.password || "").startsWith("re_")) && s.password);
        if (!hasResend && (!s.host || !s.username || !s.password)) return fail("Save Resend API Key or SMTP Host, Username, and Password first", 400);
        const to = String(body.to || "").trim();
        if (!to || !to.includes("@")) return fail("Enter a valid recipient email address", 400);
        try {
          await testSendMail(s, to, "Naume CRM — Test Email", "Email delivery settings are working cleanly.");
          await log(admin, "SMTP Test Sent", "settings", "smtp", { to });
          return J({ ok: true });
        } catch (e: any) {
          return fail(e?.message || "SMTP delivery failed", 502);
        }
      }
      if (method === "GET") {
        const cfg = key === "audio_policy" ? normalizeAudioPolicyInput({}, await platformCfg(key)) : await platformCfg(key);
        return J(Object.fromEntries(Object.entries(cfg).map(([k, v]) => [k, /key|secret|token|password/i.test(k) && v ? "••••••" : v])));
      }
      if (method === "PUT") {
        const cur = await platformCfg(key);
        const next: any = key === "audio_policy" ? normalizeAudioPolicyInput(body, cur) : { ...cur };
        if (key !== "audio_policy") for (const [k, v] of Object.entries(body)) if (v !== "••••••") next[k] = v;
        await q("INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()", [key, JSON.stringify({ enc: encrypt(next) })]);
        await log(admin, key === "audio_policy" ? "Audio Policy Updated" : "Settings Updated", "settings", key);
        return J({ ok: true });
      } break; }
    case "ai-usage": {
      if (b === "caps" && method === "PUT") {
        const tid = String(body.tenant_id || "").trim();
        if (!/^[0-9a-f-]{36}$/i.test(tid)) return fail("Valid tenant_id required", 400);
        const clampCap = (v: any, min: number, max: number, dflt: number) => Math.max(min, Math.min(max, Number.isFinite(Number(v)) ? Math.round(Number(v)) : dflt));
        const softCalls = clampCap(body.soft_calls_day, 10, 500000, 250);
        const hardCalls = Math.max(softCalls, clampCap(body.hard_calls_day, 10, 500000, 400));
        const softStt = clampCap(body.soft_stt_sec_day, 60, 864000, 1800);
        const hardStt = Math.max(softStt, clampCap(body.hard_stt_sec_day, 60, 864000, 3600));
        const val = { soft_calls_day: softCalls, hard_calls_day: hardCalls, soft_stt_sec_day: softStt, hard_stt_sec_day: hardStt };
        await q("INSERT INTO tenant_settings(tenant_id,key,value) VALUES($1,'ai_limits',$2) ON CONFLICT (tenant_id,key) DO UPDATE SET value=$2, updated_at=now()", [tid, JSON.stringify(val)]);
        await log(admin, "AI Caps Updated", "tenant", tid, { tenant_id: tid, ...val });
        return J({ ok: true, tenant_id: tid, limits: val });
      }
      if (!b && method === "GET") {
        const days = Math.max(1, Math.min(90, Number(sp.get("days")) || 30));
        const summary = await one(`SELECT count(*)::int total_events, COALESCE(sum(cost_estimate_usd),0)::float total_cost_usd, COALESCE(round(sum(audio_seconds)/60.0, 1),0)::float total_audio_minutes, COALESCE(sum(input_tokens + output_tokens),0)::bigint total_tokens, count(*) FILTER (WHERE status='failed')::int failed_events, count(*) FILTER (WHERE status='skipped')::int skipped_events FROM ai_usage_events WHERE created_at >= now() - make_interval(days => $1)`, [days]);
        const by_provider = await rows(`SELECT operation, provider, model, count(*)::int calls, count(*) FILTER (WHERE status='success')::int succeeded, count(*) FILTER (WHERE status='failed')::int failed, count(*) FILTER (WHERE status='skipped')::int skipped, COALESCE(sum(audio_seconds),0)::int audio_seconds, COALESCE(sum(input_tokens),0)::bigint input_tokens, COALESCE(sum(output_tokens),0)::bigint output_tokens, COALESCE(sum(cost_estimate_usd),0)::float cost_usd, COALESCE(round(avg(NULLIF(duration_ms,0))),0)::int avg_ms FROM ai_usage_events WHERE created_at >= now() - make_interval(days => $1) GROUP BY operation, provider, model ORDER BY cost_usd DESC, calls DESC`, [days]);
        const tenants = await rows(`SELECT t.id tenant_id, t.company_name, t.slug, t.plan, t.status, COALESCE(d.ai_calls,0)::int today_ai_calls, COALESCE(d.ai_tokens,0)::int today_ai_tokens, COALESCE(d.stt_seconds,0)::int today_stt_seconds, COALESCE(e.window_calls,0)::int window_calls, COALESCE(e.window_audio_minutes,0)::float window_audio_minutes, COALESCE(e.window_cost_usd,0)::float window_cost_usd, COALESCE(e.failed_calls,0)::int failed_calls, ts.value custom_limits FROM tenants t LEFT JOIN tenant_usage_daily d ON d.tenant_id=t.id AND d.day=(now() AT TIME ZONE 'Asia/Kolkata')::date LEFT JOIN tenant_settings ts ON ts.tenant_id=t.id AND ts.key='ai_limits' LEFT JOIN LATERAL (SELECT count(*)::int window_calls, round(COALESCE(sum(audio_seconds),0)/60.0, 1) window_audio_minutes, COALESCE(sum(cost_estimate_usd),0) window_cost_usd, count(*) FILTER (WHERE status='failed')::int failed_calls FROM ai_usage_events ev WHERE ev.tenant_id=t.id AND ev.created_at >= now() - make_interval(days => $1)) e ON TRUE ORDER BY window_cost_usd DESC, today_ai_calls DESC, t.created_at DESC`, [days]);
        return J({ days, summary, by_provider, tenants });
      }
      break;
    }
    case "system": { const t0 = Date.now(); await q("SELECT 1"); const m = process.memoryUsage(); return J({ node: process.version, platform: `${os.platform()} ${os.arch()}`, uptime_sec: Math.round(process.uptime()), host_uptime_sec: Math.round(os.uptime()), memory_mb: { rss: Math.round(m.rss / 1048576), heap: Math.round(m.heapUsed / 1048576) }, load: os.loadavg(), cpus: os.cpus().length, db: { latency_ms: Date.now() - t0, pool_total: pool.totalCount, pool_idle: pool.idleCount, pool_waiting: pool.waitingCount }, redis: process.env.REDIS_URL ? "configured" : "not configured" }); }
  }
  return fail("Not found", 404);
}
async function platformCfg(key: string) { const r = await one("SELECT value FROM platform_settings WHERE key=$1", [key]); return r ? (r.value.enc ? decrypt(r.value.enc) : r.value) : {}; }
async function testSendMail(s: any, to: string, subject: string, text: string) {
  const resendKey = s.resend_api_key || ((s.host || "").toLowerCase().includes("resend") || String(s.password || "").startsWith("re_") ? s.password : "");
  if (resendKey) {
    const fromAddr = s.from_address || "onboarding@resend.dev";
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `${s.from_name || "Naume CRM"} <${fromAddr}>`, to: [to], subject, text }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || j.error?.message || `Resend error (${r.status})`);
    return true;
  }
  const port = Number(s.port || 465), implicitTls = s.secure === true || port === 465;
  return new Promise((resolve, reject) => {
    let sock: any = implicitTls ? tls.connect(port, s.host, { servername: s.host }) : net.connect(port, s.host);
    let buf = "", stage = "greeting", step = 0;
    const send = (l: string) => sock.write(l + "\r\n");
    const body = [`From: ${s.from_name || "Naume CRM"} <${s.from_address || s.username}>`, `To: ${to}`, `Subject: ${subject}`, `Content-Type: text/plain; charset=utf-8`, ``, `${text}`, `.`].join("\r\n");
    const cmds = [`EHLO naume.local`, `AUTH LOGIN`, Buffer.from(s.username || "").toString("base64"), Buffer.from(s.password || "").toString("base64"), `MAIL FROM:<${s.from_address || s.username}>`, `RCPT TO:<${to}>`, `DATA`, body, `QUIT`];
    const attach = (socket: any) => {
      socket.on("data", (d: Buffer) => {
        buf += d.toString();
        const lines = buf.split("\r\n"); if (lines[lines.length - 1] !== "") return;
        const last = lines.filter(Boolean).pop() || ""; if (/^\d{3}-/.test(last)) return;
        const code = Number(last.slice(0, 3)); const full = buf; buf = "";
        if (code >= 400) { socket.destroy(); return reject(new Error(`SMTP ${code}: ${full.trim()}`)); }
        if (!implicitTls && stage === "greeting") { stage = "ehlo_plain"; return send("EHLO naume.local"); }
        if (!implicitTls && stage === "ehlo_plain") { stage = "starttls"; return send("STARTTLS"); }
        if (!implicitTls && stage === "starttls") { stage = "upgraded"; const up = tls.connect({ socket, servername: s.host }, () => { sock = up; step = 0; send(cmds[step++]); }); up.on("error", reject); attach(up); return; }
        if (step < cmds.length) send(cmds[step++]); else { socket.end(); resolve(true); }
      });
      socket.on("error", reject);
      socket.setTimeout(15000, () => { socket.destroy(); reject(new Error("SMTP timeout")); });
    };
    attach(sock);
  });
}
const run = async (req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) => { try { return await handle(req, (await ctx.params).path); } catch (e: any) { console.error(e); return NextResponse.json({ error: e.message || "Server error" }, { status: 500 }); } };
export { run as GET, run as POST, run as PUT, run as PATCH, run as DELETE };
