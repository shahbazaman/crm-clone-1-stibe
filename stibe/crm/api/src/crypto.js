import crypto from "crypto";

const WEAK_SECRETS = new Set([
  "",
  "dev-secret-change-me",
  "change-me-in-production",
  "change-me-long-random",
  "replace-with-64-char-random-hex",
  "replace-with-another-64-char-random-hex",
]);

export function assertEncryptionKey() {
  const raw = (process.env.ENCRYPTION_KEY || "").trim();
  if (process.env.NODE_ENV === "production") {
    if (!raw || WEAK_SECRETS.has(raw) || raw.length < 16) {
      throw new Error("ENCRYPTION_KEY must be set to a strong secret (16+ chars) in production");
    }
  }
  return raw || "change-me-in-production";
}

function key() {
  return crypto.createHash("sha256").update(assertEncryptionKey()).digest();
}

export function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

export function decrypt(s) {
  if (!s) return {};
  if (typeof s === "string" && s.startsWith("enc:v1:")) {
    const parts = s.split(":");
    if (parts.length !== 5) throw new Error("Malformed encrypted payload");
    const iv = Buffer.from(parts[2], "base64");
    const tag = Buffer.from(parts[3], "base64");
    const body = Buffer.from(parts[4], "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8"));
  }
  // Legacy bare base64 format: [12-byte iv][16-byte tag][ciphertext]
  const buf = Buffer.from(s, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8"));
}
