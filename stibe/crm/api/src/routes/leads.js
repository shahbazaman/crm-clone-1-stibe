import { Router } from "express"; import bcrypt from "bcryptjs";
import { q, one, rows, wrap, bad, audit, logActivity, toCsv, normPhone, getIntegration, paginate } from "../util.js"; import { isManager } from "../auth.js";
import { routeLeadToCounselor } from "../routing.js";
import { recomputeLeadScore, recomputeAllScores } from "../scoring.js";
import { invalidateTenantCache } from "../redis.js";
const r = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function encodeCursor(ts, id) {
  if (!ts || !id) return null;
  return Buffer.from(JSON.stringify({ ts: new Date(ts).toISOString(), id }), "utf8").toString("base64url");
}
function decodeCursor(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!parsed?.ts || !parsed?.id || !UUID_RE.test(String(parsed.id))) return null;
    const d = new Date(parsed.ts);
    if (Number.isNaN(d.getTime())) return null;
    return { ts: d.toISOString(), id: String(parsed.id) };
  } catch {
    return null;
  }
}
const SORT = { created_desc: "l.created_at DESC, l.id DESC", created_asc: "l.created_at ASC, l.id ASC", name_asc: "l.name ASC", name_desc: "l.name DESC", stage_asc: "s.position ASC", stage_desc: "s.position DESC",
  age_oldest: "l.created_at ASC, l.id ASC", age_newest: "l.created_at DESC, l.id DESC", activity_recent: "l.last_activity_at DESC NULLS LAST", activity_oldest: "l.last_activity_at ASC NULLS FIRST",
  priority_urgent: "array_position(ARRAY['urgent','high','medium','low'],l.priority)", priority_low: "array_position(ARRAY['low','medium','high','urgent'],l.priority)" };
function where(req, extra = []) {
  const p = [req.user.tid], w = ["l.tenant_id=$1", "l.deleted_at IS NULL", ...extra]; const f = req.query; const add = (sql, v) => { p.push(v); w.push(sql.replaceAll("?", "$" + p.length)); };
  if (f.q) add("(l.name ILIKE ? OR l.phone ILIKE ? OR l.email ILIKE ? OR l.company ILIKE ?)", `%${f.q}%`);
  if (f.source === "inbound_call") w.push("l.source IN ('inbound_call','inbound')"); else if (f.source && f.source !== "all") add("l.source=?", f.source);
  if (f.tab === "routed") w.push("l.routed_from IS NOT NULL"); if (f.stage) add("l.stage=?", f.stage); if (f.priority) add("l.priority=?", f.priority);
  if (f.assigned === "unassigned") w.push("l.assigned_to IS NULL"); else if (f.assigned) add("l.assigned_to=?", f.assigned);
  if (f.campaign) add("l.campaign=?", f.campaign); if (f.ad_set) add("l.ad_set=?", f.ad_set); if (f.region) add("l.region=?", f.region);
  if (f.from) add("l.created_at>=?", f.from); if (f.to) add("l.created_at<?::date+1", f.to);
  if (!isManager(req.user)) add("l.assigned_to=?", req.user.uid); // agents see only their own leads
  return [w.join(" AND "), p];
}
r.get("/", wrap(async (req, res) => {
  const [wBase, pBase] = where(req);
  const { limit, offset } = paginate(req, 25, 200);
  const sortKey = req.query.sort || "created_desc";
  const supportsCursor = sortKey === "created_desc" || sortKey === "age_newest";
  const cursor = supportsCursor ? decodeCursor(req.query.cursor) : null;
  if (req.query.cursor && supportsCursor && !cursor) throw bad("Invalid cursor");

  const p = [...pBase];
  let wQuery = wBase;
  if (cursor) {
    p.push(cursor.ts, cursor.id);
    wQuery += ` AND (l.created_at, l.id) < ($${p.length - 1}::timestamptz, $${p.length}::uuid)`;
  }

  const limIdx = p.length + 1;
  const queryParams = cursor ? [...p, limit + 1] : [...p, limit + (supportsCursor ? 1 : 0), offset];
  const offClause = cursor ? "" : ` OFFSET $${limIdx + 1}`;
  const needTotal = !cursor || req.query.include_total === "1";

  const [raw, totalRow] = await Promise.all([
    rows(
      `SELECT l.id, l.tenant_id, l.name, l.phone, l.email, l.company, l.source, l.stage, l.priority,
              l.assigned_to, l.campaign, l.ad_set, l.city, l.state, l.board, l.class_grade, l.tags,
              l.score, l.routed_from, l.converted_at, l.last_activity_at, l.created_at, l.updated_at,
              u.full_name assignee_name, s.label stage_label, s.color stage_color
       FROM leads l
       LEFT JOIN users u ON u.id=l.assigned_to
       LEFT JOIN pipeline_stages s ON s.tenant_id=l.tenant_id AND s.slug=l.stage
       WHERE ${wQuery}
       ORDER BY ${SORT[sortKey] || SORT.created_desc}
       LIMIT $${limIdx}${offClause}`,
      queryParams
    ),
    needTotal ? one(`SELECT count(*)::int n FROM leads l WHERE ${wBase}`, pBase) : Promise.resolve(null),
  ]);

  const hasMore = supportsCursor && raw.length > limit;
  const data = hasMore ? raw.slice(0, limit) : raw;
  const last = data.length ? data[data.length - 1] : null;
  const nextCursor = hasMore && last ? encodeCursor(last.created_at, last.id) : null;
  res.json({ data, total: totalRow ? totalRow.n : null, nextCursor, hasMore });
}));
r.get("/counts", wrap(async (req, res) => {
  const [w, p] = where({ ...req, query: {} }); const by = await rows(`SELECT l.source, count(*)::int n FROM leads l WHERE ${w} GROUP BY l.source`, p);
  res.json({ total: by.reduce((a, b) => a + b.n, 0), bySource: Object.fromEntries(by.map((b) => [b.source, b.n])), routed: (await one(`SELECT count(*)::int n FROM leads l WHERE ${w} AND l.routed_from IS NOT NULL`, p)).n });
}));
r.get("/export", wrap(async (req, res) => { const [w, p] = where(req); const d = await rows(`SELECT l.name,l.phone,l.email,l.source,l.stage,l.campaign,l.ad_set,l.priority,l.created_at FROM leads l WHERE ${w} ORDER BY l.created_at DESC`, p);
  res.type("text/csv").send(toCsv(["name", "phone", "email", "source", "stage", "campaign", "ad_set", "priority", "created_at"], d)); }));
