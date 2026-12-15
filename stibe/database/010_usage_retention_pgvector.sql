-- 010_usage_retention_pgvector.sql
-- 1. Daily per-tenant AI token & Whisper STT metering table
CREATE TABLE IF NOT EXISTS tenant_usage_daily (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  day date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  ai_calls int NOT NULL DEFAULT 0,
  ai_tokens int NOT NULL DEFAULT 0,
  stt_calls int NOT NULL DEFAULT 0,
  stt_seconds int NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, day)
);

-- 2. Optional pgvector upgrade (safe fallback to existing GIN tsvector + JSONB when extension is absent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    CREATE EXTENSION IF NOT EXISTS vector;
    ALTER TABLE kb_chunks ADD COLUMN IF NOT EXISTS embedding_vec vector(768);
    CREATE INDEX IF NOT EXISTS kb_chunks_hnsw_idx
      ON kb_chunks USING hnsw (embedding_vec vector_cosine_ops)
      WHERE embedding_vec IS NOT NULL;
  ELSE
    RAISE NOTICE 'pgvector extension unavailable; keeping FTS + JSONB fallback on kb_chunks';
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Skipping pgvector upgrade: %', SQLERRM;
END $$;
