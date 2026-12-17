import { Router } from "express"; import crypto from "crypto"; import { q, one, rows, wrap, bad, audit, getSetting, setSetting, getIntegration, setIntegration, getStages, invalidateStages, mask } from "../util.js"; import { need } from "../auth.js"; import { encrypt } from "../crypto.js"; import { graph } from "../integrations/meta.js"; import { DEFAULT_DIAL_POLICY, DialPolicySchema } from "../dialPolicy.js"; import { syncGoogleSheet } from "../integrations/google.js"; import { cacheWrap, invalidateTenantCache } from "../redis.js";
const r = Router(); const adm = need("admin", "sub_admin");
r.get("/general", wrap(async (req, res) => { const t = await one("SELECT company_name,slug,plan,created_at FROM tenants WHERE id=$1", [req.user.tid]); res.json({ company_name: t.company_name, timezone: "Asia/Kolkata", currency: "INR", date_format: "DD/MM/YYYY", ...(await getSetting(req.user.tid, "general")), plan: t.plan, workspace: t.slug, created_at: t.created_at }); }));
r.put("/general", adm, wrap(async (req, res) => { const { company_name, ...rest } = req.body; if (company_name) await q("UPDATE tenants SET company_name=$1 WHERE id=$2", [company_name, req.user.tid]); await setSetting(req.user.tid, "general", rest); res.json({ ok: true }); }));
r.get("/work-activity", wrap(async (req, res) => res.json(await getSetting(req.user.tid, "work_activity", { idle_after_sec: 120, away_after_sec: 600 }))));
r.put("/work-activity", adm, wrap(async (req, res) => { await setSetting(req.user.tid, "work_activity", req.body); res.json({ ok: true }); }));
r.get("/stages", wrap(async (req, res) => { res.set("Cache-Control", "private, max-age=30"); res.json(await cacheWrap(req.user.tid, "static:stages", 60, () => getStages(req.user.tid))); }));
r.put("/stages", adm, wrap(async (req, res) => { const st = req.body.stages; if (!Array.isArray(st) || !st.length) throw bad("stages required"); const slugs = st.map((s) => s.slug || s.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  if (new Set(slugs).size !== slugs.length) throw bad("Duplicate stage names");
  const used = (await rows("SELECT DISTINCT stage FROM leads WHERE tenant_id=$1", [req.user.tid])).map((x) => x.stage); const gone = used.filter((u) => !slugs.includes(u)); if (gone.length) throw bad("Stages still used by leads: " + gone.join(", "));
  for (let i = 0; i < st.length; i++) await q(`INSERT INTO pipeline_stages(tenant_id,slug,label,color,position,is_default,is_won,is_lost) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (tenant_id,slug) DO UPDATE SET label=$3,color=$4,position=$5,is_default=$6,is_won=$7,is_lost=$8`, [req.user.tid, slugs[i], st[i].label, st[i].color || "#71717a", i, !!st[i].is_default, !!st[i].is_won, !!st[i].is_lost]);
  await q("DELETE FROM pipeline_stages WHERE tenant_id=$1 AND slug<>ALL($2::text[])", [req.user.tid, slugs]); invalidateStages(req.user.tid); await audit(req, "settings.stages", "pipeline", null); res.json({ ok: true }); }));
r.get("/lead-columns", wrap(async (req, res) => { const found = await rows("SELECT k key, count(*)::int leads FROM leads, jsonb_object_keys(custom_fields) k WHERE tenant_id=$1 AND deleted_at IS NULL GROUP BY k ORDER BY leads DESC", [req.user.tid]); const sel = await rows("SELECT key FROM custom_field_definitions WHERE tenant_id=$1 AND show_in_list", [req.user.tid]);
  res.json(found.map((f) => ({ ...f, shown: sel.some((s) => s.key === f.key) }))); }));
r.put("/lead-columns", adm, wrap(async (req, res) => { await q("DELETE FROM custom_field_definitions WHERE tenant_id=$1", [req.user.tid]); for (const k of req.body.keys || []) await q("INSERT INTO custom_field_definitions(tenant_id,key,label,show_in_list) VALUES($1,$2,$2,true)", [req.user.tid, k]); res.json({ ok: true }); }));
for (const [path, table, cols] of [["sources", "lead_sources", ["slug", "label"]], ["tags", "tags", ["name", "color"]], ["campaign-categories", "campaign_category_definitions", ["name"]]]) {
  r.get("/" + path, wrap(async (req, res) => { res.set("Cache-Control", "private, max-age=30"); res.json(await cacheWrap(req.user.tid, "static:" + path, 60, () => rows(`SELECT * FROM ${table} WHERE tenant_id=$1 ORDER BY 2`, [req.user.tid]))); }));
  r.post("/" + path, adm, wrap(async (req, res) => { const v = cols.map((c) => req.body[c] ?? null); if (!v[0]) throw bad(cols[0] + " required"); const row = await one(`INSERT INTO ${table}(tenant_id,${cols.join(",")}) VALUES($1,${cols.map((_, i) => "$" + (i + 2)).join(",")}) RETURNING *`, [req.user.tid, ...v]); await invalidateTenantCache(req.user.tid); res.status(201).json(row); }));
  r.delete("/" + path + "/:id", adm, wrap(async (req, res) => { await q(`DELETE FROM ${table} WHERE id=$1 AND tenant_id=$2`, [req.params.id, req.user.tid]); await invalidateTenantCache(req.user.tid); res.json({ ok: true }); })); }
r.get("/region-rules", wrap(async (req, res) => { res.set("Cache-Control", "private, max-age=30"); res.json(await cacheWrap(req.user.tid, "static:region-rules", 60, async () => ({ regions: await rows("SELECT * FROM tenant_region_definitions WHERE tenant_id=$1", [req.user.tid]), rules: await rows("SELECT * FROM campaign_region_rules WHERE tenant_id=$1", [req.user.tid]) }))); }));
r.post("/region-rules", adm, wrap(async (req, res) => { const b = req.body; await q("INSERT INTO tenant_region_definitions(tenant_id,key,label) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [req.user.tid, b.region_key, b.label || b.region_key]); const row = await one("INSERT INTO campaign_region_rules(tenant_id,region_key,match_type,pattern) VALUES($1,$2,$3,$4) RETURNING *", [req.user.tid, b.region_key, b.match_type || "phone_prefix", b.pattern]); await invalidateTenantCache(req.user.tid); res.status(201).json(row); }));
r.get("/whatsapp", wrap(async (req, res) => res.json({ connections: await rows("SELECT id,phone_number_id,waba_id,display_number,status FROM whatsapp_connections WHERE tenant_id=$1", [req.user.tid]), flows: await rows("SELECT * FROM whatsapp_flows WHERE tenant_id=$1", [req.user.tid]), autoreply: await getSetting(req.user.tid, "wa_autoreply", { enabled: false, message: "", ai: false }) })));
r.put("/whatsapp/autoreply", adm, wrap(async (req, res) => { await setSetting(req.user.tid, "wa_autoreply", req.body); res.json({ ok: true }); }));
r.post("/whatsapp/connect", adm, wrap(async (req, res) => { const { phone_number_id, waba_id, token, display_number } = req.body; if (!phone_number_id || !token) throw bad("phone_number_id and token required");
  const t = await fetch(`https://graph.facebook.com/v21.0/${phone_number_id}?access_token=${token}`); if (!t.ok) throw bad("Meta rejected these WhatsApp credentials", 400); const verify = crypto.randomBytes(8).toString("hex");
  res.status(201).json(await one("INSERT INTO whatsapp_connections(tenant_id,phone_number_id,waba_id,display_number,access_token_enc,verify_token,status) VALUES($1,$2,$3,$4,$5,$6,'connected') RETURNING id,phone_number_id,verify_token,status", [req.user.tid, phone_number_id, waba_id, display_number, encrypt({ token }), verify])); }));
r.get("/integrations/:provider", wrap(async (req, res) => res.json(mask(await getIntegration(req.user.tid, req.params.provider)))));
r.put("/integrations/:provider", adm, wrap(async (req, res) => { const cur = await getIntegration(req.user.tid, req.params.provider); const next = { ...cur }; for (const [k, v] of Object.entries(req.body)) if (v !== "••••••" && v !== "") next[k] = v; await setIntegration(req.user.tid, req.params.provider, next); await audit(req, "integration.save", "integration", req.params.provider); res.json({ ok: true }); }));
r.get("/exophones", wrap(async (req, res) => { res.set("Cache-Control", "private, max-age=30"); res.json(await cacheWrap(req.user.tid, "static:exophones", 60, () => rows("SELECT * FROM tenant_exophones WHERE tenant_id=$1", [req.user.tid]))); }));
r.post("/exophones", adm, wrap(async (req, res) => { const row = await one("INSERT INTO tenant_exophones(tenant_id,number,label,is_default) VALUES($1,$2,$3,$4) RETURNING *", [req.user.tid, req.body.number, req.body.label, !!req.body.is_default]); await invalidateTenantCache(req.user.tid); res.status(201).json(row); }));
r.get("/meta", wrap(async (req, res) => res.json({ connection: await one("SELECT id,user_name,status,created_at FROM meta_connections WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 1", [req.user.tid]), pages: await rows("SELECT id,page_id,page_name,is_active FROM page_connections WHERE tenant_id=$1", [req.user.tid]), accounts: await rows("SELECT id,ad_account_id,name,is_active FROM ad_account_connections WHERE tenant_id=$1", [req.user.tid]) })));
r.post("/meta/connect", adm, wrap(async (req, res) => { const token = req.body.token; if (!token) throw bad("Access token required"); const me = await (await fetch(`https://graph.facebook.com/v21.0/me?access_token=${token}`)).json(); if (me.error) throw bad(me.error.message);
  await q("DELETE FROM meta_connections WHERE tenant_id=$1", [req.user.tid]); await q("INSERT INTO meta_connections(tenant_id,token_enc,user_name) VALUES($1,$2,$3)", [req.user.tid, encrypt({ token }), me.name]);
  const pgJson = await (await fetch(`https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token&access_token=${token}`)).json();
  const acJson = await (await fetch(`https://graph.facebook.com/v21.0/me/adaccounts?fields=id,name,currency&access_token=${token}`)).json();
  const pages = pgJson.data || []; const accts = acJson.data || [];
  for (const p of pages) { const up = await q("UPDATE page_connections SET page_name=$3, page_token_enc=$4 WHERE tenant_id=$1 AND page_id=$2", [req.user.tid, p.id, p.name, encrypt({ token: p.access_token })]); if (!up.rowCount) await q("INSERT INTO page_connections(tenant_id,page_id,page_name,page_token_enc,is_active) VALUES($1,$2,$3,$4,false)", [req.user.tid, p.id, p.name, encrypt({ token: p.access_token })]); }
  for (const a of accts) { const up = await q("UPDATE ad_account_connections SET name=$3, currency=$4 WHERE tenant_id=$1 AND ad_account_id=$2", [req.user.tid, a.id, a.name, a.currency]); if (!up.rowCount) await q("INSERT INTO ad_account_connections(tenant_id,ad_account_id,name,currency,is_active) VALUES($1,$2,$3,$4,false)", [req.user.tid, a.id, a.name, a.currency]); }
  res.json({ user: me.name, pages: pages.length, adAccounts: accts.length, pagesError: pgJson.error?.message || null, accountsError: acJson.error?.message || null }); }));
r.post("/meta/select", adm, wrap(async (req, res) => { const { page_id, ad_account_id } = req.body; if (page_id) { await q("UPDATE page_connections SET is_active=(page_id=$2) WHERE tenant_id=$1", [req.user.tid, page_id]); const pg = await one("SELECT page_token_enc FROM page_connections WHERE tenant_id=$1 AND page_id=$2", [req.user.tid, page_id]);
    if (pg) { const { decrypt } = await import("../crypto.js"); await fetch(`https://graph.facebook.com/v21.0/${page_id}/subscribed_apps`, { method: "POST", body: new URLSearchParams({ subscribed_fields: "leadgen", access_token: decrypt(pg.page_token_enc).token }) }).catch(() => {}); } }
  if (ad_account_id) await q("UPDATE ad_account_connections SET is_active=(ad_account_id=$2) WHERE tenant_id=$1", [req.user.tid, ad_account_id]); res.json({ ok: true }); }));
r.get("/capi", wrap(async (req, res) => res.json(await rows("SELECT * FROM capi_stage_mappings WHERE tenant_id=$1", [req.user.tid]))));
r.put("/capi", adm, wrap(async (req, res) => { await q("DELETE FROM capi_stage_mappings WHERE tenant_id=$1", [req.user.tid]); for (const m of req.body.mappings || []) await q("INSERT INTO capi_stage_mappings VALUES($1,$2,$3)", [req.user.tid, m.stage_slug, m.event_name]); res.json({ ok: true }); }));
r.get("/web-forms", wrap(async (req, res) => res.json(await rows("SELECT * FROM web_forms WHERE tenant_id=$1", [req.user.tid]))));
r.post("/web-forms", adm, wrap(async (req, res) => res.status(201).json(await one("INSERT INTO web_forms(tenant_id,name,field_map) VALUES($1,$2,$3) RETURNING *", [req.user.tid, req.body.name, req.body.field_map || {}]))));
r.get("/activity-log", wrap(async (req, res) => res.json(await rows("SELECT * FROM audit_log WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 200", [req.user.tid]))));
r.get("/dial-policy", wrap(async (req, res) => res.json({ ...DEFAULT_DIAL_POLICY, ...(await getSetting(req.user.tid, "dial_policy", {})) })));
r.put("/dial-policy", adm, wrap(async (req, res) => {
  const parsed = DialPolicySchema.safeParse(req.body || {});
  if (!parsed.success) throw bad(parsed.error.issues[0]?.message || "Invalid dial policy");
  const cur = { ...DEFAULT_DIAL_POLICY, ...(await getSetting(req.user.tid, "dial_policy", {})) };
  const next = { ...cur, ...parsed.data };
  await setSetting(req.user.tid, "dial_policy", next);
  await audit(req, "settings.dial_policy", "dial_policy", req.user.tid);
  res.json(next);
}));
r.get("/routing", wrap(async (req, res) => {
  const rules = await rows("SELECT m.*, u.full_name user_name FROM agent_source_mappings m LEFT JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1 ORDER BY m.priority ASC, m.created_at ASC", [req.user.tid]);
  const config = await getSetting(req.user.tid, "lead_routing", { auto_round_robin: false, roles: ["agent", "manager"] });
  res.json({ rules, config });
}));
r.post("/routing", adm, wrap(async (req, res) => {
  const { user_id, campaign = null, ad_set = null, form_name = null, source = null, priority = 10 } = req.body || {};
  if (!user_id) throw bad("user_id required");
  const rule = await one(
    "INSERT INTO agent_source_mappings(tenant_id, user_id, campaign, ad_set, form_name, source, priority) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
    [req.user.tid, user_id, campaign || null, ad_set || null, form_name || null, source || null, Number(priority) || 10]
  );
  res.status(201).json(rule);
}));
r.delete("/routing/:id", adm, wrap(async (req, res) => {
  await q("DELETE FROM agent_source_mappings WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]);
  res.json({ ok: true });
}));
r.put("/routing/config", adm, wrap(async (req, res) => {
  const next = { auto_round_robin: Boolean(req.body?.auto_round_robin), roles: Array.isArray(req.body?.roles) && req.body.roles.length ? req.body.roles : ["agent", "manager"] };
  await setSetting(req.user.tid, "lead_routing", next);
  res.json(next);
}));
r.get("/automation", wrap(async (req, res) => res.json(await getSetting(req.user.tid, "automation", { inactive_nudge_enabled: false, inactive_hours: 72, auto_transcribe_calls: false }))));
r.put("/automation", adm, wrap(async (req, res) => {
  const next = { inactive_nudge_enabled: Boolean(req.body?.inactive_nudge_enabled), inactive_hours: Math.max(1, Number(req.body?.inactive_hours || 72)), auto_transcribe_calls: Boolean(req.body?.auto_transcribe_calls) };
  await setSetting(req.user.tid, "automation", next);
  res.json(next);
}));
r.get("/google-sheets/status", wrap(async (req, res) => {
  const conn = await one("SELECT id, sheet_id, tab, last_sync_at, last_pushed_at FROM google_sheets_connections WHERE tenant_id=$1 LIMIT 1", [req.user.tid]);
  const logs = await rows("SELECT * FROM google_sheets_import_log WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 10", [req.user.tid]);
  res.json({ connection: conn || null, logs });
}));
r.post("/google-sheets/sync", adm, wrap(async (req, res) => {
  const out = await syncGoogleSheet(req.user.tid, { direction: req.body?.direction || "both", tab: req.body?.tab || "Sheet1" });
  res.json(out);
}));
r.get("/usage", wrap(async (req, res) => {
  const { getTenantAiLimits } = await import("../integrations/ai.js");
  const limits = await getTenantAiLimits(req.user.tid);
  const today = await one(
    "SELECT COALESCE(ai_calls,0)::int ai_calls, COALESCE(ai_tokens,0)::int ai_tokens, COALESCE(stt_calls,0)::int stt_calls, COALESCE(stt_seconds,0)::int stt_seconds FROM tenant_usage_daily WHERE tenant_id=$1 AND day=(now() AT TIME ZONE 'Asia/Kolkata')::date",
    [req.user.tid]
  ) || { ai_calls: 0, ai_tokens: 0, stt_calls: 0, stt_seconds: 0 };
  const days = await rows("SELECT day, ai_calls, ai_tokens, stt_calls, stt_seconds FROM tenant_usage_daily WHERE tenant_id=$1 ORDER BY day DESC LIMIT 30", [req.user.tid]);
  const retention = await getSetting(req.user.tid, "retention_policy", { recording_retention_days: 90, opt_in_purge: false, notify_days_before: 7 });
  res.json({ today, limits, days, retention });
}));
r.put("/retention", adm, wrap(async (req, res) => {
  const b = req.body || {};
  const next = {
    recording_retention_days: Math.max(7, Math.min(3650, Number(b.recording_retention_days) || 90)),
    opt_in_purge: Boolean(b.opt_in_purge),
    notify_days_before: Math.max(1, Math.min(30, Number(b.notify_days_before) || 7)),
  };
  await setSetting(req.user.tid, "retention_policy", next);
  await audit(req, "settings.retention", "retention", req.user.tid);
  res.json(next);
}));

r.get("/lead-categories", wrap(async (req, res) => {
  res.json(await rows("SELECT * FROM lead_category_definitions WHERE tenant_id=$1 ORDER BY category ASC, sub_category ASC NULLS FIRST", [req.user.tid]));
}));
r.post("/lead-categories", adm, wrap(async (req, res) => {
  const category = String(req.body?.category || "").trim();
  const sub = req.body?.sub_category ? String(req.body.sub_category).trim() : null;
  const color = req.body?.color ? String(req.body.color).trim() : "#6366f1";
  const desc = req.body?.description ? String(req.body.description).trim() : null;
  if (!category) throw bad("category required");
  const existing = await one(
    "SELECT * FROM lead_category_definitions WHERE tenant_id=$1 AND lower(category)=lower($2) AND COALESCE(lower(sub_category),'')=COALESCE(lower($3),'')",
    [req.user.tid, category, sub]
  );
  if (existing) {
    const upd = await one("UPDATE lead_category_definitions SET color=$1, description=$2 WHERE id=$3 RETURNING *", [color, desc, existing.id]);
    return res.json(upd);
  }
  const row = await one(
    "INSERT INTO lead_category_definitions(tenant_id,category,sub_category,description,color) VALUES($1,$2,$3,$4,$5) RETURNING *",
    [req.user.tid, category, sub, desc, color]
  );
  res.status(201).json(row);
}));
r.delete("/lead-categories/:id", adm, wrap(async (req, res) => {
  await q("DELETE FROM lead_category_definitions WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]);
  res.json({ ok: true });
}));

function normalizeChannels(raw = {}) {
  return {
    show_instagram: raw?.show_instagram !== false,
    show_email: raw?.show_email !== false,
    show_sheets: raw?.show_sheets !== false,
    show_other: raw?.show_other !== false,
  };
}

r.get("/channels", wrap(async (req, res) => {
  const channels = await getSetting(req.user.tid, "channels", {});
  res.json(normalizeChannels(channels));
}));
r.put("/channels", adm, wrap(async (req, res) => {
  const prev = normalizeChannels(await getSetting(req.user.tid, "channels", {}));
  const b = req.body || {};
  const next = {
    show_instagram: b.show_instagram !== undefined ? b.show_instagram !== false : prev.show_instagram,
    show_email: b.show_email !== undefined ? b.show_email !== false : prev.show_email,
    show_sheets: b.show_sheets !== undefined ? b.show_sheets !== false : prev.show_sheets,
    show_other: b.show_other !== undefined ? b.show_other !== false : prev.show_other,
  };
  await setSetting(req.user.tid, "channels", next);
  const hasFeatureRows = await one("SELECT 1 FROM tenant_features WHERE tenant_id=$1 LIMIT 1", [req.user.tid]);
  if (hasFeatureRows && b.show_instagram !== undefined) {
    await q(
      "INSERT INTO tenant_features(tenant_id,feature_key,enabled) VALUES($1,'instagram',$2) ON CONFLICT (tenant_id,feature_key) DO UPDATE SET enabled=$2",
      [req.user.tid, next.show_instagram]
    );
  }
  await audit(req, "settings.channels", "channels", req.user.tid, Object.keys(b));
  res.json(next);
}));

r.get("/instagram", wrap(async (req, res) => {
  res.json({
    connections: await rows(
      "SELECT id,ig_account_id,ig_username,page_id,verify_token,status,created_at FROM instagram_connections WHERE tenant_id=$1 ORDER BY created_at DESC",
      [req.user.tid]
    ),
  });
}));
r.post("/instagram/connect", adm, wrap(async (req, res) => {
  const { ig_account_id, ig_username = "", page_id = "", access_token } = req.body || {};
  if (!ig_account_id || !access_token) throw bad("ig_account_id and access_token are required");
  const verify = crypto.randomBytes(8).toString("hex");
  const row = await one(
    `INSERT INTO instagram_connections(tenant_id,ig_account_id,ig_username,page_id,access_token_enc,verify_token,status)
     VALUES($1,$2,$3,$4,$5,$6,'connected')
     ON CONFLICT (tenant_id, ig_account_id) DO UPDATE
       SET ig_username=EXCLUDED.ig_username, page_id=EXCLUDED.page_id, access_token_enc=EXCLUDED.access_token_enc, status='connected', updated_at=now()
     RETURNING id,ig_account_id,ig_username,page_id,verify_token,status`,
    [req.user.tid, String(ig_account_id).trim(), ig_username.trim() || null, page_id.trim() || null, encrypt({ token: access_token.trim() }), verify]
  );
  res.status(201).json(row);
}));
r.delete("/instagram/:id", adm, wrap(async (req, res) => {
  await q("DELETE FROM instagram_connections WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]);
  res.json({ ok: true });
}));

export default r;