r.get("/check-duplicate", wrap(async (req, res) => {
  const clean = normPhone(req.query.phone || "");
  const tail = clean.replace(/\D/g, "").slice(-10);
  if (!tail || tail.length < 6) return res.json({ duplicate: false, matches: [] });
  const matches = await rows(
    `SELECT id, name, phone, email, stage, created_at FROM leads
     WHERE tenant_id=$1 AND deleted_at IS NULL AND (phone=$2 OR right(regexp_replace(COALESCE(phone,''),'\\D','','g'),10)=$3)
     ORDER BY created_at DESC LIMIT 5`,
    [req.user.tid, clean, tail]
  );
  res.json({ duplicate: matches.length > 0, matches });
}));
r.post("/recompute-scores", wrap(async (req, res) => {
  const updated = await recomputeAllScores(req.user.tid);
  res.json({ ok: true, updated });
}));
r.get("/duplicates", wrap(async (req, res) => res.json(await rows(`SELECT phone, count(*)::int n, json_agg(json_build_object('id',id,'name',name,'stage',stage,'created_at',created_at) ORDER BY created_at) leads FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND phone IS NOT NULL AND phone<>'' GROUP BY phone HAVING count(*)>1 ORDER BY n DESC LIMIT 200`, [req.user.tid]))));
r.post("/duplicates/merge", wrap(async (req, res) => {
  const { primary, duplicates = [] } = req.body;
  if (!primary || !duplicates.length) throw bad("primary and duplicates required");
  const primaryLead = await one(
    "SELECT id FROM leads WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL",
    [primary, req.user.tid]
  );
  if (!primaryLead) throw bad("Primary lead not found", 404);
  const mergeIds = duplicates.filter((d) => d && d !== primary);
  if (mergeIds.length) {
    for (const t of ["activities", "notes", "reminders", "exotel_call_logs", "whatsapp_messages"]) {
      await q(`UPDATE ${t} SET lead_id=$1 WHERE lead_id=ANY($2::uuid[]) AND tenant_id=$3`, [primary, mergeIds, req.user.tid]);
    }
    await q("UPDATE leads SET deleted_at=now(), deleted_by=$2 WHERE id=ANY($1::uuid[]) AND tenant_id=$3", [mergeIds, req.user.uid, req.user.tid]);
  }
  await invalidateTenantCache(req.user.tid);
  await audit(req, "lead.merge", "lead", primary, { merged: mergeIds });
  res.json({ ok: true, merged: mergeIds.length });
}));
r.post("/", wrap(async (req, res) => {
  const b = req.body; if (!b.name && !b.phone) throw bad("Name or phone is required"); const phone = normPhone(b.phone);
  const l = await one(`INSERT INTO leads(tenant_id,name,phone,email,company,source,stage,assigned_to,priority,campaign,ad_set,region,state,city,board,class_grade,qualification,parent_name,custom_fields,created_by,last_activity_at)
    VALUES($1,$2,$3,$4,$5,$6,COALESCE($7,(SELECT slug FROM pipeline_stages WHERE tenant_id=$1 ORDER BY is_default DESC, position LIMIT 1),'new_inquiry'),$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,now()) RETURNING *`,
    [req.user.tid, b.name, phone, b.email, b.company, b.source || "manual", b.stage, b.assigned_to || (isManager(req.user) ? null : req.user.uid), b.priority || "medium", b.campaign, b.ad_set, b.region, b.state, b.city, b.board, b.class_grade, b.qualification, b.parent_name, b.custom_fields || {}, req.user.uid]);
  await logActivity(req.user.tid, l.id, req.user.uid, "lead_created", "Lead created", null, { source: l.source });
  if (!l.assigned_to) await routeLeadToCounselor(req.user.tid, l).catch(() => {});
  const score = await recomputeLeadScore(req.user.tid, l.id);
  const fresh = await one("SELECT * FROM leads WHERE id=$1 AND tenant_id=$2", [l.id, req.user.tid]);
  await audit(req, "lead.create", "lead", l.id); res.status(201).json(fresh || { ...l, score });
}));
r.post("/import", wrap(async (req, res) => { // body: { rows:[{name,phone,email,...}], source }
  const inputRows = Array.isArray(req.body.rows) ? req.body.rows : [];
  const source = req.body.source || "csv";
  const candidatePhones = [];
  const prepared = [];
  let skipped = 0;

  for (const x of inputRows) {
    const phone = normPhone(x.phone);
    if (!x.name && !phone) {
      skipped++;
      continue;
    }
    if (phone) candidatePhones.push(phone);
    prepared.push({ ...x, phone: phone || null });
  }

  const existingPhones = new Set();
  if (candidatePhones.length) {
    const matched = await rows(
      "SELECT DISTINCT phone FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND phone=ANY($2::text[])",
      [req.user.tid, Array.from(new Set(candidatePhones))]
    );
    for (const m of matched) if (m.phone) existingPhones.add(m.phone);
  }

  const toInsert = [];
  for (const x of prepared) {
    if (x.phone && existingPhones.has(x.phone)) {
      skipped++;
      continue;
    }
    if (x.phone) existingPhones.add(x.phone);
    toInsert.push(x);
  }

  for (let i = 0; i < toInsert.length; i += 200) {
    const chunk = toInsert.slice(i, i + 200);
    await q(
      `INSERT INTO leads(tenant_id,name,phone,email,source,campaign,city,state,board,class_grade,created_by,last_activity_at)
       SELECT $1, nm, ph, em, $2, cmp, ct, st, brd, grd, $3, now()
       FROM unnest($4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[])
         AS t(nm, ph, em, cmp, ct, st, brd, grd)`,
      [
        req.user.tid,
        source,
        req.user.uid,
        chunk.map((x) => x.name || null),
        chunk.map((x) => x.phone || null),
        chunk.map((x) => x.email || null),
        chunk.map((x) => x.campaign || null),
        chunk.map((x) => x.city || null),
        chunk.map((x) => x.state || null),
        chunk.map((x) => x.board || null),
        chunk.map((x) => x.class_grade || null),
      ]
    );
  }

  if (toInsert.length) await invalidateTenantCache(req.user.tid);
  await audit(req, "lead.import", "lead", null, { imported: toInsert.length, skipped });
  res.json({ imported: toInsert.length, skipped });
}));
r.post("/bulk-assign", wrap(async (req, res) => { const { ids, filter, assigned_to } = req.body; if (!assigned_to) throw bad("assigned_to required");
  let n; if (ids?.length) n = (await q("UPDATE leads SET assigned_to=$1, updated_at=now() WHERE tenant_id=$2 AND id=ANY($3::uuid[])", [assigned_to, req.user.tid, ids])).rowCount;
  else { const [w, p] = where({ ...req, query: filter || {} }); p.push(assigned_to); n = (await q(`UPDATE leads l SET assigned_to=$${p.length}, updated_at=now() WHERE ${w}`, p)).rowCount; }
  await invalidateTenantCache(req.user.tid); await audit(req, "lead.bulk_assign", "lead", null, { assigned_to, count: n }); res.json({ updated: n }); }));
