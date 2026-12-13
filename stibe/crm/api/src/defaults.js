// Default pipeline template applied to every new tenant (editable per tenant in Settings → Pipeline Stages).
export const DEFAULT_STAGES = [
  { slug: "new_inquiry", label: "New Inquiry", color: "#3b82f6" }, { slug: "contact", label: "Contact", color: "#6366f1" }, { slug: "connected", label: "Connected", color: "#10b981" },
  { slug: "not_connected", label: "Not Connected", color: "#f59e0b" }, { slug: "junk", label: "Junk", color: "#71717a", lost: true }, { slug: "demo_cancelled", label: "Demo Cancelled", color: "#ef4444", lost: true },
  { slug: "missed_call", label: "Missed Call", color: "#f97316" }, { slug: "followup", label: "Followup", color: "#a5513f" }, { slug: "interested", label: "Interested", color: "#22c55e" },
  { slug: "demo_registered", label: "Demo Registered", color: "#8b5cf6" }, { slug: "demo_scheduled", label: "Demo Scheduled", color: "#a855f7" }, { slug: "demo_success", label: "Demo Success", color: "#14b8a6" },
  { slug: "not_interested", label: "Not Interested", color: "#a1a1aa", lost: true }, { slug: "closed", label: "Closed", color: "#16a34a", won: true }, { slug: "offline", label: "Offline", color: "#52525b" },
  { slug: "hiring", label: "Hiring", color: "#0ea5e9" }, { slug: "not_qualified", label: "Not Qualified", color: "#dc2626", lost: true } ];
