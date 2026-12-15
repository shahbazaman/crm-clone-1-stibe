import { z } from "zod";
import { parsePhoneNumberFromString } from "libphonenumber-js";

export const DEFAULT_EMERGENCY_NUMBERS = ["112", "100", "101", "102", "108", "911", "999", "000"];

export const DEFAULT_DIAL_POLICY = {
  enabled: false,
  mode: "ask",
  default_country: "IN",
  allowed_countries: [],
  blocked_prefixes: [],
  emergency_numbers: DEFAULT_EMERGENCY_NUMBERS,
  max_per_day_user: 50,
  max_per_day_device: 100,
  min_gap_seconds: 10,
  require_known_number: false,
  recording_match_window_min: 30,
};

export const DialPolicySchema = z.strictObject({
  enabled: z.boolean().optional(),
  mode: z.enum(["ask", "auto"]).optional(),
  default_country: z.string().regex(/^[A-Z]{2}$/).optional(),
  allowed_countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(100).optional(),
  blocked_prefixes: z.array(z.string().min(1).max(15)).max(100).optional(),
  emergency_numbers: z.array(z.string().min(2).max(10)).max(50).optional(),
  max_per_day_user: z.number().int().min(1).max(2000).optional(),
  max_per_day_device: z.number().int().min(1).max(5000).optional(),
  min_gap_seconds: z.number().int().min(0).max(3600).optional(),
  require_known_number: z.boolean().optional(),
  recording_match_window_min: z.number().int().min(1).max(240).optional(),
});

export const DialRequestSchema = z.strictObject({
  deviceId: z.string().uuid(),
  number: z.string().trim().min(3).max(32),
  contactName: z.string().trim().max(120).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
  leadId: z.string().uuid().optional().nullable(),
  requestId: z.string().trim().min(8).max(128),
});

export const AckSchema = z.strictObject({
  state: z.enum(["delivered", "dialing", "declined", "failed", "expired"]),
  reason: z.string().trim().max(300).optional().nullable(),
});

export const FcmTokenSchema = z.strictObject({
  token: z.string().trim().min(10).max(4096),
  simNumber: z.string().trim().max(32).optional().nullable(),
});

export const DeviceCreateSchema = z.strictObject({
  name: z.string().trim().min(2).max(80),
  simNumber: z.string().trim().max(32).optional().nullable(),
});

export const MobileSyncInitSchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
    const o = { ...raw };
    if (o.phone === undefined && o.number !== undefined) o.phone = o.number;
    if (o.lead_id === undefined && o.leadId !== undefined) o.lead_id = o.leadId;
    if (o.duration_sec === undefined && o.durationSec !== undefined) o.duration_sec = o.durationSec;
    if (o.started_at === undefined && o.startedAt !== undefined) o.started_at = o.startedAt;
    if (o.recording_key === undefined && o.recordingKey !== undefined) o.recording_key = o.recordingKey;
    if (o.recording_url === undefined && o.recordingUrl !== undefined) o.recording_url = o.recordingUrl;
    if (o.translated_text === undefined && o.translatedText !== undefined) o.translated_text = o.translatedText;
    if (o.callRequestId === undefined && o.call_request_id !== undefined) o.callRequestId = o.call_request_id;
    return o;
  },
  z
    .object({
      phone: z.string().trim().min(3).max(32).optional().nullable(),
      lead_id: z.string().uuid().optional().nullable(),
      name: z.string().trim().max(120).optional().nullable(),
      direction: z.preprocess((v) => {
        if (typeof v !== "string" || !v.trim()) return undefined;
        const s = v.trim().toLowerCase();
        if (s === "outgoing" || s === "out" || s === "outbound") return "outbound";
        if (s === "incoming" || s === "in" || s === "inbound" || s === "missed" || s === "rejected") return "inbound";
        if (s === "unknown" || s === "none") return undefined;
        return s;
      }, z.enum(["inbound", "outbound"]).optional().nullable()),
      outcome: z.preprocess((v) => {
        if (typeof v !== "string" || !v.trim()) return undefined;
        const s = v.trim().toLowerCase();
        if (s === "answered" || s === "completed") return "connected";
        return s;
      }, z.string().trim().max(40).optional().nullable()),
      duration_sec: z.preprocess(
        (v) => (v === null || v === undefined || v === "" ? undefined : Math.round(Number(v))),
        z.number().int().min(0).max(86400).optional().nullable()
      ),
      started_at: z.preprocess((v) => {
        if (v === null || v === undefined || v === "") return undefined;
        if (typeof v === "number" && Number.isFinite(v)) {
          const ms = v > 1e12 ? v : v * 1000;
          return new Date(ms).toISOString();
        }
        if (typeof v === "string") {
          const t = v.trim();
          if (/^\d{10,13}$/.test(t)) {
            const num = Number(t);
            return new Date(num > 1e12 ? num : num * 1000).toISOString();
          }
          return t;
        }
        return v;
      }, z.string().refine((s) => Number.isFinite(Date.parse(s)), "Invalid timestamp").optional().nullable()),
      recording_key: z.string().trim().max(500).optional().nullable(),
      recording_url: z.string().trim().max(1000).optional().nullable(),
      transcript: z.string().max(100000).optional().nullable(),
      translated_text: z.string().max(100000).optional().nullable(),
      notes: z.string().max(2000).optional().nullable(),
      callRequestId: z.string().trim().max(128).optional().nullable(),
    })
    .strip()
);

