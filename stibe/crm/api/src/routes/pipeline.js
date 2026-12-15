import { Router } from "express";
import { rows, one, wrap } from "../util.js";
import { isManager } from "../auth.js";

const r = Router();

r.get(
  "/",
  wrap(async (req, res) => {
    const own = isManager(req.user) ? "" : " AND l.assigned_to=$2";
    const p = isManager(req.user) ? [req.user.tid] : [req.user.tid, req.user.uid];
    const stages = await rows("SELECT * FROM pipeline_stages WHERE tenant_id=$1 ORDER BY position", [req.user.tid]);
    const s = req.query.q ? ` AND (l.name ILIKE $${p.length + 1} OR l.phone ILIKE $${p.length + 1})` : "";
    if (s) p.push(`%${req.query.q}%`);

    const cnt = await rows(`SELECT stage, count(*)::int n FROM leads l WHERE l.tenant_id=$1 AND l.deleted_at IS NULL${own}${s} GROUP BY stage`, p);
    const rawPer = Number(req.query.per);
    const per = Number.isFinite(rawPer) && rawPer > 0 ? Math.min(Math.floor(rawPer), 100) : 15;
    const perIdx = p.length + 1;
    const cards = await rows(
      `SELECT id,name,phone,stage,priority,assigned_to
       FROM (
         SELECT l.id,l.name,l.phone,l.stage,l.priority,l.assigned_to,
                row_number() OVER (PARTITION BY l.stage ORDER BY l.created_at DESC) rn
         FROM leads l
         WHERE l.tenant_id=$1 AND l.deleted_at IS NULL${own}${s}
       ) x
       WHERE rn <= $${perIdx}`,
      [...p, per]
    );
    res.json({
      total: cnt.reduce((a, b) => a + b.n, 0),
      stages: stages.map((st) => ({
        ...st,
        count: cnt.find((c) => c.stage === st.slug)?.n || 0,
        cards: cards.filter((c) => c.stage === st.slug),
      })),
    });
  })
);

r.get(
  "/stage/:slug",
  wrap(async (req, res) => {
    const rawOff = Number(req.query.offset);
    const offset = Number.isFinite(rawOff) && rawOff > 0 ? Math.floor(rawOff) : 0;
    res.json(
      await rows(
        "SELECT id,name,phone,priority FROM leads WHERE tenant_id=$1 AND stage=$2 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100 OFFSET $3",
        [req.user.tid, req.params.slug, offset]
      )
    );
  })
);

export default r;
