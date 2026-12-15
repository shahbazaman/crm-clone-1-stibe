import { q, one, rows } from "./db.js";
import { isManager } from "./auth.js";
import { embedTexts } from "./integrations/ai.js";

/** Split text into overlapping sentence/paragraph-friendly chunks for retrieval. */
export function chunkText(text, maxChars = 850, overlap = 120) {
  const clean = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const chunks = [];
  let i = 0;
  while (i < clean.length) {
    let end = Math.min(i + maxChars, clean.length);
    if (end < clean.length) {
      const nl = clean.lastIndexOf("\n", end);
      const sp = clean.lastIndexOf(" ", end);
      if (nl > i + maxChars * 0.5) end = nl;
      else if (sp > i + maxChars * 0.5) end = sp;
    }
    const piece = clean.slice(i, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    i = Math.max(end - overlap, i + 1);
  }
  return chunks;
}

function cosineSim(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

let vectorColPromise = null;
async function hasVectorColumn() {
  if (!vectorColPromise) {
    vectorColPromise = one(
      "SELECT 1 FROM information_schema.columns WHERE table_name='kb_chunks' AND column_name='embedding_vec'"
    )
      .then((r) => Boolean(r))
      .catch(() => false);
  }
  return vectorColPromise;
}

/** Ingest a Knowledge Base document into tenant-scoped kb_documents + kb_chunks. */
export async function ingestDocument(tid, userId, { title, category = "general", source_type = "text", content }) {
  const chunks = chunkText(content);
  const embeddings = chunks.length <= 40 ? await embedTexts(tid, chunks) : null;
  const embeddedCount = Array.isArray(embeddings) ? embeddings.length : 0;
  const useVec = embeddedCount > 0 && (await hasVectorColumn());

  const doc = await one(
    `INSERT INTO kb_documents (tenant_id, title, category, source_type, content, chunk_count, embedded_chunks, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, title, category, source_type, chunk_count, embedded_chunks, created_at`,
    [tid, title, category, source_type, content, chunks.length, embeddedCount, userId || null]
  );

  for (let idx = 0; idx < chunks.length; idx++) {
    const vecArr = embeddings?.[idx];
    const emb = vecArr ? JSON.stringify(vecArr) : null;
    if (useVec && Array.isArray(vecArr) && vecArr.length === 768) {
      const vecLit = `[${vecArr.join(",")}]`;
      await q(
        "INSERT INTO kb_chunks (tenant_id, document_id, chunk_index, content, embedding, embedding_vec) VALUES ($1, $2, $3, $4, $5::jsonb, $6::vector)",
        [tid, doc.id, idx, chunks[idx], emb, vecLit]
      );
    } else {
      await q(
        "INSERT INTO kb_chunks (tenant_id, document_id, chunk_index, content, embedding) VALUES ($1, $2, $3, $4, $5::jsonb)",
        [tid, doc.id, idx, chunks[idx], emb]
      );
    }
  }
  return doc;
}

/** Hybrid search across kb_chunks (PostgreSQL FTS + keyword hit + optional vector cosine similarity). */
const STOPWORDS = new Set([
  "what", "is", "are", "was", "were", "our", "the", "for", "and", "or",
  "how", "who", "when", "where", "why", "which", "with", "about", "tell",
  "me", "please", "does", "do", "did", "have", "has", "had", "any", "in",
  "of", "to", "a", "an", "on", "at", "by", "from", "can", "you", "your",
]);

export async function retrieveKnowledgeBase(tid, query, limit = 5) {
  const qStr = String(query || "").trim();
  if (!qStr) return [];

  const rawTokens = qStr
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const meaningful = rawTokens.filter((t) => !STOPWORDS.has(t));
  const tokens = (meaningful.length ? meaningful : rawTokens).slice(0, 8);
  const tsOrQuery = tokens
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter(Boolean)
    .join(" | ");
  const patterns = tokens.length ? tokens.map((t) => `%${t}%`) : [`%${qStr.slice(0, 32)}%`];

  const usePgVec = await hasVectorColumn();
  if (usePgVec) {
    const qVec = (await embedTexts(tid, [qStr]).catch(() => null))?.[0];
    if (Array.isArray(qVec) && qVec.length === 768) {
      const vecLit = `[${qVec.join(",")}]`;
      const vecRows = await rows(
        `SELECT c.id, c.document_id, d.title, d.category, c.content,
                COALESCE(1 - (c.embedding_vec <=> $2::vector), 0)::float AS vec_sim,
                ${tsOrQuery ? `COALESCE(ts_rank_cd(c.tsv || to_tsvector('english', d.title), to_tsquery('english', $3)), 0)::float` : "0::float"} AS fts_rank
         FROM kb_chunks c
         JOIN kb_documents d ON d.id = c.document_id
         WHERE c.tenant_id = $1 AND c.embedding_vec IS NOT NULL
         ORDER BY c.embedding_vec <=> $2::vector ASC
         LIMIT $4`,
        [tid, vecLit, tsOrQuery || "a", Math.max(limit * 3, 12)]
      ).catch(() => []);
      if (vecRows.length) {
        return vecRows
          .map((c) => {
            const lower = c.content.toLowerCase();
            const kwBonus = tokens.reduce((s, t) => s + (lower.includes(t) ? 0.15 : 0), 0);
            const score = Number((c.fts_rank * 1.4 + Math.max(0, c.vec_sim) * 2.0 + kwBonus).toFixed(4));
            return { chunkId: c.id, documentId: c.document_id, title: c.title, category: c.category, snippet: c.content.slice(0, 650), score };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, limit);
      }
    }
  }

  const candidates = await rows(
    `SELECT c.id, c.document_id, d.title, d.category, c.chunk_index, c.content, c.embedding,
            ${tsOrQuery ? `COALESCE(ts_rank_cd(c.tsv || to_tsvector('english', d.title), to_tsquery('english', $2)), 0)::float` : "0::float"} AS fts_rank
     FROM kb_chunks c
     JOIN kb_documents d ON d.id = c.document_id
     WHERE c.tenant_id = $1
       AND (${tsOrQuery ? `(c.tsv || to_tsvector('english', d.title)) @@ to_tsquery('english', $2) OR ` : ""}(c.content || ' ' || d.title) ILIKE ANY($${tsOrQuery ? 3 : 2}::text[]) OR c.embedding IS NOT NULL)
     ORDER BY fts_rank DESC, c.created_at DESC
     LIMIT 60`,
    tsOrQuery ? [tid, tsOrQuery, patterns] : [tid, patterns]
  );

  if (!candidates.length) return [];
  const hasEmbeddings = candidates.some((c) => Array.isArray(c.embedding));
  const qVec = hasEmbeddings ? (await embedTexts(tid, [qStr]))?.[0] || null : null;

  return candidates
    .map((c) => {
      const lower = c.content.toLowerCase();
      const kwBonus = tokens.reduce((s, t) => s + (lower.includes(t) ? 0.15 : 0), 0);
      const vecSim = qVec && Array.isArray(c.embedding) ? Math.max(0, cosineSim(qVec, c.embedding)) : 0;
      const score = Number((c.fts_rank * 1.4 + vecSim * 2.0 + kwBonus).toFixed(4));
      return {
        chunkId: c.id,
        documentId: c.document_id,
        title: c.title,
        category: c.category,
        snippet: c.content.slice(0, 650),
        score,
      };
    })
    .filter((x) => x.score > 0 || candidates.length <= limit)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Retrieve tenant-scoped live SQL records relevant to the user's question (respects agent scope). */
export async function retrieveLiveCrmContext(tid, user, query) {
  const qStr = String(query || "").trim();
  const tokens = qStr
    .replace(/[^\p{L}\p{N}+\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3)
    .slice(0, 5);
  const digits = qStr.replace(/\D/g, "");
  const isMgr = isManager(user);
  const leadScope = isMgr ? "" : " AND l.assigned_to = $2";
  const scopeParams = isMgr ? [tid] : [tid, user.uid];

  const [summary, topLeads, recentCalls, recentFees] = await Promise.all([
    one(
      `SELECT (SELECT count(*)::int FROM leads l WHERE l.tenant_id=$1 AND l.deleted_at IS NULL${leadScope}) leads,
              (SELECT json_object_agg(stage, n) FROM (SELECT stage, count(*)::int n FROM leads l WHERE l.tenant_id=$1 AND l.deleted_at IS NULL${leadScope} GROUP BY stage) s) by_stage,
              (SELECT json_object_agg(source, n) FROM (SELECT source, count(*)::int n FROM leads l WHERE l.tenant_id=$1 AND l.deleted_at IS NULL${leadScope} GROUP BY source) s) by_source,
              (SELECT count(*)::int FROM reminders WHERE tenant_id=$1 AND status='pending' AND due_at<now()) overdue_tasks,
              (SELECT COALESCE(sum(paid),0)::float FROM fee_admission_records WHERE tenant_id=$1) collected,
              (SELECT json_agg(a) FROM (SELECT u.full_name, count(*) FILTER (WHERE c.outcome='connected')::int connected, count(c.id)::int calls FROM users u LEFT JOIN exotel_call_logs c ON c.agent_id=u.id AND c.started_at>now()-interval '30 days' WHERE u.tenant_id=$1 GROUP BY u.id) a) agents_30d`,
      scopeParams
    ),
    (async () => {
      const like = tokens.length ? `%${tokens[0]}%` : null;
      if (like || digits.length >= 4) {
        const p = [...scopeParams, like || "%", digits.length >= 4 ? `%${digits}%` : ""];
        const iLike = scopeParams.length + 1;
        const iDig = scopeParams.length + 2;
        return rows(
          `SELECT l.name, l.phone, l.email, l.stage, l.priority, l.score, l.source, l.campaign, l.tags,
                  u.full_name AS assigned_to
           FROM leads l
           LEFT JOIN users u ON u.id = l.assigned_to
           WHERE l.tenant_id = $1 AND l.deleted_at IS NULL${leadScope}
             AND (l.name ILIKE $${iLike} OR COALESCE(l.campaign,'') ILIKE $${iLike} OR COALESCE(l.email,'') ILIKE $${iLike}
                  OR ($${iDig} <> '' AND regexp_replace(COALESCE(l.phone,''),'\\D','','g') LIKE $${iDig}))
           ORDER BY l.score DESC, l.last_activity_at DESC NULLS LAST
           LIMIT 8`,
          p
        );
      }
      return rows(
        `SELECT l.name, l.phone, l.stage, l.priority, l.score, l.source, l.campaign, u.full_name AS assigned_to
         FROM leads l LEFT JOIN users u ON u.id = l.assigned_to
         WHERE l.tenant_id=$1 AND l.deleted_at IS NULL${leadScope}
         ORDER BY l.score DESC, l.created_at DESC LIMIT 6`,
        scopeParams
      );
    })(),
    rows(
      `SELECT l.name AS lead_name, c.outcome, c.duration_sec, c.started_at,
              LEFT(COALESCE(c.translated_text, c.transcript, ''), 300) AS transcript_excerpt,
              c.analysis->>'summary' AS coaching_summary, c.analysis->>'score' AS call_score
       FROM exotel_call_logs c
       LEFT JOIN leads l ON l.id = c.lead_id
       WHERE c.tenant_id=$1 ${isMgr ? "" : "AND c.agent_id=$2"}
         AND (c.transcript IS NOT NULL OR c.analysis IS NOT NULL)
       ORDER BY c.started_at DESC LIMIT 5`,
      scopeParams
    ),
    isMgr
      ? rows(
          "SELECT student, lead_parent, total::float, paid::float, (total-paid)::float pending, plan, pay_mode FROM fee_admission_records WHERE tenant_id=$1 ORDER BY admission_date DESC LIMIT 6",
          [tid]
        )
      : Promise.resolve([]),
  ]);

  return { summary, matching_leads: topLeads, recent_call_transcripts: recentCalls, recent_admissions: recentFees };
}
