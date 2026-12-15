import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../src/db.js";

const relDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../database");
const dir = process.env.MIGRATIONS_DIR || (fs.existsSync("/database") ? "/database" : relDir);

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
      await client.query(sql);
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
