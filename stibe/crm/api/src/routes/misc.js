import { Router } from "express"; import { z } from "zod"; import { q, one, rows, wrap, bad, getSetting } from "../util.js"; import { ai } from "../integrations/ai.js"; import { isManager } from "../auth.js"; import { retrieveKnowledgeBase, retrieveLiveCrmContext } from "../rag.js"; import { checkOverlongBreaks } from "../scheduler.js";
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
async function syncUserNearDueTaskNotifications(tid, uid) {
  const soon = await rows(
    `SELECT r.id, r.title, r.due_at,
            CASE
              WHEN r.due_at > now() THEN 'Task due soon: ' || r.title
              ELSE 'Reminder due: ' || r.title
            END AS notif_title,
            CASE
              WHEN r.due_at > now() THEN 'Due at ' || to_char(r.due_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon, HH12:MI AM') || ' IST'
              ELSE 'Follow-up task requires attention'
            END AS notif_body
     FROM reminders r
     WHERE r.tenant_id=$1
       AND COALESCE(r.assigned_to, r.created_by)=$2
       AND r.status='pending'
       AND r.due_at <= now() + interval '120 minutes'
       AND r.due_at >= now() - interval '24 hours'
       AND NOT EXISTS (
         SELECT 1 FROM notifications n
         WHERE n.tenant_id=r.tenant_id
           AND n.user_id=$2
           AND n.link='/reminders'
           AND n.title IN ('Task due soon: ' || r.title, 'Reminder due: ' || r.title)
           AND n.created_at > now() - interval '6 hours'
       )
     LIMIT 25`,
    [tid, uid]
  );
  if (soon.length) {
    await q(
      `INSERT INTO notifications(tenant_id,user_id,title,body,link)
       SELECT $1, $2, title, body, '/reminders'
       FROM unnest($3::text[], $4::text[]) AS t(title, body)`,
      [tid, uid, soon.map((s) => s.notif_title), soon.map((s) => s.notif_body)]
    ).catch(() => {});
  }
}

notif.get("/", wrap(async (req, res) => {
  await syncUserNearDueTaskNotifications(req.user.tid, req.user.uid).catch(() => {});
  const onlyUnread = req.query.unread === "1" || req.query.filter === "unread";
  const w = onlyUnread ? " AND read_at IS NULL" : "";
  res.json(await rows(`SELECT * FROM notifications WHERE tenant_id=$1 AND (user_id IS NULL OR user_id=$2)${w} ORDER BY read_at IS NOT NULL ASC, created_at DESC LIMIT 40`, [req.user.tid, req.user.uid]));
}));
notif.get("/summary", wrap(async (req, res) => {
  await syncUserNearDueTaskNotifications(req.user.tid, req.user.uid).catch(() => {});
  const [nRow, waRow, igRow, soonRow] = await Promise.all([
    one("SELECT count(*) FILTER (WHERE read_at IS NULL)::int unread_notifications FROM notifications WHERE tenant_id=$1 AND (user_id IS NULL OR user_id=$2)", [req.user.tid, req.user.uid]),
    one("SELECT count(*)::int messages, count(DISTINCT wa_number)::int chats FROM whatsapp_messages WHERE tenant_id=$1 AND direction='in' AND NOT is_read", [req.user.tid]),
    one("SELECT count(*)::int messages, count(DISTINCT ig_user_id)::int chats FROM instagram_messages WHERE tenant_id=$1 AND direction='inbound' AND NOT is_read", [req.user.tid]).catch(() => ({ messages: 0, chats: 0 })),
    one("SELECT count(*)::int due_soon FROM reminders WHERE tenant_id=$1 AND COALESCE(assigned_to, created_by)=$2 AND status='pending' AND due_at <= now() + interval '120 minutes' AND due_at >= now() - interval '24 hours'", [req.user.tid, req.user.uid]),
  ]);
  const unreadWa = waRow?.messages || 0;
  const unreadIg = igRow?.messages || 0;
  res.json({
    unread_notifications: nRow?.unread_notifications || 0,
    unread_whatsapp: unreadWa,
    unread_whatsapp_chats: waRow?.chats || 0,
    unread_instagram: unreadIg,
    unread_instagram_chats: igRow?.chats || 0,
    total_unread_messages: unreadWa + unreadIg,
    due_soon_tasks: soonRow?.due_soon || 0,
  });
}));
notif.patch("/:id/read", wrap(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id || ""))) throw bad("Invalid notification ID");
  await q("UPDATE notifications SET read_at=COALESCE(read_at, now()) WHERE id=$1 AND tenant_id=$2 AND (user_id IS NULL OR user_id=$3)", [req.params.id, req.user.tid, req.user.uid]);
  res.json({ ok: true });
}));
notif.post("/read", wrap(async (req, res) => { await q("UPDATE notifications SET read_at=now() WHERE tenant_id=$1 AND (user_id IS NULL OR user_id=$2) AND read_at IS NULL", [req.user.tid, req.user.uid]); res.json({ ok: true }); }));
const UI_PREFS_SCHEMA = z.object({
  theme: z.enum(["naume", "sapphire", "emerald", "rubellite", "topaz", "amethyst", "aquamarine", "peridot", "tourmaline", "onyx", "diamond"]).optional(),
  mode: z.enum(["light", "dark"]).optional(),
  navLayout: z.enum(["sidebar", "dock"]).optional(),
  chartModes: z.record(z.string().max(64), z.enum(["standard", "dot", "bar3d"])).optional(),
}).strict();

