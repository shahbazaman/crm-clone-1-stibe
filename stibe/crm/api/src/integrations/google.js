import crypto from "crypto";
import { q, one, rows, getIntegration, normPhone, logActivity } from "../util.js";
import { decrypt, encrypt } from "../crypto.js";
import { routeLeadToCounselor } from "../routing.js";
import { recomputeLeadScore } from "../scoring.js";

const b64u = (v) => Buffer.from(v).toString("base64url");

/** Exchange either Google Service Account JSON or OAuth2 Refresh Token for an access token. */
export async function getGoogleToken({ serviceAccountJson, oauthClientId, oauthClientSecret, refreshToken }, scopes) {
  if (serviceAccountJson) {
    const sa = typeof serviceAccountJson === "string" ? JSON.parse(serviceAccountJson) : serviceAccountJson;
    if (!sa.client_email || !sa.private_key) throw new Error("Invalid Google service account JSON");
    const iat = Math.floor(Date.now() / 1000);
    const header = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claim = b64u(JSON.stringify({ iss: sa.client_email, scope: scopes.join(" "), aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600 }));
    const sign = crypto.createSign("RSA-SHA256").update(`${header}.${claim}`).sign(sa.private_key, "base64url");
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claim}.${sign}` }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || "Google service account auth failed");
    return j.access_token;
  }

  if (refreshToken && oauthClientId && oauthClientSecret) {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: oauthClientId,
        client_secret: oauthClientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || "Google OAuth refresh failed");
    return j.access_token;
  }

  throw new Error("Google credentials not configured");
}

/** Two-way sync between CRM meeting/demo reminders and Google Calendar. */
export async function syncGoogleCalendar(tid, userId) {
  const conn = await one(
    "SELECT * FROM google_calendar_connections WHERE tenant_id=$1 AND (user_id=$2 OR user_id IS NULL) ORDER BY user_id NULLS LAST LIMIT 1",
    [tid, userId]
  );
  const cfg = conn ? decrypt(conn.refresh_token_enc) : {};
  const fallbackSa = await getIntegration(tid, "google_sheets");
  const token = await getGoogleToken(
    {
      serviceAccountJson: cfg.service_account_json || fallbackSa.service_account_json,
      oauthClientId: cfg.client_id || process.env.GOOGLE_CLIENT_ID,
      oauthClientSecret: cfg.client_secret || process.env.GOOGLE_CLIENT_SECRET,
      refreshToken: cfg.refresh_token,
    },
    ["https://www.googleapis.com/auth/calendar"]
  );
  const calId = encodeURIComponent(conn?.calendar_id || "primary");

  // 1. Push unlinked CRM meetings/callbacks/demos to Google Calendar
  const unsynced = await rows(
    `SELECT r.* FROM reminders r
     LEFT JOIN google_calendar_event_links l ON l.reminder_id = r.id
     WHERE r.tenant_id=$1 AND r.status='pending' AND l.reminder_id IS NULL AND r.due_at >= now() - interval '1 day'
     ORDER BY r.due_at ASC LIMIT 25`,
    [tid]
  );
  let pushed = 0;
  for (const r of unsynced) {
    const start = new Date(r.due_at);
    const end = new Date(start.getTime() + 30 * 60_000);
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calId}/events`, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        summary: r.title,
        description: r.description || "Naume CRM scheduled event",
        start: { dateTime: start.toISOString() },
        end: { dateTime: end.toISOString() },
      }),
    });
    const ev = await res.json().catch(() => ({}));
    if (res.ok && ev.id) {
      await q(
        "INSERT INTO google_calendar_event_links (reminder_id, google_event_id, tenant_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [r.id, ev.id, tid]
      );
      pushed++;
    }
  }

  // 2. Pull upcoming Google Calendar events into CRM reminders if not yet linked
  const timeMin = new Date(Date.now() - 864e5).toISOString();
  const listRes = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?singleEvents=true&orderBy=startTime&maxResults=25&timeMin=${encodeURIComponent(timeMin)}`,
    { headers: { Authorization: "Bearer " + token } }
  );
  const listJson = await listRes.json().catch(() => ({ items: [] }));
  let pulled = 0;
  for (const ev of listJson.items || []) {
    if (!ev.id || !ev.summary) continue;
    const exists = await one("SELECT 1 FROM google_calendar_event_links WHERE google_event_id=$1", [ev.id]);
    if (exists) continue;
    const dt = ev.start?.dateTime || (ev.start?.date ? `${ev.start.date}T09:00:00Z` : null);
    if (!dt) continue;
    const rem = await one(
      "INSERT INTO reminders(tenant_id, title, description, type, due_at, assigned_to, created_by) VALUES($1,$2,$3,'meeting',$4,$5,$5) RETURNING id",
      [tid, ev.summary, ev.description || "Synced from Google Calendar", dt, userId]
    );
    await q(
      "INSERT INTO google_calendar_event_links (reminder_id, google_event_id, tenant_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [rem.id, ev.id, tid]
    );
    pulled++;
  }

  if (conn) await q("UPDATE google_calendar_connections SET last_sync_at=now() WHERE id=$1", [conn.id]);
  return { ok: true, pushed, pulled };
}

/** Save Google Calendar credentials (service account JSON or OAuth refresh token). */
export async function saveGoogleCalendarConnection(tid, userId, { email, calendar_id = "primary", service_account_json, client_id, client_secret, refresh_token }) {
  const enc = encrypt({ service_account_json, client_id, client_secret, refresh_token });
  const existing = await one("SELECT id FROM google_calendar_connections WHERE tenant_id=$1 AND (user_id=$2 OR user_id IS NULL) LIMIT 1", [tid, userId]);
  if (existing) {
    return one("UPDATE google_calendar_connections SET email=COALESCE($1,email), calendar_id=$2, refresh_token_enc=$3 WHERE id=$4 RETURNING id, email, calendar_id, sync_enabled, last_sync_at", [email || null, calendar_id, enc, existing.id]);
  }
  return one("INSERT INTO google_calendar_connections(tenant_id, user_id, email, calendar_id, refresh_token_enc) VALUES($1,$2,$3,$4,$5) RETURNING id, email, calendar_id, sync_enabled, last_sync_at", [tid, userId, email || null, calendar_id, enc]);
}

/** Two-way sync between Google Sheets and CRM leads (pull new rows + push recent leads). */
export async function syncGoogleSheet(tid, { direction = "both", tab = "Sheet1" } = {}) {
  const cfg = await getIntegration(tid, "google_sheets");
  if (!cfg.sheet_id || !cfg.service_account_json) {
    throw Object.assign(new Error("Save Sheet ID & Service account JSON under Settings → Integrations → Google Sheets"), { status: 412 });
  }
  const token = await getGoogleToken({ serviceAccountJson: cfg.service_account_json }, ["https://www.googleapis.com/auth/spreadsheets"]);
  const rangeName = encodeURIComponent(`${tab}!A:H`);
  let imported = 0;
  let pushed = 0;

  if (direction === "pull" || direction === "both") {
    const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.sheet_id}/values/${rangeName}`, {
      headers: { Authorization: "Bearer " + token },
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || "Google Sheets read failed");
    const vals = j.values || [];
    if (vals.length > 1) {
      const hdr = vals[0].map((h) => String(h).trim().toLowerCase().replace(/\s+/g, "_"));
      for (const rowVals of vals.slice(1)) {
        const obj = Object.fromEntries(hdr.map((k, idx) => [k, (rowVals[idx] || "").trim()]));
        const phone = normPhone(obj.phone || obj.mobile || obj.whatsapp);
        if (!obj.name && !phone) continue;
        const dup = phone && (await one("SELECT id FROM leads WHERE tenant_id=$1 AND phone=$2 AND deleted_at IS NULL", [tid, phone]));
        if (dup) continue;
        const l = await one(
          "INSERT INTO leads(tenant_id, name, phone, email, source, campaign, city, state, last_activity_at, stage) VALUES($1,$2,$3,$4,'google_sheets',$5,$6,$7,now(),COALESCE((SELECT slug FROM pipeline_stages WHERE tenant_id=$1 AND is_default LIMIT 1),'new_inquiry')) RETURNING *",
          [tid, obj.name || phone, phone || null, obj.email || null, obj.campaign || null, obj.city || null, obj.state || null]
        );
        if (l) {
          await logActivity(tid, l.id, null, "lead_created", "Imported from Google Sheets");
          await routeLeadToCounselor(tid, l);
          await recomputeLeadScore(tid, l.id);
          imported++;
        }
      }
    }
  }

  if (direction === "push" || direction === "both") {
    const existingRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.sheet_id}/values/${rangeName}`, {
      headers: { Authorization: "Bearer " + token },
    });
    const existingJson = await existingRes.json().catch(() => ({ values: [] }));
    const existingPhones = new Set((existingJson.values || []).flat().map((v) => normPhone(String(v))).filter(Boolean));
    const recent = await rows(
      "SELECT name, phone, email, stage, source, campaign, score, created_at FROM leads WHERE tenant_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 30",
      [tid]
    );
    const toAppend = recent
      .filter((l) => !l.phone || !existingPhones.has(normPhone(l.phone)))
      .map((l) => [l.name || "", l.phone || "", l.email || "", l.stage || "", l.source || "", l.campaign || "", String(l.score ?? 0), new Date(l.created_at).toISOString().slice(0, 10)]);
    if (toAppend.length) {
      const appendRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${cfg.sheet_id}/values/${encodeURIComponent(tab + "!A:H")}:append?valueInputOption=USER_ENTERED`,
        {
          method: "POST",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ values: toAppend }),
        }
      );
      if (appendRes.ok) pushed = toAppend.length;
    }
  }

  let conn = await one("SELECT id FROM google_sheets_connections WHERE tenant_id=$1 LIMIT 1", [tid]);
  if (!conn) conn = await one("INSERT INTO google_sheets_connections(tenant_id, sheet_id, tab, last_sync_at) VALUES($1,$2,$3,now()) RETURNING id", [tid, cfg.sheet_id, tab]);
  else await q("UPDATE google_sheets_connections SET sheet_id=$1, tab=$2, last_sync_at=now(), last_pushed_at=now() WHERE id=$3", [cfg.sheet_id, tab, conn.id]);
  await q("INSERT INTO google_sheets_import_log(tenant_id, connection_id, rows_imported) VALUES($1,$2,$3)", [tid, conn.id, imported]);

  return { ok: true, imported, pushed };
}
