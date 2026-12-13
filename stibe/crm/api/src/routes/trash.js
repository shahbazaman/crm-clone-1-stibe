import { Router } from "express"; import { q, rows, wrap, audit } from "../util.js"; import { need } from "../auth.js";
const r = Router();
r.get("/", wrap(async (req, res) => res.json(await rows("SELECT l.id,l.name,l.phone,'lead' type,l.deleted_at,u.full_name deleted_by_name FROM leads l LEFT JOIN users u ON u.id=l.deleted_by WHERE l.tenant_id=$1 AND l.deleted_at IS NOT NULL ORDER BY l.deleted_at DESC", [req.user.tid]))));
r.post("/restore", need("admin", "sub_admin", "manager"), wrap(async (req, res) => { const n = (await q("UPDATE leads SET deleted_at=NULL, deleted_by=NULL WHERE tenant_id=$1 AND id=ANY($2::uuid[])", [req.user.tid, req.body.ids || []])).rowCount; await audit(req, "lead.restore", "lead", null, { count: n }); res.json({ restored: n }); }));
r.post("/purge", need("admin", "sub_admin"), wrap(async (req, res) => { const n = (await q("DELETE FROM leads WHERE tenant_id=$1 AND deleted_at IS NOT NULL AND id=ANY($2::uuid[])", [req.user.tid, req.body.ids || []])).rowCount; await audit(req, "lead.purge", "lead", null, { count: n }); res.json({ deleted: n }); }));
export default r;
