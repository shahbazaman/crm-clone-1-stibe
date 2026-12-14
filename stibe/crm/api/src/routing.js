import { q, one, rows, getSetting, logActivity } from "./util.js";

/** Match an inbound/new lead against campaign/source rules or fair round-robin and assign owner. */
export async function routeLeadToCounselor(tid, lead) {
  if (!lead || lead.assigned_to) return null;

  const rules = await rows(
    `SELECT m.*, u.full_name
     FROM agent_source_mappings m
     JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = $1 AND m.is_active = true AND u.is_active = true
     ORDER BY m.priority ASC, m.created_at ASC`,
    [tid]
  );

  let chosen = null;
  let via = "rule";

  for (const r of rules) {
    const matchCampaign = !r.campaign || (lead.campaign && lead.campaign.toLowerCase() === r.campaign.toLowerCase());
    const matchAdSet = !r.ad_set || (lead.ad_set && lead.ad_set.toLowerCase() === r.ad_set.toLowerCase());
    const matchForm = !r.form_name || (lead.form_name && lead.form_name.toLowerCase() === r.form_name.toLowerCase());
    const matchSource = !r.source || (lead.source && lead.source.toLowerCase() === r.source.toLowerCase());
    if (matchCampaign && matchAdSet && matchForm && matchSource) {
      chosen = { id: r.user_id, full_name: r.full_name };
      break;
    }
  }

  if (!chosen) {
    const cfg = await getSetting(tid, "lead_routing", { auto_round_robin: false, roles: ["agent", "manager"] });
    if (!cfg.auto_round_robin) return null;
    const roles = Array.isArray(cfg.roles) && cfg.roles.length ? cfg.roles : ["agent", "manager"];
    const pool = await rows(
      "SELECT id, full_name FROM users WHERE tenant_id=$1 AND is_active=true AND role=ANY($2::text[]) ORDER BY created_at ASC, id ASC",
      [tid, roles]
    );
    if (!pool.length) return null;
    const state = await one("SELECT last_user_id FROM routing_rr_state WHERE tenant_id=$1", [tid]);
    const prevIdx = state?.last_user_id ? pool.findIndex((u) => u.id === state.last_user_id) : -1;
    chosen = pool[(prevIdx + 1) % pool.length];
    via = "round_robin";
    await q(
      "INSERT INTO routing_rr_state(tenant_id, last_user_id, updated_at) VALUES($1,$2,now()) ON CONFLICT (tenant_id) DO UPDATE SET last_user_id=$2, updated_at=now()",
      [tid, chosen.id]
    );
  }

  await q("UPDATE leads SET assigned_to=$1, updated_at=now() WHERE id=$2 AND tenant_id=$3 AND assigned_to IS NULL", [
    chosen.id,
    lead.id,
    tid,
  ]);
  await logActivity(tid, lead.id, chosen.id, "assigned", `Auto-assigned via ${via} to ${chosen.full_name}`);
  await q(
    "INSERT INTO notifications(tenant_id, user_id, title, body, link) VALUES($1,$2,$3,$4,$5)",
    [tid, chosen.id, `New lead assigned: ${lead.name || lead.phone}`, `Assigned via ${via} (${lead.source || "manual"})`, `/leads?open=${lead.id}`]
  ).catch(() => {});

  return { userId: chosen.id, fullName: chosen.full_name, via };
}
