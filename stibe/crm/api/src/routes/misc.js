import { Router } from "express"; import { q, one, rows, wrap, bad, getSetting } from "../util.js"; import { ai } from "../integrations/ai.js"; import { isManager } from "../auth.js"; import { retrieveKnowledgeBase, retrieveLiveCrmContext } from "../rag.js";
export const search = Router(); export const notif = Router(); export const work = Router(); export const enc = Router(); export const profile = Router();
search.get("/", wrap(async (req, res) => {
  const s = (req.query.q || "").trim();
  if (!s) return res.json([]);
  const digits = s.replace(/\D/g, "");
  const params = [req.user.tid, `%${s}%`, digits.length >= 2 ? `%${digits}%` : ""];
  let own = "";
  if (!isManager(req.user)) {
    params.push(req.user.uid);
    own = ` AND assigned_to=$${params.length}`;
  }
  res.json(
    await rows(
      `SELECT id,name,phone,email,stage FROM leads
       WHERE tenant_id=$1 AND deleted_at IS NULL${own}
         AND (name ILIKE $2 OR phone ILIKE $2 OR email ILIKE $2 OR company ILIKE $2 OR ($3<>'' AND regexp_replace(COALESCE(phone,''),'\\D','','g') LIKE $3))
       ORDER BY created_at DESC LIMIT 8`,
      params
    )
  );
}));
notif.get("/", wrap(async (req, res) => res.json(await rows("SELECT * FROM notifications WHERE tenant_id=$1 AND (user_id IS NULL OR user_id=$2) ORDER BY created_at DESC LIMIT 30", [req.user.tid, req.user.uid]))));
notif.post("/read", wrap(async (req, res) => { await q("UPDATE notifications SET read_at=now() WHERE tenant_id=$1 AND (user_id IS NULL OR user_id=$2) AND read_at IS NULL", [req.user.tid, req.user.uid]); res.json({ ok: true }); }));
profile.get("/", wrap(async (req, res) => { const u = await one("SELECT u.id,u.full_name name,u.email,u.role,u.phone, t.company_name, t.plan, t.status, t.created_at tenant_created, (SELECT count(*)::int FROM users WHERE tenant_id=t.id AND is_active) seats_used, t.max_users, t.trial_ends_at, (SELECT array_agg(feature_key) FROM tenant_features WHERE tenant_id=t.id AND enabled) features FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.id=$1", [req.user.uid]); res.json(u); }));
profile.patch("/", wrap(async (req, res) => { await q("UPDATE users SET phone=COALESCE($1,phone), full_name=COALESCE($2,full_name) WHERE id=$3", [req.body.phone, req.body.name, req.user.uid]); res.json({ ok: true }); }));
profile.post("/password", wrap(async (req, res) => {
  const bcrypt = (await import("bcryptjs")).default;
  const u = await one("SELECT password_hash FROM users WHERE id=$1", [req.user.uid]);
  if (!(await bcrypt.compare(req.body.current || "", u.password_hash))) throw bad("Current password is wrong", 401);
  if ((req.body.next || "").length < 10) throw bad("New password must be 10+ characters");
  await q("UPDATE users SET password_hash=$1 WHERE id=$2", [await bcrypt.hash(req.body.next, 12), req.user.uid]);
  res.json({ ok: true });
}));
// Work activity: client sends a heartbeat every ~90s with its visible state; breaks via /break
work.post("/heartbeat", wrap(async (req, res) => { const st = ["active", "idle", "away", "on_break", "on_call"].includes(req.body.state) ? req.body.state : "active"; const { uid, tid } = req.user;
  let s = await one("SELECT * FROM work_activity_sessions WHERE user_id=$1 AND ended_at IS NULL AND last_heartbeat_at>now()-interval '5 minutes' ORDER BY started_at DESC LIMIT 1", [uid]);
  if (!s) s = await one("INSERT INTO work_activity_sessions(tenant_id,user_id,state) VALUES($1,$2,$3) RETURNING *", [tid, uid, st]); const gap = Math.min(300, Math.round((Date.now() - new Date(s.last_heartbeat_at)) / 1000));
  await q("UPDATE work_activity_sessions SET last_heartbeat_at=now(), state=$1 WHERE id=$2", [st, s.id]); const col = { active: "active_sec", on_call: "active_sec", idle: "idle_sec", away: "away_sec", on_break: "away_sec" }[st];
  await q(`INSERT INTO work_activity_daily(tenant_id,user_id,day,${col},tab_switches) VALUES($1,$2,(now() AT TIME ZONE 'Asia/Kolkata')::date,$3,$4) ON CONFLICT (tenant_id,user_id,day) DO UPDATE SET ${col}=work_activity_daily.${col}+$3, tab_switches=work_activity_daily.tab_switches+$4`, [tid, uid, s.id === undefined ? 0 : gap, req.body.tab_switches || 0]); res.json({ ok: true }); }));
work.post("/break", wrap(async (req, res) => { const kind = req.body.kind; if (!kind) { await q("UPDATE work_activity_segments SET ended_at=now() WHERE user_id=$1 AND ended_at IS NULL", [req.user.uid]); return res.json({ ok: true, onBreak: false }); }
  if (!["food", "break", "other"].includes(kind)) throw bad("Invalid break kind"); await q("INSERT INTO work_activity_segments(tenant_id,user_id,state,started_at,break_kind) VALUES($1,$2,'on_break',now(),$3)", [req.user.tid, req.user.uid, kind]); res.json({ ok: true, onBreak: true, kind }); }));
work.get("/break", wrap(async (req, res) => res.json(await one("SELECT break_kind kind, started_at FROM work_activity_segments WHERE user_id=$1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1", [req.user.uid]) || { kind: null })));
// Naume Bot AI: answers questions using Hybrid RAG (live CRM SQL retrieval + tenant Knowledge Base chunks)
enc.post("/chat", wrap(async (req, res) => {
  const t = req.user.tid;
  if (!isManager(req.user)) throw bad("Naume Bot is available to managers and admins", 403);
  const message = String(req.body?.message || "").trim();
  if (!message) throw bad("Message is required");

  const [ctx, kbHits] = await Promise.all([
    retrieveLiveCrmContext(t, req.user, message),
    retrieveKnowledgeBase(t, message, 5),
  ]);

  const kbBlock = kbHits.length
    ? "\nKNOWLEDGE BASE DOCS:\n" + kbHits.map((k, idx) => `[KB-${idx + 1}: ${k.title} (${k.category})] ${k.snippet}`).join("\n")
    : "";

  const history = (req.body.history || []).slice(-8);
  const text = await ai(
    t,
    [
      {
        role: "system",
        content:
          "You are Naume Bot, the AI assistant inside Naume CRM. Answer using ONLY the LIVE CRM DATA and KNOWLEDGE BASE DOCS below. If the data does not contain the answer, say so plainly and mention which document or integration is missing. Be concise; use ₹ for money.\nLIVE CRM DATA: " +
          JSON.stringify(ctx) +
          kbBlock,
      },
      ...history,
      { role: "user", content: message },
    ],
    { max: 800 }
  );

  res.json({
    reply: text,
    sources: kbHits.map((k) => ({ id: k.documentId, title: k.title, category: k.category, score: k.score })),
  });
}));
