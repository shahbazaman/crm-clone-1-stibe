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
