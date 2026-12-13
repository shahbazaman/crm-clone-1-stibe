import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { pool } from "../src/db.js";
const relDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../database");
const dir = process.env.MIGRATIONS_DIR || (fs.existsSync("/database") ? "/database" : relDir);
await pool.query(fs.readFileSync(path.join(dir, "schema.sql"), "utf8"));
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^\d+.*\.sql$/.test(x)).sort() : []) { const done = (await pool.query("SELECT 1 FROM _migrations WHERE name=$1", [f])).rowCount; if (!done) { await pool.query(fs.readFileSync(path.join(dir, f), "utf8")); await pool.query("INSERT INTO _migrations(name) VALUES($1)", [f]); console.log("applied", f); } }
console.log("schema ready"); await pool.end();
