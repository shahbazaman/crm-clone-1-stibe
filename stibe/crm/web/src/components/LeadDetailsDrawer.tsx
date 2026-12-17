"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  ArrowRightLeft,
  Bell,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  FileText,
  Headphones,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  PhoneCall,
  Pin,
  Plus,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import AudioPlayer from "@/components/AudioPlayer";
import CallButton from "@/components/CallButton";
import CallTranscriptModal from "@/components/CallTranscriptModal";
import { SOURCE_LABEL, ago, api, dur, fdate, useApi } from "@/lib/api";
import { playSound } from "@/lib/sound";

const AVATAR_PALETTE = [
  "#15803d",
  "#b45309",
  "#1d4ed8",
  "#7B392D",
  "#0f766e",
  "#6d28d9",
];

function initials(name?: string | null) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "NA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function avatarColor(name?: string | null) {
  const s = String(name || "L");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

function shortDate(d?: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function shortDateTime(d?: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function shortMonthDay(d?: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function defaultDueInput() {
  const dt = new Date(Date.now() + 2 * 3600e3);
  dt.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export interface LeadDetailsDrawerProps {
  lead: any;
  stages: any[];
  team: any[];
  onClose: () => void;
  onRefresh: () => Promise<void> | void;
  onNotify?: (msg: string) => void;
  onError?: (err: string) => void;
}

export default function LeadDetailsDrawer({
  lead: leadProp,
  stages,
  team,
  onClose,
  onRefresh,
  onNotify,
  onError,
}: LeadDetailsDrawerProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"activity" | "details" | "notes" | "recordings">("activity");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [taskFilterOpen, setTaskFilterOpen] = useState(false);
  const [taskFilter, setTaskFilter] = useState<"pending" | "all" | "completed" | "overdue">("pending");
  const [assignOpen, setAssignOpen] = useState(false);
  const [taskForm, setTaskForm] = useState({
    title: "",
    type: "followup",
    due_at: defaultDueInput(),
    assigned_to: "",
  });
  const [tagInputOpen, setTagInputOpen] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [optPatch, setOptPatch] = useState<Record<string, any>>({});
  const [localErr, setLocalErr] = useState("");
  const [callMenuOpen, setCallMenuOpen] = useState(false);
  const [rtcActive, setRtcActive] = useState(false);
  const [rtcSec, setRtcSec] = useState(0);
  const [simLogOpen, setSimLogOpen] = useState(false);
  const [callLogForm, setCallLogForm] = useState({ outcome: "connected", duration_sec: "0", notes: "" });
  const [viewCall, setViewCall] = useState<any>(null);
  const methods = useApi<any>("/calls/methods");

  useEffect(() => {
    if (!rtcActive) {
      setRtcSec(0);
      return;
    }
    const id = setInterval(() => setRtcSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [rtcActive]);

  const lead = leadProp ? { ...leadProp, ...optPatch } : null;

  useEffect(() => {
    setOptPatch({});
  }, [leadProp?.id, leadProp?.updated_at]);

  useEffect(() => {
    setCallMenuOpen(false);
    setRtcActive(false);
    setSimLogOpen(false);
    setEditing(false);
    setEditForm({
      name: leadProp?.name || "",
      phone: leadProp?.phone || "",
      email: leadProp?.email || "",
      city: leadProp?.city || "",
      board: leadProp?.board || "",
      class_grade: leadProp?.class_grade || "",
      course_program: leadProp?.course_program || "",
      company: leadProp?.company || "",
      category: leadProp?.category || "",
      sub_category: leadProp?.sub_category || "",
      campaign: leadProp?.campaign || "",
    });
    setTaskForm((f) => ({ ...f, assigned_to: leadProp?.assigned_to || "" }));
    setAssignOpen(false);
    setTagInputOpen(false);
    setLocalErr("");
  }, [leadProp?.id]);

  if (!lead) return null;

  const stageObj = stages.find((s) => s.slug === lead.stage);
  const stageLabel = stageObj?.label || lead.stage;
  const tags: string[] = Array.isArray(lead.tags) ? lead.tags : [];
  const activities: any[] = Array.isArray(lead.activities) ? lead.activities : [];
  const notes: any[] = Array.isArray(lead.notes) ? lead.notes : [];
  const calls: any[] = Array.isArray(lead.calls) ? lead.calls : [];
  const tasks: any[] = Array.isArray(lead.tasks) ? lead.tasks : [];
  const recordedCalls = calls.filter((c) => c.has_recording);

  const runAction = async (fn: () => Promise<any>, sound: "save" | "delete" | "toggle" | "click" = "save", okMsg = "") => {
    setLocalErr("");
    setBusy(true);
    try {
      await fn();
      playSound(sound);
      if (okMsg && onNotify) onNotify(okMsg);
      await onRefresh();
    } catch (e: any) {
      const msg = e?.message || "Action failed";
      setLocalErr(msg);
      if (onError) onError(msg);
    } finally {
      setBusy(false);
    }
  };

  const patchLead = async (body: Record<string, any>, sound: "save" | "delete" | "toggle" | "click" = "save", okMsg = "") => {
    const prevOpt = optPatch;
    setOptPatch((cur) => ({ ...cur, ...body }));
    try {
      await runAction(() => api("/leads/" + lead.id, { method: "PATCH", body }), sound, okMsg);
    } catch {
      setOptPatch(prevOpt);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    await patchLead(editForm, "save", "Lead updated");
    setEditing(false);
  };

  const handleAddTag = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = tagInput.trim();
    if (!cleaned) return;
    if (tags.includes(cleaned)) {
      setTagInput("");
      setTagInputOpen(false);
      return;
    }
    await patchLead({ tags: [...tags, cleaned] }, "save");
    setTagInput("");
    setTagInputOpen(false);
  };

  const handleRemoveTag = (tag: string) =>
    patchLead({ tags: tags.filter((t) => t !== tag) }, "delete");

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskForm.title.trim()) {
      setLocalErr("Task title is required");
      return;
    }
    await runAction(async () => {
      await api("/reminders", {
        method: "POST",
        body: {
          title: taskForm.title.trim(),
          type: taskForm.type,
          due_at: new Date(taskForm.due_at).toISOString(),
          lead_id: lead.id,
          assigned_to: taskForm.assigned_to || null,
        },
      });
      setTaskForm({
        title: "",
        type: "followup",
        due_at: defaultDueInput(),
        assigned_to: lead.assigned_to || "",
      });
      setAssignOpen(false);
    }, "save", "Task assigned");
  };

  const now = Date.now();
  const filteredTasks = tasks.filter((t) => {
    if (taskFilter === "all") return true;
    if (taskFilter === "pending") return t.status === "pending";
    if (taskFilter === "completed") return t.status === "completed";
    if (taskFilter === "overdue") return t.status === "pending" && new Date(t.due_at).getTime() < now;
    return true;
  });

  const latestActivity = activities[0];
  const lastActionTitle = latestActivity?.title || latestActivity?.type || "Created";
  const lastActionAt = latestActivity?.created_at || lead.last_activity_at || lead.created_at;

  const activityIcon = (type: string) => {
    switch (type) {
      case "call":
        return <Phone size={14} />;
      case "whatsapp":
        return <MessageSquare size={14} />;
      case "note":
        return <Pin size={14} />;
      case "reminder":
      case "task":
        return <Calendar size={14} />;
      case "stage_change":
        return <ArrowRightLeft size={14} />;
      default:
        return <Activity size={14} />;
    }
  };

  const tabItems = [
    { id: "activity" as const, label: "Activity", count: activities.length, icon: Activity },
    { id: "details" as const, label: "Details", count: null, icon: FileText },
    { id: "notes" as const, label: "Notes", count: notes.length, icon: Pin },
    { id: "recordings" as const, label: "Recordings", count: recordedCalls.length, icon: PhoneCall },
  ];

  const detailEntries = Object.entries({
    Email: lead.email,
    Phone: lead.phone,
    Source: SOURCE_LABEL[lead.source] || lead.source,
    Department: lead.category,
    "Sub-category": lead.sub_category,
    Campaign: lead.campaign,
    "Ad set": lead.ad_set,
    Priority: lead.priority ? String(lead.priority).replace(/^./, (c) => c.toUpperCase()) : null,
    Board: lead.board,
    Class: lead.class_grade,
    Course: lead.course_program,
    City: lead.city,
    State: lead.state,
    Company: lead.company,
    ...(lead.custom_fields && typeof lead.custom_fields === "object" ? lead.custom_fields : {}),
  }).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "");

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
      onClick={() => {
        playSound("click");
        onClose();
      }}
    >
      <aside
        className="animate-dialog flex h-full w-full max-w-[495px] flex-col border-l border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        aria-label="Lead Details"
      >
        {/* Sticky Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-[17px] font-bold tracking-tight text-foreground">Lead Details</h2>
          <button
            type="button"
            onClick={() => {
              playSound("click");
              onClose();
            }}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted transition hover:bg-subtle hover:text-foreground"
            aria-label="Close Lead Details"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {localErr && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              {localErr}
            </div>
          )}

          {/* Identity Header */}
          {!editing ? (
            <div className="flex items-center gap-3.5">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-xs"
                style={{ backgroundColor: avatarColor(lead.name) }}
              >
                {initials(lead.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-[17px] font-bold leading-snug text-foreground">
                    {lead.name || "NO NAME"}
                  </h3>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                      (lead.score ?? 0) >= 70
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                        : (lead.score ?? 0) >= 40
                        ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                        : "bg-subtle text-muted"
                    }`}
                    title="Lead Engagement Score (0–100)"
                  >
                    Score {lead.score ?? 0}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playSound("click");
                      setEditing(true);
                    }}
                    className="shrink-0 cursor-pointer rounded-md p-1 text-muted transition hover:bg-subtle hover:text-foreground"
                    title="Edit lead info"
                    aria-label="Edit lead info"
                  >
                    <Pencil size={13} />
                  </button>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted">
                  {[lead.phone, lead.email].filter(Boolean).join(" · ") || "No contact info"}
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveEdit} className="space-y-2.5 rounded-2xl border border-border bg-subtle/40 p-3.5">
              <div className="grid grid-cols-2 gap-2">
                <input
                  className="input col-span-2 text-xs"
                  placeholder="Full name"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Phone"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Board"
                  value={editForm.board}
                  onChange={(e) => setEditForm({ ...editForm, board: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Class / Grade"
                  value={editForm.class_grade}
                  onChange={(e) => setEditForm({ ...editForm, class_grade: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="City"
                  value={editForm.city}
                  onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Course / Program"
                  value={editForm.course_program}
                  onChange={(e) => setEditForm({ ...editForm, course_program: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Department / Category"
                  value={editForm.category || ""}
                  onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Sub-category"
                  value={editForm.sub_category || ""}
                  onChange={(e) => setEditForm({ ...editForm, sub_category: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Campaign"
                  value={editForm.campaign || ""}
                  onChange={(e) => setEditForm({ ...editForm, campaign: e.target.value })}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-lg border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-foreground px-3 py-1 text-xs font-semibold text-card hover:opacity-90"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {/* Call / Email / WhatsApp Action Buttons */}
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  playSound("click");
                  if (!lead.phone) {
                    setLocalErr("No phone number saved for this lead.");
                    return;
                  }
                  const isMobileDialer =
                    typeof window !== "undefined" &&
                    (window.matchMedia("(max-width: 767px)").matches ||
                      window.matchMedia("(pointer: coarse)").matches ||
                      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || ""));
                  if (isMobileDialer) {
                    setCallMenuOpen(true);
                    setSimLogOpen(true);
                    window.location.href = `tel:${lead.phone}`;
                    return;
                  }
                  setCallMenuOpen((v) => !v);
                }}
                className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold shadow-2xs transition ${
                  callMenuOpen
                    ? "border-blue-500 bg-blue-50/60 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
                    : "border-border bg-card text-foreground hover:bg-subtle"
                }`}
              >
                <Phone size={14} className="text-blue-600 dark:text-blue-400" />
                <span>Call</span>
                <ChevronDown size={12} className={`transition-transform ${callMenuOpen ? "rotate-180" : ""}`} />
              </button>

              <button
                type="button"
                onClick={() => {
                  playSound("click");
                  if (!lead.email) {
                    setLocalErr("No email address saved for this lead.");
                    return;
                  }
                  window.location.href = `mailto:${lead.email}`;
                }}
                className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-[13px] font-semibold text-foreground shadow-2xs transition hover:bg-subtle"
              >
                <Mail size={14} className="text-amber-500" />
                <span>Email</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playSound("click");
                  const dest = lead.phone ? `/messages?to=${encodeURIComponent(lead.phone)}` : "/messages";
                  router.push(dest);
                }}
                className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50/40 px-3 py-2 text-[13px] font-semibold text-emerald-600 shadow-2xs transition hover:bg-emerald-50 dark:border-emerald-700/60 dark:bg-emerald-950/20 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
              >
                <MessageSquare size={14} />
                <span>WhatsApp</span>
              </button>
            </div>

            {callMenuOpen && (
              <div className="rounded-2xl border border-border bg-subtle/40 p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between text-[11px] font-semibold text-muted">
                  <span>Dial Lead on Android / Browser ({lead.phone})</span>
                  <button type="button" onClick={() => setCallMenuOpen(false)} className="text-muted hover:text-foreground">
                    <X size={13} />
                  </button>
                </div>

                {/* Primary: Android Push-to-Dial (website -> FCM -> registered Android phone) */}
                <CallButton number={lead.phone} name={lead.name} leadId={lead.id} knownLead />

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {/* Direct tel: Dialer / SIM Log */}
                  <a
                    href={`tel:${lead.phone}`}
                    onClick={() => {
                      playSound("click");
                      setSimLogOpen(true);
                    }}
                    className="flex items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-left font-medium transition hover:bg-subtle"
                  >
                    <Smartphone size={14} className="shrink-0 text-emerald-600" />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-foreground">Direct tel:</div>
                      <div className="text-[10px] text-muted">Open dialer / log SIM</div>
                    </div>
                  </a>

                  {/* Optional: Exotel */}
                  <button
                    type="button"
                    disabled={busy || !methods.data?.exotel?.enabled}
                    onClick={() =>
                      runAction(
                        async () => {
                          await api("/calls/click-to-call", { method: "POST", body: { lead_id: lead.id } });
                          setCallMenuOpen(false);
                        },
                        "click",
                        "Exotel calling… your phone will ring first."
                      )
                    }
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-left font-medium transition hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <PhoneCall size={14} className="shrink-0 text-blue-600" />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-foreground">Exotel Cloud</div>
                      <div className="text-[10px] text-muted">
                        {methods.data?.exotel?.enabled ? "Ready · Click-to-call" : "Optional / Off"}
                      </div>
                    </div>
                  </button>

                  {/* Optional: Browser WebRTC */}
                  <button
                    type="button"
                    disabled={busy || !methods.data?.webrtc?.enabled}
                    onClick={() =>
                      runAction(async () => {
                        await api("/calls/webrtc-token", { method: "POST", body: { lead_id: lead.id } });
                        setRtcActive(true);
                      }, "click")
                    }
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-left font-medium transition hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Headphones size={14} className="shrink-0 text-violet-600" />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-foreground">Browser WebRTC</div>
                      <div className="text-[10px] text-muted">
                        {methods.data?.webrtc?.enabled ? "Headset · Mic ready" : "Optional / Off"}
                      </div>
                    </div>
                  </button>
                </div>

                {(rtcActive || simLogOpen) && (
                  <div className="rounded-xl border border-border bg-card p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-foreground">
                        {rtcActive ? `WebRTC Call Active · ${dur(rtcSec)}` : "Log Phone / Android SIM Call"}
                      </span>
                      {rtcActive && <span className="live-pulse h-2 w-2 rounded-full bg-emerald-500" />}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        className="input h-8 text-xs"
                        value={callLogForm.outcome}
                        onChange={(e) => setCallLogForm({ ...callLogForm, outcome: e.target.value })}
                      >
                        {["connected", "no answer", "busy", "failed"].map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        className="input h-8 text-xs"
                        placeholder="Duration (sec)"
                        value={rtcActive ? String(rtcSec) : callLogForm.duration_sec}
                        onChange={(e) => setCallLogForm({ ...callLogForm, duration_sec: e.target.value })}
                        readOnly={rtcActive}
                      />
                    </div>
                    <input
                      className="input h-8 text-xs"
                      placeholder="Call summary / notes (optional)"
                      value={callLogForm.notes}
                      onChange={(e) => setCallLogForm({ ...callLogForm, notes: e.target.value })}
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRtcActive(false);
                          setSimLogOpen(false);
                        }}
                        className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted hover:text-foreground"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            async () => {
                              await api(rtcActive ? "/calls/webrtc-log" : "/calls/mobile-ingest", {
                                method: "POST",
                                body: {
                                  lead_id: lead.id,
                                  phone: lead.phone,
                                  direction: "outbound",
                                  outcome: callLogForm.outcome,
                                  duration_sec: rtcActive ? rtcSec : Number(callLogForm.duration_sec) || 0,
                                  notes: callLogForm.notes || null,
                                },
                              });
                              setRtcActive(false);
                              setSimLogOpen(false);
                              setCallMenuOpen(false);
                              setCallLogForm({ outcome: "connected", duration_sec: "0", notes: "" });
                            },
                            "save",
                            "Call logged"
                          )
                        }
                        className="rounded-lg bg-foreground px-2.5 py-1 text-xs font-semibold text-card"
                      >
                        {rtcActive ? "End & Save Call" : "Save Call Log"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Stage Selector Pills */}
          <div>
            <div className="mb-2 text-xs font-medium text-muted">Stage</div>
            <div className="flex flex-wrap gap-1.5">
              {stages.map((s) => {
                const active = s.slug === lead.stage;
                return (
                  <button
                    key={s.slug}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (!active) patchLead({ stage: s.slug }, "toggle");
                    }}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition ${
                      active
                        ? "border-blue-600 bg-blue-600 font-semibold text-white ring-2 ring-blue-500/25 shadow-xs"
                        : "border-border bg-card font-medium text-foreground hover:bg-subtle"
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Priority & Assigned To */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Priority</label>
              <div className="relative">
                <select
                  className="input h-9 w-full appearance-none pr-8 text-[13px] font-medium"
                  value={lead.priority || "medium"}
                  disabled={busy}
                  onChange={(e) => patchLead({ priority: e.target.value }, "toggle")}
                >
                  {[
                    ["low", "Low"],
                    ["medium", "Medium"],
                    ["high", "High"],
                    ["urgent", "Urgent"],
                  ].map(([val, lbl]) => (
                    <option key={val} value={val}>
                      {lbl}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={14}
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Assigned To</label>
              <div className="relative">
                <select
                  className={`input h-9 w-full appearance-none text-[13px] font-medium ${lead.assigned_to ? "pr-13" : "pr-8"}`}
                  value={lead.assigned_to || ""}
                  disabled={busy}
                  onChange={(e) => patchLead({ assigned_to: e.target.value || null }, "toggle")}
                >
                  <option value="">Unassigned</option>
                  {team.map((u: any) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name}
                    </option>
                  ))}
                </select>
                {lead.assigned_to && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => patchLead({ assigned_to: null }, "toggle")}
                    className="absolute right-7 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-muted hover:bg-subtle hover:text-foreground"
                    title="Clear assignee"
                    aria-label="Clear assignee"
                  >
                    <X size={13} />
                  </button>
                )}
                <ChevronDown
                  size={14}
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
                />
              </div>
            </div>
          </div>

          {/* Tasks Card */}
          <div className="rounded-2xl border border-border bg-card p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <Bell size={15} className="mt-0.5 shrink-0 text-muted" />
                <div>
                  <div className="text-xs font-semibold text-foreground">Tasks</div>
                  <div className="mt-0.5 text-[11px] text-muted">Stage: {stageLabel}</div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    playSound("click");
                    setTaskFilterOpen((v) => !v);
                  }}
                  className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    taskFilterOpen || taskFilter !== "pending"
                      ? "border-foreground/30 bg-subtle text-foreground"
                      : "border-border bg-card text-muted hover:bg-subtle hover:text-foreground"
                  }`}
                >
                  Filters
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playSound("click");
                    setAssignOpen((v) => !v);
                  }}
                  className="cursor-pointer rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground shadow-2xs transition hover:bg-subtle"
                >
                  Assign Task
                </button>
              </div>
            </div>

            {taskFilterOpen && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-border pt-2.5">
                {(
                  [
                    ["pending", "Pending"],
                    ["all", "All"],
                    ["completed", "Completed"],
                    ["overdue", "Overdue"],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      playSound("tab");
                      setTaskFilter(k);
                    }}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                      taskFilter === k
                        ? "border-foreground bg-foreground text-card"
                        : "border-border bg-card text-muted hover:text-foreground"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}

            {assignOpen && (
              <form onSubmit={handleCreateTask} className="mt-3 space-y-2 border-t border-border pt-3">
                <input
                  className="input text-xs"
                  placeholder="Task title (e.g. Call parent back)"
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="input text-xs"
                    value={taskForm.type}
                    onChange={(e) => setTaskForm({ ...taskForm, type: e.target.value })}
                  >
                    <option value="followup">Follow-up</option>
                    <option value="callback">Callback</option>
                    <option value="meeting">Meeting / Demo</option>
                    <option value="task">General Task</option>
                  </select>
                  <input
                    type="datetime-local"
                    className="input text-xs"
                    value={taskForm.due_at}
                    onChange={(e) => setTaskForm({ ...taskForm, due_at: e.target.value })}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <select
                    className="input max-w-44 text-xs"
                    value={taskForm.assigned_to}
                    onChange={(e) => setTaskForm({ ...taskForm, assigned_to: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {team.map((u: any) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAssignOpen(false)}
                      className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-muted hover:text-foreground"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-foreground px-2.5 py-1 text-xs font-semibold text-card hover:opacity-90"
                    >
                      Create
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="mt-2.5 space-y-2">
              {filteredTasks.length ? (
                filteredTasks.map((t: any) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-subtle/40 px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className={`truncate font-semibold ${t.status === "completed" ? "line-through text-muted" : "text-foreground"}`}>
                        {t.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted">
                        {shortDateTime(t.due_at)} · {t.type}
                        {t.assignee_name ? ` · ${t.assignee_name}` : ""}
                      </div>
                    </div>
                    {t.status === "pending" && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            runAction(() => api(`/reminders/${t.id}`, { method: "PATCH", body: { action: "complete" } }), "save")
                          }
                          className="grid h-6 w-6 cursor-pointer place-items-center rounded-md border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          title="Mark complete"
                        >
                          <Check size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(() => api(`/reminders/${t.id}`, { method: "PATCH", body: { action: "cancel" } }), "delete")
                          }
                          className="grid h-6 w-6 cursor-pointer place-items-center rounded-md border border-border bg-card text-muted hover:text-red-600"
                          title="Cancel task"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-xs text-muted">No tasks match your filters.</p>
              )}
            </div>
          </div>

          {/* Tags */}
          <div>
            <div className="mb-1.5 text-xs font-medium text-muted">Tags</div>
            <div className="flex flex-wrap items-center gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-foreground"
                >
                  <span>{tag}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemoveTag(tag)}
                    className="cursor-pointer rounded-full p-0.5 text-muted transition hover:bg-subtle hover:text-foreground"
                    aria-label={`Remove tag ${tag}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}

              {tagInputOpen ? (
                <form onSubmit={handleAddTag} className="inline-flex items-center gap-1">
                  <input
                    autoFocus
                    className="input h-6 w-28 rounded-full px-2.5 py-0 text-xs"
                    placeholder="New tag…"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setTagInputOpen(false);
                        setTagInput("");
                      }
                    }}
                  />
                  <button
                    type="submit"
                    className="cursor-pointer rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-card"
                  >
                    Add
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    playSound("click");
                    setTagInputOpen(true);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-0.5 text-xs font-medium text-muted transition hover:border-foreground/40 hover:text-foreground"
                >
                  <Plus size={11} />
                  <span>Add tag</span>
                </button>
              )}
            </div>
          </div>

          {/* Metadata & Repeat Inquiry Summary */}
          <div className="space-y-1.5 text-xs text-muted">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-semibold text-foreground">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: stageObj?.color || "#111827" }}
                />
                {stageLabel}
              </span>
              <span>·</span>
              <span>Source: {SOURCE_LABEL[lead.source] || lead.source || "Unknown"}</span>
              <span>·</span>
              <span>Created {shortDate(lead.created_at)}</span>
              <span>·</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span>
                Last Action: {lastActionTitle} ({shortDateTime(lastActionAt)})
              </span>
              {lead.repeat?.count > 0 && (
                <>
                  <span>·</span>
                  <Link
                    href={`/leads?q=${encodeURIComponent(lead.phone || "")}`}
                    onClick={() => onClose()}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-300"
                  >
                    <AlertCircle size={12} />
                    Duplicate Alert ({lead.repeat.count}) · last {shortMonthDay(lead.repeat.last_at)} →
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* 4 Underline Tabs */}
          <div>
            <div className="flex items-center gap-4 overflow-x-auto border-b border-border">
              {tabItems.map(({ id, label, count, icon: Icon }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      playSound("tab");
                      setTab(id);
                    }}
                    className={`flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 pb-2.5 text-[13px] transition ${
                      active
                        ? "border-foreground font-semibold text-foreground"
                        : "border-transparent font-medium text-muted hover:text-foreground"
                    }`}
                  >
                    <Icon size={14} />
                    <span>{label}</span>
                    {count !== null && (
                      <span className="rounded-full bg-subtle px-1.5 py-0.2 text-[11px] font-semibold text-muted">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Tab Panel: Activity */}
            {tab === "activity" && (
              <div className="divide-y divide-border/70 pt-2">
                {activities.length ? (
                  activities.map((a: any) => {
                    const meta = a.meta && typeof a.meta === "object" ? a.meta : {};
                    const outcome = meta.outcome || (a.type === "call" ? meta.status : null);
                    const direction = meta.direction;
                    const durationSec = meta.duration_sec;
                    return (
                      <div key={a.id} className="flex items-start gap-3 py-3 text-sm">
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-subtle/60 text-muted">
                          {activityIcon(a.type)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-semibold text-foreground">{a.title || a.type}</div>
                          {a.body && <p className="mt-0.5 text-xs text-muted">{a.body}</p>}
                          <div className="mt-1 text-xs text-muted">{ago(a.created_at)}</div>
                          {(outcome || direction || durationSec !== undefined) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                              {outcome && (
                                <span
                                  className={`rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${
                                    String(outcome).toLowerCase() === "connected" ||
                                    String(outcome).toLowerCase() === "answered"
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                      : "border-border bg-subtle text-foreground"
                                  }`}
                                >
                                  {outcome}
                                </span>
                              )}
                              {direction && <span className="capitalize text-muted">{direction}</span>}
                              {typeof durationSec === "number" && durationSec > 0 && (
                                <span className="text-muted">{dur(durationSec)}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="py-8 text-center text-xs text-muted">No activity recorded yet.</p>
                )}
              </div>
            )}

            {/* Tab Panel: Details */}
            {tab === "details" && (
              <div className="pt-3">
                {detailEntries.length ? (
                  <dl className="divide-y divide-border/70 text-[13px]">
                    {detailEntries.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-4 py-2">
                        <dt className="text-muted">{k}</dt>
                        <dd className="text-right font-medium text-foreground">{String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="py-8 text-center text-xs text-muted">No additional fields saved.</p>
                )}
              </div>
            )}

            {/* Tab Panel: Notes */}
            {tab === "notes" && (
              <div className="pt-3">
                <textarea
                  className="input mb-2 text-xs"
                  rows={3}
                  placeholder="Write an internal counselor note…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <div className="mb-3 flex justify-end">
                  <button
                    type="button"
                    disabled={busy || !note.trim()}
                    onClick={() =>
                      runAction(async () => {
                        await api(`/leads/${lead.id}/notes`, { method: "POST", body: { body: note.trim() } });
                        setNote("");
                      }, "save", "Note saved")
                    }
                    className="btn btn-brand text-xs"
                  >
                    Save note
                  </button>
                </div>
                <div className="divide-y divide-border/70">
                  {notes.length ? (
                    notes.map((n: any) => (
                      <div key={n.id} className="py-2.5 text-[13px]">
                        <p className="text-foreground">{n.body}</p>
                        <p className="mt-1 text-[11px] text-muted">
                          {n.user_name || "Counselor"} · {fdate(n.created_at)}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="py-6 text-center text-xs text-muted">No notes yet.</p>
                  )}
                </div>
              </div>
            )}

            {/* Tab Panel: Recordings */}
            {tab === "recordings" && (
              <div className="divide-y divide-border/70 pt-2">
                {recordedCalls.length ? (
                  recordedCalls.map((c: any) => (
                    <div key={c.id} className="space-y-2 py-3 text-xs">
                      <div className="flex items-center justify-between gap-2 text-muted">
                        <span className="flex items-center gap-1.5 font-semibold capitalize text-foreground">
                          <span>{c.direction || "Call"} · {c.outcome || "recorded"}</span>
                          {c.call_method && (
                            <span className="rounded-full border border-border bg-subtle px-2 py-0.2 text-[10px] uppercase">
                              {c.call_method === "android_sim" ? "Android SIM" : c.call_method === "webrtc" ? "WebRTC" : "Exotel"}
                            </span>
                          )}
                          {c.dial_requested_by && (
                            <span className="rounded-full border border-blue-300 bg-blue-50 px-2 py-0.2 text-[10px] font-medium normal-case text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
                              Started from website by {c.dial_requested_by}
                            </span>
                          )}
                        </span>
                        <span>
                          {shortDateTime(c.started_at)}
                          {c.duration_sec ? ` · ${dur(c.duration_sec)}` : ""}
                        </span>
                      </div>
                      <AudioPlayer id={c.id} />
                      {c.analysis && (
                        <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                          <span className="chip font-bold">
                            {c.analysis.professional ?? c.analysis.score ?? "—"} Professional
                          </span>
                          <span className="chip font-bold">
                            {c.analysis.happiness ?? c.analysis.score ?? "—"} Happiness
                          </span>
                          <span className="chip font-bold">
                            {c.analysis.service ?? c.analysis.score ?? "—"} Service
                          </span>
                        </div>
                      )}
                      {(c.translated_text || c.transcript) && (
                        <div className="rounded-xl border border-border bg-subtle/40 p-2.5 text-[11px] leading-relaxed text-foreground">
                          <div className="mb-1 flex items-center justify-between font-semibold text-muted">
                            <span>{c.translated_text ? `AI Translation (${c.translated_language || "Translated"})` : `Transcript (${c.transcript_language || "Auto"})`}</span>
                          </div>
                          <p className="whitespace-pre-wrap line-clamp-4">{c.translated_text || c.transcript}</p>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setViewCall({ ...c, lead_name: lead.name, phone: lead.phone })}
                          className="btn btn-ghost h-8 whitespace-nowrap px-2.5 text-xs"
                        >
                          {c.transcript ? "Full Transcript, Translate & Scores" : "Transcribe & Score"}
                        </button>
                        <button
                          type="button"
                          title={c.has_recording ? "Delete recording audio from storage" : "Delete call log"}
                          aria-label={c.has_recording ? "Delete recording audio" : "Delete call log"}
                          onClick={() =>
                            runAction(
                              async () => {
                                const msg = c.has_recording
                                  ? "Delete this recording audio file permanently from storage?"
                                  : "Delete this call log entry permanently?";
                                if (!confirm(msg)) return;
                                await api(c.has_recording ? `/calls/${c.id}/recording` : `/calls/${c.id}`, { method: "DELETE" });
                                onRefresh();
                              },
                              "delete",
                              c.has_recording ? "Audio deleted" : "Call record deleted"
                            )
                          }
                          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-muted transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="py-8 text-center text-xs text-muted">No call recordings yet.</p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-between border-t border-border bg-card px-5 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction(
                async () => {
                  await api("/leads/" + lead.id, { method: "DELETE" });
                  onClose();
                },
                "delete",
                "Moved to trash"
              )
            }
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-red-700"
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </button>

          <div className="flex items-center gap-2">
            <Link
              href={`/leads/${lead.id}/journey`}
              onClick={() => playSound("tab")}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground transition hover:bg-subtle"
            >
              <BookOpen size={13} />
              <span>Journey Report</span>
            </Link>
            <button
              type="button"
              onClick={() => {
                playSound("click");
                onClose();
              }}
              className="cursor-pointer rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground transition hover:bg-subtle"
            >
              Close
            </button>
          </div>
        </div>
      </aside>
      <CallTranscriptModal
        call={viewCall}
        open={!!viewCall}
        onClose={() => setViewCall(null)}
        onUpdated={(updated) => {
          setViewCall(updated);
          onRefresh();
        }}
      />
    </div>
  );
}
