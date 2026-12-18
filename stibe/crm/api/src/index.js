import express from "express";
import compression from "compression";
import crypto from "crypto";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { auth, login, logout, forgot, reset, exchangeImpersonation, assertProdSecrets } from "./auth.js"; import { pool } from "./db.js"; import { getRedis, isRedisReady } from "./redis.js";
import leads from "./routes/leads.js"; import pipeline from "./routes/pipeline.js"; import reminders from "./routes/reminders.js"; import calls from "./routes/calls.js"; import whatsapp from "./routes/whatsapp.js"; import instagram from "./routes/instagram.js"; import channels from "./routes/channels.js";
import promotions from "./routes/promotions.js"; import payments from "./routes/payments.js"; import trash from "./routes/trash.js"; import team from "./routes/team.js"; import settings from "./routes/settings.js";
import reports from "./routes/reports.js"; import dashboards from "./routes/dashboards.js"; import ads from "./routes/ads.js"; import webhooks, { publicForms } from "./routes/webhooks.js"; import { search, notif, work, enc, profile } from "./routes/misc.js";
import mobile from "./routes/mobile.js"; import devices from "./routes/devices.js"; import knowledge from "./routes/knowledge.js"; import { validatePushEnv } from "./integrations/pushService.js"; import { startInProcessScheduler } from "./scheduler.js";
export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
assertProdSecrets();
validatePushEnv();
getRedis();

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  next();
});

function redactLogPath(p) {
  return String(p || "/")
    .split("?")[0]
    .replace(/\/reset\/[^/]+/g, "/reset/[redacted]")
    .replace(/\/\+?\d{7,15}(?=\/|$)/g, "/[redacted-phone]")
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[redacted-email]");
}

app.use((req, res, next) => {
  const startNs = process.hrtime.bigint();
  const reqId = String(req.headers["x-request-id"] || crypto.randomUUID());
  req.id = reqId;
  res.setHeader("X-Request-Id", reqId);
  res.on("finish", () => {
    const cleanPath = (req.originalUrl || req.url || "").split("?")[0];
    if (cleanPath === "/health" && res.statusCode < 500 && process.env.LOG_HEALTH !== "true") return;
    if (process.env.NODE_ENV === "test" && process.env.LOG_HTTP !== "true") return;
    const ms = Number(process.hrtime.bigint() - startNs) / 1e6;
    const bytes = Number(res.getHeader("content-length") || 0);
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        type: "http",
        requestId: reqId,
        method: req.method,
        path: redactLogPath(cleanPath),
        status: res.statusCode,
        ms: Math.round(ms * 10) / 10,
        bytes,
      })
    );
  });
  next();
});
app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers["x-no-compression"]) return false;
      if (req.path.endsWith("/stream") || String(res.getHeader("Content-Type") || "").includes("text/event-stream")) return false;
      return compression.filter(req, res);
    },
  })
);
app.use(cors({ origin: (process.env.WEB_ORIGIN || "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean), credentials: true }));
app.use(express.json({ limit: "15mb", verify: (req, _res, buf) => { req.rawBody = buf; } })); app.use(express.urlencoded({ extended: true }));
app.get("/health", async (_q, res) => { try { await pool.query("select 1"); res.json({ ok: true, redis: isRedisReady() }); } catch { res.status(500).json({ ok: false }); } });
const mkLimiter = (windowMs, max, msg) => rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error: msg } });
const authLimiter = mkLimiter(15 * 60_000, Number(process.env.AUTH_RATE_LIMIT || 40), "Too many authentication attempts, try again later.");
const publicLimiter = mkLimiter(60_000, Number(process.env.PUBLIC_RATE_LIMIT || 60), "Rate limit exceeded on public endpoint.");
const webhookLimiter = mkLimiter(60_000, Number(process.env.WEBHOOK_RATE_LIMIT || 300), "Webhook rate limit exceeded.");
app.use("/api/webhooks", webhookLimiter, webhooks); app.use("/api/public", publicLimiter, publicForms); app.use("/api/mobile", webhookLimiter, mobile);
const v = express.Router(); v.use("/auth", authLimiter); v.post("/auth/login", login); v.post("/auth/logout", logout); v.post("/auth/forgot", forgot); v.post("/auth/reset", reset); v.post("/auth/impersonate", exchangeImpersonation);
v.use(auth);
v.use("/leads", leads); v.use("/pipeline", pipeline); v.use("/reminders", reminders); v.use("/calls", calls); v.use("/devices", devices); v.use("/whatsapp", whatsapp); v.use("/instagram", instagram); v.use("/channels", channels); v.use("/promotions", promotions); v.use("/payments", payments);
v.use("/trash", trash); v.use("/team", team); v.use("/settings", settings); v.use("/reports", reports); v.use("/dashboards", dashboards); v.use("/ads", ads);
v.use("/search", search); v.use("/notifications", notif); v.use("/work", work); v.use("/ai", enc); v.use("/enceladus", enc); v.use("/me", profile); v.use("/knowledge", knowledge);
app.use("/api/v1/crm", v); app.use((_q, res) => res.status(404).json({ error: "Not found" }));
if (process.argv[1]?.endsWith("index.js")) {
  const port = Number(process.env.PORT || 4000);
  console.log("[api] starting HTTP listener on port " + port + "...");
  startInProcessScheduler();
  const server = app.listen(port, "0.0.0.0", () => console.log("Naume CRM API on :" + port));

  let closing = false;
  const shutdown = (sig) => {
    if (closing) return;
    closing = true;
    console.log(`[api] received ${sig}, draining connections...`);
    const forceTimer = setTimeout(() => process.exit(1), 10_000);
    forceTimer.unref();
    server.close(async () => {
      try {
        await pool.end();
      } catch {}
      try {
        const r = getRedis();
        if (r) await r.quit();
      } catch {}
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => console.error("[unhandledRejection]", reason?.message || reason));
  process.on("uncaughtException", (err) => {
    console.error("[uncaughtException]", err?.message || err);
    shutdown("uncaughtException");
  });
}
