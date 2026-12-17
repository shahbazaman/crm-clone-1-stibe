"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  MessageSquare,
  Moon,
  Palette,
  Phone,
  Plus,
  SquareCheckBig,
  StickyNote,
  Sun,
  UserPlus,
  X,
} from "lucide-react";
import AddLead from "./AddLead";
import { api } from "@/lib/api";
import {
  readStoredAppearance,
  setThemeSelection,
  toggleAppearanceWithWipe,
} from "@/lib/themeManager";
import { ThemeId, WORKSPACE_THEMES } from "@/lib/themes";
import { playSound } from "@/lib/sound";

interface QuickActionsModalProps {
  open: boolean;
  onClose: () => void;
  user: any;
  features: string[] | null;
}

export default function QuickActionsModal({ open, onClose, user, features }: QuickActionsModalProps) {
  const router = useRouter();
  const [sub, setSub] = useState<"menu" | "lead" | "reminder" | "note">("menu");
  const [activeTheme, setActiveTheme] = useState<ThemeId>("naume");
  const [dark, setDark] = useState(false);

  // Inline reminder state
  const [remTitle, setRemTitle] = useState("");
  const [remDue, setRemDue] = useState("");
  const [remType, setRemType] = useState("follow_up");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Inline note state
  const [leadQ, setLeadQ] = useState("");
  const [leadHits, setLeadHits] = useState<any[]>([]);
  const [pickedLead, setPickedLead] = useState<any>(null);
  const [noteBody, setNoteBody] = useState("");

  useEffect(() => {
    if (!open) return;
    const { theme, mode } = readStoredAppearance();
    setActiveTheme(theme);
    setDark(mode === "dark");
    setSub("menu");
    setMsg(null);
  }, [open]);

  useEffect(() => {
    const sync = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d?.theme) setActiveTheme(d.theme);
      if (d?.mode) setDark(d.mode === "dark");
    };
    window.addEventListener("naume-theme-change", sync);
    return () => window.removeEventListener("naume-theme-change", sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (sub !== "note") return;
    const q = leadQ.trim();
    if (!q) {
      setLeadHits([]);
      return;
    }
    const t = setTimeout(() => {
      api<any[]>("/search?q=" + encodeURIComponent(q))
        .then((res) => setLeadHits(Array.isArray(res) ? res : []))
        .catch(() => setLeadHits([]));
    }, 180);
    return () => clearTimeout(t);
  }, [leadQ, sub]);

  if (!open) return null;

  const hasFeat = (fk: string | null) => !fk || !features || features.includes(fk);
  const role = user?.role || "";
  const canWrite = role !== "viewer";

  if (sub === "lead") {
    return (
      <AddLead
        open={true}
        onClose={() => setSub("menu")}
        onDone={() => {
          setSub("menu");
          onClose();
          router.refresh();
        }}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 pt-10 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick Actions & Workspace Appearance"
        className="bento animate-dialog w-full max-w-xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-brand text-brand-fg">
              <Plus size={15} />
            </span>
            <div>
              <h2 className="text-sm font-bold text-foreground sm:text-base">Quick Actions &amp; Appearance</h2>
              <p className="text-[11px] text-muted">Create records faster or customize workspace colours</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick actions"
            className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-hover-bg hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[78dvh] space-y-5 overflow-y-auto p-4 sm:p-5">
          {msg && (
            <div
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                msg.kind === "ok"
                  ? "border-emerald-400/50 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                  : "border-error/40 bg-error/10 text-error"
              }`}
            >
              {msg.text}
            </div>
          )}

          {/* Quick Actions Section */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted">Quick Actions</span>
              {sub !== "menu" && (
                <button type="button" onClick={() => setSub("menu")} className="text-xs font-semibold text-brand hover:underline">
                  ← Back to actions
                </button>
              )}
            </div>

            {sub === "menu" && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {canWrite && hasFeat("leads") && (
                  <button
                    type="button"
                    onClick={() => {
                      playSound("click");
                      setSub("lead");
                    }}
                    className="flex items-center gap-2.5 rounded-2xl border border-border bg-subtle/60 p-3 text-left transition-colors hover:border-brand/50 hover:bg-hover-bg"
                  >
                    <UserPlus size={16} className="shrink-0 text-brand" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-foreground">Add Lead</div>
                      <div className="truncate text-[10px] text-muted">New enquiry</div>
                    </div>
                  </button>
                )}
                {canWrite && hasFeat("reminders") && (
                  <button
                    type="button"
                    onClick={() => {
                      playSound("click");
                      setSub("reminder");
                    }}
                    className="flex items-center gap-2.5 rounded-2xl border border-border bg-subtle/60 p-3 text-left transition-colors hover:border-brand/50 hover:bg-hover-bg"
                  >
                    <SquareCheckBig size={16} className="shrink-0 text-brand" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-foreground">Add Reminder</div>
                      <div className="truncate text-[10px] text-muted">Task / follow-up</div>
                    </div>
                  </button>
                )}
                {canWrite && hasFeat("leads") && (
                  <button
                    type="button"
                    onClick={() => {
                      playSound("click");
                      setSub("note");
                    }}
                    className="flex items-center gap-2.5 rounded-2xl border border-border bg-subtle/60 p-3 text-left transition-colors hover:border-brand/50 hover:bg-hover-bg"
                  >
                    <StickyNote size={16} className="shrink-0 text-brand" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-foreground">Add Note</div>
                      <div className="truncate text-[10px] text-muted">Attach to lead</div>
                    </div>
                  </button>
                )}
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      playSound("tab");
                      onClose();
                      router.push("/calls");
                    }}
                    className="flex items-center gap-2.5 rounded-2xl border border-border bg-subtle/60 p-3 text-left transition-colors hover:border-brand/50 hover:bg-hover-bg"
                  >
                    <Phone size={16} className="shrink-0 text-brand" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-foreground">Log / Dial Call</div>
                      <div className="truncate text-[10px] text-muted">Call log &amp; AI</div>
                    </div>
                  </button>
                )}
                {canWrite && hasFeat("whatsapp") && (
                  <button
                    type="button"
                    onClick={() => {
                      playSound("tab");
                      onClose();
                      router.push("/messages");
                    }}
                    className="flex items-center gap-2.5 rounded-2xl border border-border bg-subtle/60 p-3 text-left transition-colors hover:border-brand/50 hover:bg-hover-bg"
                  >
                    <MessageSquare size={16} className="shrink-0 text-brand" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-foreground">Send WhatsApp</div>
                      <div className="truncate text-[10px] text-muted">Open chat inbox</div>
                    </div>
                  </button>
                )}
              </div>
            )}

            {sub === "reminder" && (
              <div className="space-y-2.5 rounded-2xl border border-border bg-subtle/40 p-3.5">
                <input
                  className="input"
                  placeholder="Reminder title *"
                  value={remTitle}
                  onChange={(e) => setRemTitle(e.target.value)}
                />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="datetime-local"
                    aria-label="Reminder due date and time"
                    className="input"
                    value={remDue}
                    onChange={(e) => setRemDue(e.target.value)}
                  />
                  <select className="input" value={remType} onChange={(e) => setRemType(e.target.value)}>
                    {["follow_up", "callback", "meeting", "payment", "general"].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={busy || !remTitle.trim() || !remDue}
                  className="btn btn-brand w-full justify-center"
                  onClick={async () => {
                    setBusy(true);
                    setMsg(null);
                    try {
                      await api("/reminders", {
                        method: "POST",
                        body: { title: remTitle.trim(), due_at: new Date(remDue).toISOString(), type: remType },
                      });
                      setRemTitle("");
                      setRemDue("");
                      setSub("menu");
                      setMsg({ kind: "ok", text: "Reminder saved." });
                      window.dispatchEvent(new Event("naume-reminders-changed"));
                    } catch (e: any) {
                      setMsg({ kind: "err", text: e?.message || "Failed to save reminder" });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Save Reminder
                </button>
              </div>
            )}

            {sub === "note" && (
              <div className="space-y-2.5 rounded-2xl border border-border bg-subtle/40 p-3.5">
                <input
                  className="input"
                  placeholder="Search lead by name or phone…"
                  value={leadQ}
                  onChange={(e) => {
                    setLeadQ(e.target.value);
                    setPickedLead(null);
                  }}
                />
                {!pickedLead && leadHits.length > 0 && (
                  <div className="max-h-32 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card">
                    {leadHits.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => {
                          setPickedLead(h);
                          setLeadQ(h.name || h.phone || "Lead");
                        }}
                        className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-hover-bg"
                      >
                        <b className="truncate">{h.name}</b>
                        <span className="font-mono text-muted">{h.phone}</span>
                      </button>
                    ))}
                  </div>
                )}
                <textarea
                  className="input min-h-20"
                  placeholder="Write a lead note…"
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                />
                <button
                  type="button"
                  disabled={busy || !pickedLead || !noteBody.trim()}
                  className="btn btn-brand w-full justify-center"
                  onClick={async () => {
                    if (!pickedLead) return;
                    setBusy(true);
                    setMsg(null);
                    try {
                      await api(`/leads/${pickedLead.id}/notes`, {
                        method: "POST",
                        body: { body: noteBody.trim() },
                      });
                      setNoteBody("");
                      setPickedLead(null);
                      setLeadQ("");
                      setSub("menu");
                      setMsg({ kind: "ok", text: `Note added to ${pickedLead.name}.` });
                    } catch (e: any) {
                      setMsg({ kind: "err", text: e?.message || "Failed to save note" });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Save Note
                </button>
              </div>
            )}
          </section>

          {/* Appearance & Themes Section */}
          <section className="border-t border-border pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Palette size={14} className="text-brand" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                  Workspace Theme ({WORKSPACE_THEMES.length})
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  playSound("toggle");
                  const next = dark ? "light" : "dark";
                  toggleAppearanceWithWipe(next, e.currentTarget);
                }}
                className="btn btn-ghost !py-1.5 !px-3 text-xs"
              >
                {dark ? <Sun size={14} /> : <Moon size={14} />}
                <span>{dark ? "Switch to Light" : "Switch to Dark"}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {WORKSPACE_THEMES.map((t) => {
                const selected = activeTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-theme-option={t.id}
                    aria-pressed={selected}
                    onClick={() => {
                      playSound("click");
                      setActiveTheme(t.id);
                      setThemeSelection(t.id);
                    }}
                    className={`flex items-center justify-between gap-2 rounded-2xl border p-2.5 text-left transition-all ${
                      selected
                        ? "border-brand bg-brand/10 ring-1 ring-brand/40"
                        : "border-border bg-subtle/40 hover:bg-hover-bg"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        {t.swatch.map((hex, i) => (
                          <span
                            key={i}
                            className="h-3 w-3 rounded-full border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <div className="mt-1 truncate text-xs font-bold text-foreground">{t.name}</div>
                    </div>
                    {selected && <Check size={14} className="shrink-0 text-brand" />}
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-[11px] text-muted">
              Navigation layout: Collapsible Sidebar on desktop · Floating Pill Dock on mobile.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
