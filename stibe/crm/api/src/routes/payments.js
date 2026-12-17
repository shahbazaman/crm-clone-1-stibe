import { Router } from "express"; import { q, one, rows, wrap, bad, audit, toCsv, getSetting, setSetting } from "../util.js"; import { invalidateTenantCache } from "../redis.js";
const r = Router();
const COLS = ["student", "lead_parent", "mobile", "email", "total", "paid", "state", "board", "class_grade", "mode", "plan", "fee_structure", "subject", "pay_mode", "schedule", "notes", "admission_date", "associate_id", "lead_id"];
r.get("/", wrap(async (req, res) => { const p = [req.user.tid]; let w = "f.tenant_id=$1"; if (req.query.q) { p.push(`%${req.query.q}%`); w += ` AND (f.student ILIKE $2 OR f.lead_parent ILIKE $2 OR f.mobile ILIKE $2 OR f.email ILIKE $2)`; }
  const [data, all, columns] = await Promise.all([
    rows(`SELECT f.*, u.full_name associate FROM fee_admission_records f LEFT JOIN users u ON u.id=f.associate_id WHERE ${w} ORDER BY f.sl_no DESC`, p),
    one(`SELECT count(*)::int total, COALESCE(sum(paid),0) collected, COALESCE(sum(total-paid),0) pending, count(*) FILTER (WHERE paid>=total AND total>0)::int paid_n, count(*) FILTER (WHERE paid<total OR total=0)::int unpaid_n FROM fee_admission_records WHERE tenant_id=$1`, [req.user.tid]),
    getSetting(req.user.tid, "payment_columns", { hidden: [], labels: {} }),
  ]);
  res.json({ data, summary: all, columns }); }));
r.post("/", wrap(async (req, res) => { const b = req.body; if (!b.lead_parent && !b.student) throw bad("Lead / Parent required");
  const x = await one(`INSERT INTO fee_admission_records(tenant_id,associate_id,student,lead_parent,mobile,email,total,paid,state,board,class_grade,mode,plan,fee_structure,subject,pay_mode,schedule,notes,lead_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
    [req.user.tid, b.associate_id || req.user.uid, b.student, b.lead_parent, b.mobile, b.email, b.total || 0, b.paid || 0, b.state, b.board, b.class_grade, b.mode, b.plan, b.fee_structure, b.subject, b.pay_mode, JSON.stringify(b.schedule || [null, null, null, null, null]), b.notes, b.lead_id || null]);
  await invalidateTenantCache(req.user.tid); await audit(req, "fee.admission.create", "admission", x.id); res.status(201).json(x); }));
r.patch("/:id", wrap(async (req, res) => { const sets = [], p = []; for (const k of COLS) if (k in req.body) { p.push(k === "schedule" ? JSON.stringify(req.body[k]) : req.body[k]); sets.push(`${k}=$${p.length}`); } if (!sets.length) throw bad("Nothing to update");
  p.push(req.params.id, req.user.tid); const x = await one(`UPDATE fee_admission_records SET ${sets.join(",")} WHERE id=$${p.length - 1} AND tenant_id=$${p.length} RETURNING *`, p); if (!x) throw bad("Not found", 404);
  if (req.body.paid !== undefined && Number(req.body.paid) >= Number(x.total) && x.lead_id) { const won = await one("SELECT slug FROM pipeline_stages WHERE tenant_id=$1 AND is_won LIMIT 1", [req.user.tid]); if (won) await q("UPDATE leads SET stage=$1, converted_at=now() WHERE id=$2 AND tenant_id=$3", [won.slug, x.lead_id, req.user.tid]); }
  await invalidateTenantCache(req.user.tid); await audit(req, "fee.admission.updated", "admission", x.id, Object.keys(req.body)); res.json(x); }));
r.delete("/:id", wrap(async (req, res) => { await q("DELETE FROM fee_admission_records WHERE id=$1 AND tenant_id=$2", [req.params.id, req.user.tid]); await invalidateTenantCache(req.user.tid); await audit(req, "fee.admission.delete", "admission", req.params.id); res.json({ ok: true }); }));
r.put("/columns", wrap(async (req, res) => { await setSetting(req.user.tid, "payment_columns", req.body); res.json({ ok: true }); }));
r.get("/export", wrap(async (req, res) => res.type("text/csv").send(toCsv(["sl_no", "admission_date", "student", "lead_parent", "mobile", "email", "total", "paid", "state", "board", "class_grade", "mode", "plan", "pay_mode", "notes"], await rows("SELECT * FROM fee_admission_records WHERE tenant_id=$1 ORDER BY sl_no", [req.user.tid])))));
export default r;