r.post("/route-campaign", wrap(async (req, res) => { // move a campaign's leads to another tenant after verifying that tenant's admin
  const { campaign, email, password } = req.body; if (!campaign || !email || !password) throw bad("campaign, email and password required");
  const a = await one("SELECT * FROM users WHERE lower(email)=lower($1) AND role='admin' AND is_active", [email]); if (!a || !(await bcrypt.compare(password, a.password_hash))) throw bad("Target tenant admin credentials are invalid", 401);
  if (a.tenant_id === req.user.tid) throw bad("Target must be a different tenant");
  const mv = await q("UPDATE leads SET tenant_id=$1, routed_from=$2, assigned_to=NULL, updated_at=now() WHERE tenant_id=$3 AND campaign=$4 AND deleted_at IS NULL", [a.tenant_id, req.user.tid, req.user.tid, campaign]);
  await q("INSERT INTO campaign_routing_rules(tenant_id,campaign,target_tenant_id) VALUES($1,$2,$3)", [req.user.tid, campaign, a.tenant_id]); await invalidateTenantCache(req.user.tid); await invalidateTenantCache(a.tenant_id); await audit(req, "campaign.route", "campaign", campaign, { target: a.tenant_id, moved: mv.rowCount }); res.json({ moved: mv.rowCount });
}));
r.get("/:id", wrap(async (req, res) => {
  const l = await one(`SELECT l.*, u.full_name assignee_name FROM leads l LEFT JOIN users u ON u.id=l.assigned_to WHERE l.id=$1 AND l.tenant_id=$2`, [req.params.id, req.user.tid]); if (!l) throw bad("Not found", 404);
  const [activities, notes, calls, tasks, repeat] = await Promise.all([
    rows("SELECT a.*, u.full_name user_name FROM activities a LEFT JOIN users u ON u.id=a.user_id WHERE a.lead_id=$1 ORDER BY a.created_at DESC LIMIT 200", [l.id]),
    rows("SELECT n.*, u.full_name user_name FROM notes n LEFT JOIN users u ON u.id=n.user_id WHERE n.lead_id=$1 ORDER BY n.created_at DESC", [l.id]),
    rows(`SELECT c.id,c.direction,COALESCE(c.call_method,'exotel') call_method,c.outcome,c.duration_sec,c.started_at,
      (c.recording_url IS NOT NULL OR c.recording_key IS NOT NULL) has_recording,c.transcript,c.translated_text,c.transcript_language,c.translated_language,c.transcript_turns,c.analysis_status,c.analysis,
      c.pipeline_stage,c.last_stage,c.pipeline_error,c.summary_json,c.insights_json,c.performance_json,c.token_usage,
      c.call_command_id, req_u.full_name AS dial_requested_by
      FROM exotel_call_logs c
      LEFT JOIN call_commands cc ON cc.id=c.call_command_id
      LEFT JOIN users req_u ON req_u.id=cc.requested_by
      WHERE c.lead_id=$1 ORDER BY c.started_at DESC`, [l.id]),
    rows("SELECT r.*, u.full_name assignee_name FROM reminders r LEFT JOIN users u ON u.id=r.assigned_to WHERE r.lead_id=$1 AND r.tenant_id=$2 ORDER BY r.due_at ASC", [l.id, req.user.tid]),
    l.phone ? one("SELECT count(*)::int count, max(created_at) last_at FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL AND phone=$2 AND id<>$3", [req.user.tid, l.phone, l.id]) : Promise.resolve({ count: 0, last_at: null }),
  ]);
  res.json({ ...l, activities, notes, calls, tasks, repeat: repeat || { count: 0, last_at: null } });
}));
r.patch("/:id", wrap(async (req, res) => {
  const cur = await one("SELECT * FROM leads WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL", [req.params.id, req.user.tid]); if (!cur) throw bad("Not found", 404);
  const allowed = ["name", "phone", "email", "company", "stage", "assigned_to", "priority", "campaign", "ad_set", "region", "state", "city", "board", "class_grade", "qualification", "parent_name", "tags", "custom_fields"];
  const sets = [], p = [], changed = {}; for (const k of allowed) if (k in req.body && JSON.stringify(req.body[k]) !== JSON.stringify(cur[k])) { p.push(req.body[k]); sets.push(`${k}=$${p.length}`); changed[k] = { from: cur[k], to: req.body[k] }; }
  if (!sets.length) return res.json(cur);
  p.push(req.params.id); const l = await one(`UPDATE leads SET ${sets.join(",")}, updated_at=now(), last_activity_at=now() WHERE id=$${p.length} RETURNING *`, p);
  if (changed.stage) { const st = await one("SELECT * FROM pipeline_stages WHERE tenant_id=$1 AND slug=$2", [req.user.tid, l.stage]);
    await logActivity(req.user.tid, l.id, req.user.uid, "stage_change", `Stage: ${cur.stage} → ${l.stage}`, null, { from: cur.stage, to: l.stage });
    if (st?.is_won) await q("UPDATE leads SET converted_at=now() WHERE id=$1 AND tenant_id=$2", [l.id, req.user.tid]);
    if (["followup", "connected"].includes(l.stage)) await q("INSERT INTO reminders(tenant_id,title,description,type,due_at,lead_id,assigned_to,created_by) VALUES($1,$2,$3,'follow_up',now()+interval '1 day',$4,$5,$6)",
      [req.user.tid, `${l.stage === "followup" ? "Follow up with" : "Connected:"} ${l.name || l.phone}`, `Stage changed to ${st?.label || l.stage}`, l.id, l.assigned_to || req.user.uid, req.user.uid]);
    import("../integrations/meta.js").then((m) => m.sendCapiEvent?.(req.user.tid, l).catch(() => {})); }
  if (changed.assigned_to) await logActivity(req.user.tid, l.id, req.user.uid, "assigned", "Lead reassigned", null, {});
  await recomputeLeadScore(req.user.tid, l.id);
  const fresh = await one("SELECT * FROM leads WHERE id=$1 AND tenant_id=$2", [l.id, req.user.tid]);
  await audit(req, "lead.update", "lead", l.id, Object.keys(changed)); res.json(fresh || l);
}));
r.delete("/:id", wrap(async (req, res) => { await q("UPDATE leads SET deleted_at=now(), deleted_by=$3 WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid, req.user.uid]); await invalidateTenantCache(req.user.tid); await audit(req, "lead.delete", "lead", req.params.id); res.json({ ok: true }); }));
r.post("/:id/notes", wrap(async (req, res) => {
  if (!req.body.body) throw bad("Note is empty");
  const lead = await one("SELECT id FROM leads WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL", [req.params.id, req.user.tid]);
  if (!lead) throw bad("Lead not found", 404);
  const n = await one("INSERT INTO notes(tenant_id,lead_id,user_id,body) VALUES($1,$2,$3,$4) RETURNING *", [req.user.tid, lead.id, req.user.uid, req.body.body]);
  await logActivity(req.user.tid, lead.id, req.user.uid, "note", "Note added", req.body.body);
  await recomputeLeadScore(req.user.tid, lead.id);
  res.status(201).json(n);
}));
r.get("/:id/journey", wrap(async (req, res) => { // Lead Journey report (stage durations + feed)
  const l = await one("SELECT l.*, u.full_name assignee_name FROM leads l LEFT JOIN users u ON u.id=l.assigned_to WHERE l.id=$1 AND l.tenant_id=$2", [req.params.id, req.user.tid]); if (!l) throw bad("Not found", 404);
  const feed = await rows("SELECT a.*, u.full_name user_name FROM activities a LEFT JOIN users u ON u.id=a.user_id WHERE a.lead_id=$1 ORDER BY a.created_at", [l.id]);
  const stages = []; let prev = { stage: null, at: l.created_at }; for (const a of feed.filter((x) => x.type === "stage_change")) { stages.push({ stage: a.meta.from, from: prev.at, to: a.created_at, ms: new Date(a.created_at) - new Date(prev.at) }); prev = { stage: a.meta.to, at: a.created_at }; }
  stages.push({ stage: l.stage, from: prev.at, to: null, ms: Date.now() - new Date(prev.at) });
  const calls = await one("SELECT count(*)::int total, count(*) FILTER (WHERE outcome='connected')::int connected, COALESCE(sum(duration_sec),0)::int talk FROM exotel_call_logs WHERE lead_id=$1", [l.id]);
  res.json({ lead: l, stages, feed, calls, ageDays: Math.floor((Date.now() - new Date(l.created_at)) / 864e5) }); }));
export default r;
