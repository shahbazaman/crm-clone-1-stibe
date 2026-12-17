# Operations, Backups & Database Migration Safety

## 1. Automated Backups & Restore Verification
The backup script [backup-db-r2.sh](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/scripts/backup-db-r2.sh) runs `pg_dump` + `gzip -9` and uploads timestamped SQL archives to S3-compatible object storage (Cloudflare R2 or Neon Object Storage) under `backups/db/stibe_crm_<UTC>.sql.gz`.

### Recommended Retention & Encryption
- **Transport & at-rest**: Upload over HTTPS (`R2_ENDPOINT`); configure an S3/R2 lifecycle rule on `backups/db/` to expire daily snapshots after **30 days** (or retain weekly/monthly snapshots separately). Integration secrets inside PostgreSQL remain additionally encrypted with `ENCRYPTION_KEY` (`enc:v1:` AES-256-GCM).
- **Restore Drill (run monthly on a disposable DB)**:
  ```bash
  aws s3 cp s3://$R2_BUCKET/backups/db/<latest>.sql.gz /tmp/restore.sql.gz --endpoint-url "$R2_ENDPOINT"
  createdb stibe_restore_test
  gunzip -c /tmp/restore.sql.gz | psql postgres://stibe:pass@localhost:5432/stibe_restore_test
  psql postgres://stibe:pass@localhost:5432/stibe_restore_test -c "SELECT count(*) FROM tenants; SELECT max(applied_at), count(*) FROM _migrations;"
  dropdb stibe_restore_test && rm -f /tmp/restore.sql.gz
  ```

## 2. Database Migration Safety
- [migrate.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/scripts/migrate.js) executes each numbered `NNN_*.sql` file inside an explicit `BEGIN ... COMMIT` transaction (and calls `ROLLBACK` on error) and records applied filenames in `_migrations`.
- **Never edit an already-applied migration**. Add a new numbered SQL file instead.
- **Rollback guidance**: Before applying destructive changes (`DROP COLUMN`, type narrowing), take a fresh backup snapshot first and write reversible additive migrations (`ADD COLUMN IF NOT EXISTS`) during rollout. If a bad migration fails mid-file, the transaction rolls back automatically; if an applied migration needs reverting after deploy, author a new forward corrective migration rather than deleting rows from `_migrations`.
- Files marked `-- no-tx` (such as `016_perf_concurrent_indexes.sql` containing `CREATE INDEX CONCURRENTLY`) run statement-by-statement outside a transaction so production reads/writes are never blocked while building large trigram or composite indexes.

## 3. Enabling `pg_stat_statements` on Neon PostgreSQL
`pg_stat_statements` is pre-installed on Neon Postgres instances and tracks cumulative SQL execution time, call count, and mean latency without extra tooling:
1. Connect to your Neon database (via Neon SQL Editor or `psql "$DATABASE_URL"`) and enable the extension once per database:
   ```sql
   CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
   ```
2. Verify it is active:
   ```sql
   SELECT count(*) FROM pg_stat_statements;
   ```
3. **Important Neon behaviour:** `pg_stat_statements` statistics live in the active compute's memory and reset whenever the compute scales to zero or restarts. View top slow statements live from the Admin Console (**Database → Slow Queries**), which safely queries `pg_stat_statements` read-only and explains how to enable it if missing.

## 4. Production Guardrails, Migrations & Local Smoke Tests
- **Statement timeouts:** Both `crm/api` (`db.js`) and `admin` (`lib/db.ts`) enforce `statement_timeout = 12000ms` by default (`PG_STATEMENT_TIMEOUT_MS` env override) so runaway analytical queries fail safely rather than stalling Postgres connections.
- **Re-runnable index safety:** `migrate.js` automatically drops any previously crashed `INVALID` concurrent index (`indisvalid = false`) before rebuilding `CREATE INDEX CONCURRENTLY`, verifies `index health` at exit (`STRICT_INDEX_CHECK=true` fails on any invalid index), and uses `ON CONFLICT (name) DO NOTHING` on `_migrations`.
- **Running smoke tests locally:** `stibe/crm/api` uses `ENCRYPTION_KEY` to decrypt `platform_settings` rows. Always run local smoke tests with your matching `.env` loaded:
  ```bash
  cd stibe/crm/api
  node --env-file=.env scripts/smoke.js
  ```
  In GitHub Actions (`.github/workflows/ci.yml`), fresh CI databases define `ENCRYPTION_KEY` and `JWT_SECRET` in both `verify` and `docker` jobs.
