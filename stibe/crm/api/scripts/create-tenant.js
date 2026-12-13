// Usage: node scripts/create-tenant.js "Company" slug admin@email.com 'Password' "Admin Name"
import bcrypt from "bcryptjs"; import { pool } from "../src/db.js"; import { DEFAULT_STAGES } from "../src/defaults.js";
const [company, slug, email, password, name = "Admin"] = process.argv.slice(2); if (!company || !slug || !email || !password) { console.error("usage: create-tenant <company> <slug> <email> <password> [name]"); process.exit(1); }
const c = await pool.connect(); try { await c.query("BEGIN");
  const t = (await c.query("INSERT INTO tenants(company_name,slug,contact_email) VALUES($1,$2,$3) RETURNING id", [company, slug, email])).rows[0];
  await c.query("INSERT INTO users(tenant_id,email,password_hash,full_name,role) VALUES($1,lower($2),$3,$4,'admin')", [t.id, email, await bcrypt.hash(password, 10), name]);
  for (const [i, s] of DEFAULT_STAGES.entries()) await c.query("INSERT INTO pipeline_stages(tenant_id,slug,label,color,position,is_default,is_won,is_lost) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [t.id, s.slug, s.label, s.color, i, i === 0, s.won || false, s.lost || false]);
  await c.query("INSERT INTO tenant_features(tenant_id,feature_key) SELECT $1,key FROM feature_definitions", [t.id]); await c.query("COMMIT"); console.log("tenant created:", t.id); } catch (e) { await c.query("ROLLBACK"); console.error(e.message); process.exit(1); } finally { c.release(); await pool.end(); }