profile.get("/", wrap(async (req, res) => {
  const u = await one("SELECT u.id,u.full_name name,u.email,u.role,u.phone, COALESCE(u.ui_prefs,'{}'::jsonb) ui_prefs, t.company_name, t.plan, t.status, t.created_at tenant_created, (SELECT count(*)::int FROM users WHERE tenant_id=t.id AND is_active) seats_used, t.max_users, t.trial_ends_at, (SELECT array_agg(feature_key) FROM tenant_features WHERE tenant_id=t.id AND enabled) features FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE u.id=$1", [req.user.uid]);
  const rawCh = await getSetting(req.user.tid, "channels", {});
  const channels = {
    show_instagram: rawCh?.show_instagram !== false,
    show_email: rawCh?.show_email !== false,
    show_sheets: rawCh?.show_sheets !== false,
    show_other: rawCh?.show_other !== false,
  };
  res.json({ ...u, show_instagram: channels.show_instagram, channels });
}));
profile.patch("/preferences", wrap(async (req, res) => {
  const parsed = UI_PREFS_SCHEMA.safeParse(req.body || {});
  if (!parsed.success) throw bad(parsed.error.issues[0]?.message || "Invalid preferences payload");
  const cur = (await one("SELECT COALESCE(ui_prefs,'{}'::jsonb) ui_prefs FROM users WHERE id=$1", [req.user.uid]))?.ui_prefs || {};
  const next = {
    ...cur,
    ...parsed.data,
    chartModes: { ...(cur.chartModes || {}), ...(parsed.data.chartModes || {}) },
  };
  const upd = await one("UPDATE users SET ui_prefs=$1::jsonb WHERE id=$2 RETURNING ui_prefs", [JSON.stringify(next), req.user.uid]);
  res.json({ ok: true, ui_prefs: upd?.ui_prefs || next });
}));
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
work.post("/heartbeat", wrap(async (req, res) => {
  const st = ["active", "idle", "away", "on_break", "on_call"].includes(req.body.state) ? req.body.state : "active";
  const { uid, tid } = req.user;
  let s = await one("SELECT * FROM work_activity_sessions WHERE user_id=$1 AND ended_at IS NULL AND last_heartbeat_at>now()-interval '5 minutes' ORDER BY started_at DESC LIMIT 1", [uid]);
  const isNewSession = !s;
  if (!s) s = await one("INSERT INTO work_activity_sessions(tenant_id,user_id,state) VALUES($1,$2,$3) RETURNING *", [tid, uid, st]);
  const gap = isNewSession ? 0 : Math.min(300, Math.max(0, Math.round((Date.now() - new Date(s.last_heartbeat_at)) / 1000)));
  await q("UPDATE work_activity_sessions SET last_heartbeat_at=now(), state=$1 WHERE id=$2", [st, s.id]);
  const col = { active: "active_sec", on_call: "active_sec", idle: "idle_sec", away: "away_sec", on_break: "break_sec" }[st];
  await q(
    `INSERT INTO work_activity_daily(tenant_id,user_id,day,${col},tab_switches) VALUES($1,$2,(now() AT TIME ZONE 'Asia/Kolkata')::date,$3,$4)
     ON CONFLICT (tenant_id,user_id,day) DO UPDATE SET ${col}=work_activity_daily.${col}+$3, tab_switches=work_activity_daily.tab_switches+$4`,
    [tid, uid, gap, Number(req.body.tab_switches || 0)]
  );
  if (st === "on_break") await checkOverlongBreaks(uid).catch(() => {});
  const curBrk = await one("SELECT break_kind kind, started_at FROM work_activity_segments WHERE user_id=$1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1", [uid]);
  const elapsedSec = curBrk?.started_at ? Math.max(0, Math.floor((Date.now() - new Date(curBrk.started_at)) / 1000)) : 0;
  res.json({ ok: true, onBreak: Boolean(curBrk?.kind), breakKind: curBrk?.kind || null, breakStartedAt: curBrk?.started_at || null, breakElapsedSec: elapsedSec, breakOverLimit: elapsedSec >= 3600 });
}));

