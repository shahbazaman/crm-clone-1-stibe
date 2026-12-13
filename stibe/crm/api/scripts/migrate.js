import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { pool } from "../src/db.js";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../database");
await pool.query(fs.readFileSync(path.join(dir, "schema.sql"), "utf8"));
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^\d+.*\.sql$/.test(x)).sort() : []) { const done = (await pool.query("SELECT 1 FROM _migrations WHERE name=$1", [f])).rowCount; if (!done) { await pool.query(fs.readFileSync(path.join(dir, f), "utf8")); await pool.query("INSERT INTO _migrations(name) VALUES($1)", [f]); console.log("applied", f); } }
console.log("schema ready"); await pool.end();
