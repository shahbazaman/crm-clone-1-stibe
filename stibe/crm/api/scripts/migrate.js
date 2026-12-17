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

const client = await pool.connect();
try {
  await client.query(fs.readFileSync(path.join(dir, "schema.sql"), "utf8"));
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
        await client.query(stmt);
      }
      await client.query("INSERT INTO _migrations(name) VALUES($1)", [f]);
      console.log("applied (non-tx)", f);
      continue;
    }
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO _migrations(name) VALUES($1)", [f]);
      await client.query("COMMIT");
      console.log("applied", f);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  }
  console.log("schema ready");
} finally {
  client.release();
  await pool.end();
}