work.post("/break", wrap(async (req, res) => {
  const kind = req.body.kind;
  await q("UPDATE work_activity_segments SET ended_at=now() WHERE user_id=$1 AND ended_at IS NULL", [req.user.uid]);
  if (!kind) {
    await q("UPDATE work_activity_sessions SET state='active', last_heartbeat_at=now() WHERE user_id=$1 AND ended_at IS NULL", [req.user.uid]);
    return res.json({ ok: true, onBreak: false, kind: null, started_at: null });
  }
  if (!["food", "break", "other"].includes(kind)) throw bad("Invalid break kind");
  const seg = await one(
    "INSERT INTO work_activity_segments(tenant_id,user_id,state,started_at,break_kind) VALUES($1,$2,'on_break',now(),$3) RETURNING break_kind kind, started_at",
    [req.user.tid, req.user.uid, kind]
  );
  await q("UPDATE work_activity_sessions SET state='on_break', last_heartbeat_at=now() WHERE user_id=$1 AND ended_at IS NULL", [req.user.uid]);
  res.json({ ok: true, onBreak: true, kind: seg.kind, started_at: seg.started_at });
}));

work.get("/break", wrap(async (req, res) => {
  const b = await one("SELECT break_kind kind, started_at FROM work_activity_segments WHERE user_id=$1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1", [req.user.uid]);
  if (!b) return res.json({ kind: null, started_at: null, elapsed_sec: 0, over_limit: false });
  const elapsedSec = b.started_at ? Math.max(0, Math.floor((Date.now() - new Date(b.started_at)) / 1000)) : 0;
  res.json({ kind: b.kind, started_at: b.started_at, elapsed_sec: elapsedSec, over_limit: elapsedSec >= 3600 });
}));
// Naume Bot AI: answers questions using Hybrid RAG (live CRM SQL retrieval + tenant Knowledge Base chunks)
async function buildNaumeBotMessages(t, user, message, history = []) {
  const [ctx, kbHits] = await Promise.all([
    retrieveLiveCrmContext(t, user, message),
    retrieveKnowledgeBase(t, message, 5),
  ]);
  const kbBlock = kbHits.length
    ? "\nKNOWLEDGE BASE DOCS:\n" + kbHits.map((k, idx) => `[KB-${idx + 1}: ${k.title} (${k.category})] ${k.snippet}`).join("\n")
    : "";
  const msgs = [
    {
      role: "system",
      content:
        "You are Naume Bot, the AI assistant inside Naume CRM. Answer using ONLY the LIVE CRM DATA and KNOWLEDGE BASE DOCS below. If the data does not contain the answer, say so plainly and mention which document or integration is missing. Be concise; use ₹ for money.\nLIVE CRM DATA: " +
        JSON.stringify(ctx) +
        kbBlock,
    },
    ...(Array.isArray(history) ? history.slice(-8) : []),
    { role: "user", content: message },
  ];
  const sources = kbHits.map((k) => ({ id: k.documentId, title: k.title, category: k.category, score: k.score }));
  return { msgs, sources };
}

enc.post("/chat", wrap(async (req, res) => {
  const t = req.user.tid;
  if (!isManager(req.user)) throw bad("Naume Bot is available to managers and admins", 403);
  const message = String(req.body?.message || "").trim();
  if (!message) throw bad("Message is required");

  const { msgs, sources } = await buildNaumeBotMessages(t, req.user, message, req.body.history);
  const text = await ai(t, msgs, { max: 500, tier: "fast" });
  res.json({ reply: text, sources });
}));

enc.post("/chat/stream", wrap(async (req, res) => {
  const t = req.user.tid;
  if (!isManager(req.user)) throw bad("Naume Bot is available to managers and admins", 403);
  const message = String(req.body?.message || "").trim();
  if (!message) throw bad("Message is required");

  const { msgs, sources } = await buildNaumeBotMessages(t, req.user, message, req.body.history);
  const { aiStream } = await import("../integrations/ai.js");

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const sendEvent = (event, data) => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const ac = new AbortController();
  req.on("close", () => ac.abort());
  sendEvent("sources", sources);

  try {
    const reply = await aiStream(t, msgs, {
      max: 500,
      tier: "fast",
      signal: ac.signal,
      timeoutMs: 20_000,
      onDelta: (delta) => sendEvent("delta", { delta }),
    });
    sendEvent("done", { reply, sources });
  } catch (e) {
    if (!ac.signal.aborted) {
      sendEvent("error", { error: e?.message || "AI request failed", status: e?.status || 502 });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
}));
