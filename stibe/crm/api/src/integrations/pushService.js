import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging as getFirebaseMessaging } from "firebase-admin/messaging";

let app = null;

export function getPushMode() {
  const mode = (process.env.PUSH_MODE || (process.env.NODE_ENV === "production" ? "fcm" : "mock")).toLowerCase();
  if (mode === "mock" && process.env.NODE_ENV === "production") {
    throw Object.assign(new Error("PUSH_MODE=mock is not allowed in production"), { status: 500 });
  }
  return mode;
}

export function validatePushEnv() {
  const enabled = process.env.CLICK_TO_CALL_ENABLED === "true";
  const mode = getPushMode();
  if (enabled && mode === "fcm") {
    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON || !process.env.FIREBASE_PROJECT_ID) {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON and FIREBASE_PROJECT_ID are required when CLICK_TO_CALL_ENABLED=true and PUSH_MODE=fcm");
    }
  }
}

export function parseFirebaseServiceAccount(raw) {
  let credObj;
  try {
    credObj = JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Invalid Firebase service account configuration"), { status: 500 });
  }
  if (credObj && typeof credObj.private_key === "string" && credObj.private_key.includes("\\n")) {
    credObj.private_key = credObj.private_key.replace(/\\n/g, "\n");
  }
  return credObj;
}

function getMessaging() {
  if (!app) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const projectId = process.env.FIREBASE_PROJECT_ID;
    if (!raw || !projectId) {
      throw Object.assign(new Error("Push service is not configured on the server"), { status: 503 });
    }
    const credObj = parseFirebaseServiceAccount(raw);
    const apps = getApps();
    app = apps.length
      ? apps[0]
      : initializeApp({
          credential: cert(credObj),
          projectId,
        });
  }
  return getFirebaseMessaging(app);
}

function isUnregisteredError(err) {
  const code = err?.code || err?.errorInfo?.code || "";
  if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") {
    return true;
  }
  const msg = String(err?.message || "");
  return msg.includes("UNREGISTERED") || msg.includes("NOT_FOUND");
}

function isTransientError(err) {
  const code = err?.code || err?.errorInfo?.code || "";
  return [
    "messaging/internal-error",
    "messaging/server-unavailable",
    "messaging/unknown-error",
    "ECONNRESET",
    "ETIMEDOUT",
  ].includes(code);
}

export function buildDialPushMessage({ commandId, fcmToken }) {
  return {
    token: fcmToken,
    data: {
      type: "dial",
      commandId: String(commandId),
    },
    android: {
      priority: "high",
      ttl: 60_000,
    },
  };
}

/**
 * Send a data-only high-priority FCM push containing ONLY { type: "dial", commandId }.
 * Never sends phone numbers or sensitive metadata through FCM.
 */
export async function sendDialPush({ commandId, fcmToken }) {
  const mode = getPushMode();
  if (mode === "mock") {
    return { ok: true, messageId: `mock_${commandId}`, mode: "mock" };
  }

  if (!fcmToken) {
    return { ok: false, unregistered: true, reason: "Phone not reachable" };
  }

  const message = buildDialPushMessage({ commandId, fcmToken });

  const messaging = getMessaging();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const messageId = await messaging.send(message);
      return { ok: true, messageId, mode: "fcm" };
    } catch (err) {
      if (isUnregisteredError(err)) {
        return { ok: false, unregistered: true, reason: "Phone not reachable" };
      }
      if (attempt === 0 && isTransientError(err)) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      console.error("[pushService] dial push failed:", err?.code || "error");
      return { ok: false, unregistered: false, reason: "Phone push delivery failed" };
    }
  }

  return { ok: false, unregistered: false, reason: "Phone push delivery failed" };
}
