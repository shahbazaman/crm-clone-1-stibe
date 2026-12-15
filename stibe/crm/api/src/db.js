import pg from "pg";
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || "postgres://stibe:stibe@localhost:5432/stibe_crm",
  max: Number(process.env.PG_POOL_MAX || 25),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});
pool.on("error", (err) => {
  console.error("[pg pool error]", err.message);
});
export const q = (text, params = []) => pool.query(text, params);
export const one = async (text, params) => (await q(text, params)).rows[0] || null;
export const rows = async (text, params) => (await q(text, params)).rows;
