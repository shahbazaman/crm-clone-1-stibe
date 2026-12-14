import { Router } from "express";
import { q, one, rows, wrap, bad, audit } from "../util.js";
import { need } from "../auth.js";
import { ingestDocument, retrieveKnowledgeBase } from "../rag.js";

const r = Router();

r.get(
  "/",
  wrap(async (req, res) => {
    const docs = await rows(
      `SELECT d.id, d.title, d.category, d.source_type, LEFT(d.content, 240) AS preview, d.chunk_count, d.embedded_chunks,
              u.full_name AS created_by_name, d.created_at, d.updated_at
       FROM kb_documents d
       LEFT JOIN users u ON u.id = d.created_by
       WHERE d.tenant_id = $1
       ORDER BY d.updated_at DESC
       LIMIT 200`,
      [req.user.tid]
    );
    res.json(docs);
  })
);

r.post(
  "/",
  need("admin", "sub_admin", "manager"),
  wrap(async (req, res) => {
    const { title, category = "general", source_type = "text", content } = req.body || {};
    if (!title?.trim() || !content?.trim()) throw bad("Title and content are required");
    if (String(content).length > 250_000) throw bad("Document exceeds 250,000 character limit");
    const doc = await ingestDocument(req.user.tid, req.user.uid, {
      title: String(title).trim(),
      category: String(category || "general").trim(),
      source_type: String(source_type || "text").trim(),
      content: String(content),
    });
    await audit(req, "kb.create", "kb_document", doc.id, { title: doc.title, chunks: doc.chunk_count });
    res.status(201).json(doc);
  })
);

r.post(
  "/search",
  wrap(async (req, res) => {
    const { query, limit = 5 } = req.body || {};
    if (!query?.trim()) throw bad("query required");
    const hits = await retrieveKnowledgeBase(req.user.tid, String(query), Math.min(10, Math.max(1, Number(limit) || 5)));
    res.json({ query, results: hits });
  })
);

r.delete(
  "/:id",
  need("admin", "sub_admin", "manager"),
  wrap(async (req, res) => {
    const del = await one("DELETE FROM kb_documents WHERE id=$1 AND tenant_id=$2 RETURNING id, title", [
      req.params.id,
      req.user.tid,
    ]);
    if (!del) throw bad("Document not found", 404);
    await audit(req, "kb.delete", "kb_document", del.id, { title: del.title });
    res.json({ ok: true });
  })
);

export default r;
