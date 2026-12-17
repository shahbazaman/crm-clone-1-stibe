import pg from "pg";
const g = globalThis as any;
export const pool: pg.Pool =
  g.__pool ||
  (g.__pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.PG_POOL_MAX || 12),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: Number(process.env.PG_STATEMENT_TIMEOUT_MS || 12_000),
  }));
if (!g.__poolErrBound) {
  pool.on("error", (err) => console.error("[admin pg pool error]", err.message));
  g.__poolErrBound = true;
}
export const q = (t: string, p: any[] = []) => pool.query(t, p);
export const one = async (t: string, p?: any[]) => (await q(t, p)).rows[0] || null;
export const rows = async (t: string, p?: any[]) => (await q(t, p)).rows;