export function maskPhone(num = "") {
  const s = String(num || "").trim();
  if (s.length <= 4) return "****";
  return "*".repeat(Math.max(4, s.length - 4)) + s.slice(-4);
}

export function canMakeCalls(userRow) {
  if (!userRow) return false;
  if (["admin", "sub_admin"].includes(userRow.role)) return true;
  return Boolean(userRow.privileges && userRow.privileges.make_calls === true);
}

export function validateAndNormalizeDialNumber(rawInput, policy = DEFAULT_DIAL_POLICY) {
  const raw = String(rawInput || "").trim();
  if (!raw) throw Object.assign(new Error("Phone number is required"), { status: 400 });

  // Block USSD/MMI codes like *123#, *#06#, etc.
  if (/[*#]/.test(raw)) {
    throw Object.assign(new Error("USSD and MMI codes are not allowed"), { status: 400 });
  }

  const digitsOnly = raw.replace(/\D/g, "");
  const emergencyList = new Set([...(DEFAULT_EMERGENCY_NUMBERS), ...(policy.emergency_numbers || [])]);
  if (emergencyList.has(digitsOnly) || emergencyList.has(raw)) {
    throw Object.assign(new Error("Emergency numbers cannot be dialed from CRM"), { status: 400 });
  }

  const parsed = parsePhoneNumberFromString(raw, policy.default_country || "IN");
  if (!parsed || !parsed.isValid()) {
    throw Object.assign(new Error("Invalid phone number (must be a valid phone number)"), { status: 400 });
  }

  const e164 = parsed.number;
  const national = parsed.nationalNumber || "";
  if (emergencyList.has(national)) {
    throw Object.assign(new Error("Emergency numbers cannot be dialed from CRM"), { status: 400 });
  }

  const allowed = Array.isArray(policy.allowed_countries) ? policy.allowed_countries : [];
  if (allowed.length > 0 && (!parsed.country || !allowed.includes(parsed.country))) {
    throw Object.assign(new Error(`Calling to country ${parsed.country || "unknown"} is not allowed by workspace policy`), { status: 403 });
  }

  const blocked = Array.isArray(policy.blocked_prefixes) ? policy.blocked_prefixes : [];
  for (const pref of blocked) {
    const cleanPref = String(pref || "").trim();
    if (cleanPref && (e164.startsWith(cleanPref) || national.startsWith(cleanPref))) {
      throw Object.assign(new Error("Calls to this number prefix are blocked by workspace policy"), { status: 403 });
    }
  }

  return { e164, country: parsed.country || null };
}
