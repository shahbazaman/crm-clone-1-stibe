# Android Click-to-Call Setup Guide (PC Browser → Android Phone)

Instead of paying Exotel/Twilio per-minute calling charges, Stibe CRM can push dial commands directly from your PC browser to your team's registered Android phones via **Firebase Cloud Messaging (FCM)** HTTP v1.

> **Security & Privacy Design**
> - Phone numbers are **never** sent inside FCM push payloads. FCM carries only `{ type: "dial", commandId }`.
> - Your Android app fetches the phone number over HTTPS using its authenticated `Authorization: Device <token>`.
> - `fcmToken` and Firebase credentials are never returned by any API endpoint or written to logs.

---

## 1. Create a Firebase Project & Service Account

1. Go to [https://console.firebase.google.com](https://console.firebase.google.com) and create (or select) a Firebase project.
2. Add an **Android app** using the exact `applicationId` / package name of your Android dialer/recorder app.
3. Download `google-services.json` and place it inside your **Android app project (`app/google-services.json`)** — *never* inside this website/API repository.
4. In Firebase Console → **Project settings → Service accounts**:
   - Click **Generate new private key** to download the JSON file.
   - Keep this JSON secret! Never commit it to Git.

---

## 2. Configure API Environment Variables

In `stibe/crm/api/.env` (or your VPS `.env` for `docker-compose.prod.yml`):

```env
# Local dev testing without real phone push:
CLICK_TO_CALL_ENABLED=true
PUSH_MODE=mock

# Production (real Android phone push via FCM HTTP v1):
CLICK_TO_CALL_ENABLED=true
PUSH_MODE=fcm
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"..."}
```

*(Note: verify current Firebase Cloud Messaging quotas and terms in Firebase Console before large deployments; FCM data messaging is currently no-cost.)*

---

## 3. Enable in Stibe CRM & Grant Team Permission

1. Log into Stibe CRM as an Admin → **Settings → Integrations → Android Call Sync**.
2. Turn ON **Enable Click-to-Call for workspace**.
3. Keep **Phone Dial Mode** on **Ask first (1-tap notification)** for safety, set **Default Country** (`IN`), daily caps (`50` user / `100` device), and **Min Gap** (`10s`), then click **Save Click-to-Call Policy**.
4. Go to **Team** (`/team`) and click the **Make Calls** column on any non-admin counselors who are allowed to trigger remote dialing.

---

## 4. Connect Your Android Phone App

1. Open your Android app and sign in via `POST /api/mobile/auth/login` (or pair a phone under **Settings → Android Call Sync → Registered Android Phones** and paste the one-time `deviceToken`).
2. Allow **Phone** (`CALL_PHONE` / `READ_PHONE_STATE`) and **Notifications** (`POST_NOTIFICATIONS`) permissions.
3. **Disable Battery Optimization** for the app (`Settings → Apps → <Your App> → Battery → Unrestricted`) so Android does not delay high-priority FCM wakeups in Doze mode.

---

## 5. Exact Phone API Contract (Stibe CRM Endpoints)

All phone endpoints below require `Authorization: Device <deviceToken>` (except `/api/mobile/auth/login` which exchanges CRM email/password for a `deviceToken`):

| Endpoint | Purpose |
| :--- | :--- |
| `POST /api/mobile/auth/login` | Exchange `{ email, password, deviceName? }` for `{ deviceToken, device }` |
| `PUT /api/mobile/fcm-token` | Body `{ token }` → registers FCM token & sets `dial_capable = true` → `{ registered: true }` |
| `GET /api/mobile/me` | Returns `{ id, name, tenantId, userId, capabilities: { dial, callRequestId }, serverTime }` |
| `GET /api/mobile/commands/pending` | Fallback poll: returns unexpired `sent` dial commands for this device |
| `GET /api/mobile/commands/:id` | Returns `{ id, number, contactName?, note?, requestedBy: { name }, expiresAt, status, policy }` |
| `POST /api/mobile/commands/:id/ack` | Body `{ state: "delivered"\|"dialing"\|"declined"\|"failed"\|"expired", reason? }` |
| `POST /api/mobile/sync/init` | Syncs SIM call audio/metadata and links matching `callRequestId` (`call_command_id`) |
| `POST /api/v1/crm/calls/upload-url` | Requests short-lived Cloudflare R2 `PUT` presigned URL for `.m4a`/`.mp3` audio |
| `POST /api/v1/crm/calls/mobile-ingest` | Syncs SIM call metadata + transcript/translation (`call_request_id` optional) |
