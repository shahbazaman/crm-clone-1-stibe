-- 011_trgm_search_indexes.sql
-- Trigram GIN indexes to accelerate ILIKE '%...%' search across large lead tables.
-- Guarded cleanly so environments without pg_trgm still migrate safely.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_trgm') THEN
    BEGIN
      CREATE EXTENSION IF NOT EXISTS pg_trgm;
      CREATE INDEX IF NOT EXISTS leads_name_trgm_idx ON leads USING gin (name gin_trgm_ops) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS leads_phone_trgm_idx ON leads USING gin (phone gin_trgm_ops) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS leads_email_trgm_idx ON leads USING gin (email gin_trgm_ops) WHERE deleted_at IS NULL;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END IF;
END $$;
