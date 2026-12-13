#!/usr/bin/env bash
set -euo pipefail

# Automated PostgreSQL pg_dump -> Cloudflare R2 backup script (cron-ready)
# Requires: PGHOST/DATABASE_URL, AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY, R2_ENDPOINT, R2_BUCKET

STAMP=$(date -u +%Y-%m-%d_%H-%M-%S)
FILE="/tmp/stibe_crm_${STAMP}.sql.gz"
KEY="backups/db/stibe_crm_${STAMP}.sql.gz"

echo "[backup] Dumping database..."
pg_dump "${DATABASE_URL}" | gzip -9 > "${FILE}"

if [[ -n "${R2_ENDPOINT:-}" && -n "${R2_BUCKET:-}" ]]; then
  echo "[backup] Uploading ${KEY} to Cloudflare R2..."
  AWS_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID}" AWS_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY}" \
    aws s3 cp "${FILE}" "s3://${R2_BUCKET}/${KEY}" --endpoint-url "${R2_ENDPOINT}"
  rm -f "${FILE}"
  echo "[backup] Uploaded s3://${R2_BUCKET}/${KEY}"
else
  echo "[backup] R2_ENDPOINT/R2_BUCKET not set — local dump kept at ${FILE}"
fi
