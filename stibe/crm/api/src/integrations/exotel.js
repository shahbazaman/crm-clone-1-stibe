import { getIntegration } from "../util.js";
export async function clickToCall(tid, { agentPhone, leadPhone }) {
  const c = await getIntegration(tid, "exotel"); if (!c.sid || !c.api_key || !c.api_token) throw Object.assign(new Error("Exotel is not configured (Settings → Integrations)"), { status: 412 });
  const host = c.subdomain || "api.in.exotel.com"; const body = new URLSearchParams({ From: agentPhone, To: leadPhone, CallerId: c.exophone, Record: "true", StatusCallback: `${process.env.PUBLIC_API_URL || ""}/api/webhooks/exotel/${tid}` });
  const r = await fetch(`https://${host}/v1/Accounts/${c.sid}/Calls/connect.json`, { method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${c.api_key}:${c.api_token}`).toString("base64") }, body });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j?.RestException?.Message || "Exotel error " + r.status), { status: 502 }); return j.Call || j;
}
export const mapOutcome = (s = "") => ({ completed: "connected", "no-answer": "no answer", busy: "busy", failed: "failed", canceled: "failed" }[s.toLowerCase()] || s.toLowerCase());
export const countryGroup = (n = "") => (/^\+?91|^0?[6-9]\d{9}$/.test(n.replace(/\s/g, "")) ? "domestic" : /^\+?(971|966|974|968|965|973)/.test(n) ? "gcc" : "international");
