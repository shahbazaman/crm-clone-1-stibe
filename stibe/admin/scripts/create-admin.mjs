// Usage: DATABASE_URL=... node scripts/create-admin.mjs admin@stibe.in 'StrongPassword' "Your Name"
import pg from "pg"; import bcrypt from "bcryptjs";
const [email, pw, name = "Platform Admin"] = process.argv.slice(2); if (!email || !pw) { console.error("usage: create-admin <email> <password> [name]"); process.exit(1); }
const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
await c.query("INSERT INTO platform_admins(email,password_hash,full_name) VALUES(lower($1),$2,$3) ON CONFLICT (email) DO UPDATE SET password_hash=$2", [email, await bcrypt.hash(pw, 10), name]); console.log("platform admin ready:", email); await c.end();
