import { one, rows, q, getIntegration, platform } from "../util.js"; import { decrypt } from "../crypto.js";
const G = "https://graph.facebook.com/v21.0";
export async function token(tid) { const m = await one("SELECT token_enc FROM meta_connections WHERE tenant_id=$1 AND status='connected' ORDER BY created_at DESC LIMIT 1", [tid]); if (m) return decrypt(m.token_enc).token; return (await platform("meta")).bsp_token || null; }
export async function graph(tid, path, { method = "GET", params = {} } = {}) {
  const t = await token(tid); if (!t) throw Object.assign(new Error("Meta not connected"), { status: 412, code: "no_token" });
  const u = new URL(G + path); const init = { method }; if (method === "GET") for (const [k, v] of Object.entries(params)) u.searchParams.set(k, typeof v === "object" ? JSON.stringify(v) : v); else init.body = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : v]));
  u.searchParams.set("access_token", t); const r = await fetch(u, { ...init, signal: AbortSignal.timeout(15_000) }); const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error?.message || "Meta API error"), { status: r.status === 403 || j.error?.code === 200 ? 403 : 502, code: j.error?.code }); return j; }
export async function accountId(tid) { const a = await one("SELECT ad_account_id FROM ad_account_connections WHERE tenant_id=$1 AND is_active LIMIT 1", [tid]); return a?.ad_account_id; }
export async function balance(tid) { try { const id = await accountId(tid); if (!id) return { available: false, reason: "No ad account connected" };
  const j = await graph(tid, `/${id}`, { params: { fields: "balance,amount_spent,spend_cap,currency,funding_source_details" } }); return { available: true, ...j }; }
  catch (e) { return { available: false, reason: e.code === 200 || e.status === 403 ? "Meta token lacks ads_read or ad account access. Reconnect Meta in Settings → Integrations." : e.message }; } }
export async function sendCapiEvent(tid, lead) { const m = await one("SELECT event_name FROM capi_stage_mappings WHERE tenant_id=$1 AND stage_slug=$2", [tid, lead.stage]); const cfg = await getIntegration(tid, "meta_capi"); if (!m || !cfg.pixel_id || !cfg.access_token) return;
  const crypto = await import("crypto"); const h = (v) => crypto.createHash("sha256").update(String(v || "").trim().toLowerCase()).digest("hex");
  const body = { data: [{ event_name: m.event_name, event_time: Math.floor(Date.now() / 1000), action_source: "system_generated", user_data: { ph: [h((lead.phone || "").replace(/\D/g, ""))], em: lead.email ? [h(lead.email)] : undefined } }] };
  const r = await fetch(`${G}/${cfg.pixel_id}/events?access_token=${cfg.access_token}`, { method: "POST", signal: AbortSignal.timeout(15_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  await q("INSERT INTO capi_events_log(tenant_id,lead_id,event_name,status,response) VALUES($1,$2,$3,$4,$5)", [tid, lead.id, m.event_name, r.ok ? "sent" : "failed", await r.json().catch(() => ({}))]); }
