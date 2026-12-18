import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../src/db.js";

const relDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../database");
const dir = process.env.MIGRATIONS_DIR || (fs.existsSync("/database") ? "/database" : relDir);

/** Split SQL script into individual statements outside transactions while preserving $$...$$ blocks. */
function splitSqlStatements(sql) {
  const out = [];
  let cur = "";
  let inDollar = false;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (!inSingle && ch === "$" && next === "$") {
      inDollar = !inDollar;
      cur += "$$";
      i++;
      continue;
    }
    if (!inDollar && ch === "'") {
      if (inSingle && next === "'") {
        cur += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
    }
    if (!inDollar && !inSingle && ch === ";") {
      const trimmed = cur.trim();
      if (trimmed) out.push(trimmed);
      cur = "";
      continue;
    }
    cur += ch;
  }
  const tail = cur.trim();
  if (tail) out.push(tail);
  return out;
}

const tStart = Date.now();
console.log("[migrate] connecting to database...");
const client = await pool.connect();
try {
  await client.query("SET lock_timeout = '8000'; SET statement_timeout = '30000';").catch(() => {});
  const regCheck = await client.query("SELECT to_regclass('public._migrations') AS m, to_regclass('public.tenants') AS t");
  if (!regCheck.rows[0]?.m || !regCheck.rows[0]?.t) {
    console.log("[migrate] initializing base schema.sql...");
    await client.query(fs.readFileSync(path.join(dir, "schema.sql"), "utf8"));
  } else {
    await client.query("CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())");
  }
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((x) => /^\d+.*\.sql$/.test(x)).sort()
    : [];

  for (const f of files) {
    const done = (await client.query("SELECT 1 FROM _migrations WHERE name=$1", [f])).rowCount;
    if (done) continue;
    const sql = fs.readFileSync(path.join(dir, f), "utf8");
    const nonTx = /--\s*no-tx|CREATE\s+INDEX\s+CONCURRENTLY|ALTER\s+TYPE[\s\S]*?ADD\s+VALUE/i.test(sql);
    if (nonTx) {
      const stmts = splitSqlStatements(sql);
      let hasTrgm = Boolean((await client.query("SELECT 1 FROM pg_extension WHERE extname='pg_trgm'")).rowCount);
      for (const stmt of stmts) {
        if (/^--\s*no-tx\b/i.test(stmt) && !stmt.replace(/--.*$/gm, "").trim()) continue;
        if (/requires-pg_trgm/i.test(stmt) && !hasTrgm) continue;
        if (/CREATE\s+EXTENSION[\s\S]*pg_trgm/i.test(stmt)) {
          try {
            await client.query(stmt);
            hasTrgm = Boolean((await client.query("SELECT 1 FROM pg_extension WHERE extname='pg_trgm'")).rowCount);
          } catch {
            // Skip gracefully if DB user cannot install extensions
          }
          continue;
        }
        const idxMatch = stmt.match(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z0-9_]+)/i);
        if (idxMatch) {
          const invalidMatch = await client.query(
            `SELECT c.relname FROM pg_index i
             JOIN pg_class c ON c.oid=i.indexrelid
             JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE n.nspname='public' AND c.relname=$1 AND NOT i.indisvalid`,
            [idxMatch[1]]
          );
          if (invalidMatch.rowCount > 0) {
            console.warn("dropping previously failed invalid index before rebuild:", idxMatch[1]);
            await client.query(`DROP INDEX CONCURRENTLY IF EXISTS "${idxMatch[1]}"`);
          }
        }
        await client.query(stmt);
      }
      await client.query("INSERT INTO _migrations(name) VALUES($1) ON CONFLICT (name) DO NOTHING", [f]);
      console.log("applied (non-tx)", f);
      continue;
    }
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO _migrations(name) VALUES($1) ON CONFLICT (name) DO NOTHING", [f]);
      await client.query("COMMIT");
      console.log("applied", f);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  }
  const invalid = await client.query(
    `SELECT c.relname, t.relname AS tbl
     FROM pg_index i
     JOIN pg_class c ON c.oid=i.indexrelid
     JOIN pg_class t ON t.oid=i.indrelid
     JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND NOT i.indisvalid`
  );
  if (invalid.rowCount > 0) {
    console.warn("[migrate WARN] invalid indexes detected:", invalid.rows);
    if (process.env.STRICT_INDEX_CHECK === "true") {
      throw new Error("Invalid indexes detected: " + invalid.rows.map((r) => r.relname).join(", "));
    }
  } else {
    console.log("index health: 0 invalid indexes");
  }
  console.log(`schema ready (${Date.now() - tStart}ms)`);
} finally {
  client.release();
  await Promise.race([pool.end(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
}
process.exit(0);
