"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader, Modal, Field, Card } from "@/components/ui";
import WeekProgressStrip from "@/components/WeekProgressStrip";
import { useApi, api, download, fdate } from "@/lib/api";
import { playSound } from "@/lib/sound";
import { Download, Plus, Check, Clock, X, RefreshCw, GripVertical, CalendarClock } from "lucide-react";

const TASK_PALETTE = [
  { pill: "border-l-[3px] border-l-blue-500 bg-blue-500/15 text-blue-900 dark:bg-blue-500/25 dark:text-blue-200", card: "border-l-4 border-l-blue-500 bg-blue-50/75 hover:bg-blue-50 dark:bg-blue-950/30 dark:hover:bg-blue-950/45", badge: "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900/60 dark:text-blue-200 dark:border-blue-800", dot: "bg-blue-500" },
  { pill: "border-l-[3px] border-l-violet-500 bg-violet-500/15 text-violet-900 dark:bg-violet-500/25 dark:text-violet-200", card: "border-l-4 border-l-violet-500 bg-violet-50/75 hover:bg-violet-50 dark:bg-violet-950/30 dark:hover:bg-violet-950/45", badge: "bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-900/60 dark:text-violet-200 dark:border-violet-800", dot: "bg-violet-500" },
  { pill: "border-l-[3px] border-l-sky-500 bg-sky-500/15 text-sky-900 dark:bg-sky-500/25 dark:text-sky-200", card: "border-l-4 border-l-sky-500 bg-sky-50/75 hover:bg-sky-50 dark:bg-sky-950/30 dark:hover:bg-sky-950/45", badge: "bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-900/60 dark:text-sky-200 dark:border-sky-800", dot: "bg-sky-500" },
  { pill: "border-l-[3px] border-l-teal-500 bg-teal-500/15 text-teal-900 dark:bg-teal-500/25 dark:text-teal-200", card: "border-l-4 border-l-teal-500 bg-teal-50/75 hover:bg-teal-50 dark:bg-teal-950/30 dark:hover:bg-teal-950/45", badge: "bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-900/60 dark:text-teal-200 dark:border-teal-800", dot: "bg-teal-500" },
  { pill: "border-l-[3px] border-l-orange-500 bg-orange-500/15 text-orange-900 dark:bg-orange-500/25 dark:text-orange-200", card: "border-l-4 border-l-orange-500 bg-orange-50/75 hover:bg-orange-50 dark:bg-orange-950/30 dark:hover:bg-orange-950/45", badge: "bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-900/60 dark:text-orange-200 dark:border-orange-800", dot: "bg-orange-500" },
  { pill: "border-l-[3px] border-l-fuchsia-500 bg-fuchsia-500/15 text-fuchsia-900 dark:bg-fuchsia-500/25 dark:text-fuchsia-200", card: "border-l-4 border-l-fuchsia-500 bg-fuchsia-50/75 hover:bg-fuchsia-50 dark:bg-fuchsia-950/30 dark:hover:bg-fuchsia-950/45", badge: "bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-900/60 dark:text-fuchsia-200 dark:border-fuchsia-800", dot: "bg-fuchsia-500" },
];

const STATUS_TONES = {
  completed: { pill: "border-l-[3px] border-l-emerald-500 bg-emerald-500/15 text-emerald-900 opacity-75 dark:bg-emerald-500/20 dark:text-emerald-200", card: "border-l-4 border-l-emerald-500 bg-emerald-50/65 opacity-80 dark:bg-emerald-950/25", badge: "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/60 dark:text-emerald-200 dark:border-emerald-800", dot: "bg-emerald-500" },
  cancelled: { pill: "border-l-[3px] border-l-zinc-400 bg-zinc-500/10 text-zinc-600 line-through opacity-60 dark:text-zinc-400", card: "border-l-4 border-l-zinc-400 bg-subtle/40 opacity-65", badge: "bg-subtle text-muted border-border", dot: "bg-zinc-400" },
  snoozed: { pill: "border-l-[3px] border-l-amber-500 bg-amber-500/18 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200", card: "border-l-4 border-l-amber-500 bg-amber-50/80 hover:bg-amber-50 dark:bg-amber-950/30 dark:hover:bg-amber-950/45", badge: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/60 dark:text-amber-200 dark:border-amber-800", dot: "bg-amber-500" },
  overdue: { pill: "border-l-[3px] border-l-rose-500 bg-rose-500/16 text-rose-900 dark:bg-rose-500/25 dark:text-rose-200", card: "border-l-4 border-l-rose-500 bg-rose-50/80 hover:bg-rose-50 dark:bg-rose-950/30 dark:hover:bg-rose-950/45", badge: "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-900/60 dark:text-rose-200 dark:border-rose-800", dot: "bg-rose-500" },
};

function eventTone(e: any) {
  if (e.status === "completed") return STATUS_TONES.completed;
  if (e.status === "cancelled") return STATUS_TONES.cancelled;
  if (e.status === "snoozed") return STATUS_TONES.snoozed;
  if (e.kind === "tasks" || e.kind === "task") {
    if (e.at && new Date(e.at).getTime() < Date.now()) return STATUS_TONES.overdue;
  }
  const typeMap: Record<string, number> = {
    follow_up: 0,
    followup: 0,
    meeting: 1,
    demo: 1,
    call: 2,
    whatsapp: 3,
    general: 4,
    callback: 5,
  };
  const key = String(e.type || "").toLowerCase();
  if (key in typeMap) return TASK_PALETTE[typeMap[key]];
  let hash = 0;
  const seed = String(e.id || e.title || "");
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return TASK_PALETTE[hash % TASK_PALETTE.length];
}

export default function Cal() {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState<Date>(() => new Date());
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [kind, setKind] = useState("tasks");
  const [add, setAdd] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [syncMsg, setSyncMsg] = useState("");
  const [toast, setToast] = useState<{ kind: "ok" | "error"; msg: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [movingEventId, setMovingEventId] = useState<string | null>(null);
  const [moveTargetDate, setMoveTargetDate] = useState("");
  const [optimisticAt, setOptimisticAt] = useState<Record<string, string>>({});
  const [touchGhost, setTouchGhost] = useState<{ title: string; x: number; y: number } | null>(null);
  const inFlightMoves = useRef<Set<string>>(new Set());

  const me = useApi<any>("/me");
  const isMgr = ["admin", "sub_admin", "manager"].includes(me.data?.role || "");

  const pad = (n: number) => String(n).padStart(2, "0");
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ym = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const ev = useApi<any[]>(`/reminders/calendar/events?from=${ymd(month)}&to=${ymd(last)}&kind=${kind}`);
  const days = Array.from({ length: 42 }, (_, i) => i - month.getDay() + 1);
  const today = new Date();
  const isToday = (n: number) =>
    n === today.getDate() && month.getMonth() === today.getMonth() && month.getFullYear() === today.getFullYear();

  const mergedEvents = useMemo(
    () =>
      (ev.data || []).map((e) =>
        optimisticAt[e.id] ? { ...e, at: optimisticAt[e.id] } : e
      ),
    [ev.data, optimisticAt]
  );

  const canMoveEvent = (e: any) => {
    if (kind !== "tasks") return false;
    if (isMgr) return true;
    if (!e.assigned_to || !me.data?.id) return true;
    return e.assigned_to === me.data.id;
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const byDate = (d: Date) =>
    mergedEvents.filter((e) => {
      const ed = new Date(e.at);
      return ed.getFullYear() === d.getFullYear() && ed.getMonth() === d.getMonth() && ed.getDate() === d.getDate();
    });

  const moveEventToDate = async (eventId: string, targetYmd: string) => {
    const item = mergedEvents.find((x) => x.id === eventId);
    if (!item || !canMoveEvent(item)) return;
    if (inFlightMoves.current.has(eventId)) return;

    const oldDate = new Date(item.at);
    const currentYmd = ymd(oldDate);
    if (currentYmd === targetYmd) return;

    const [yy, mm, dd] = targetYmd.split("-").map(Number);
    if (!yy || !mm || !dd) return;

    // Preserve local time of day when rescheduling onto the target calendar cell
    const nextDate = new Date(
      yy,
      mm - 1,
      dd,
      oldDate.getHours(),
      oldDate.getMinutes(),
      oldDate.getSeconds(),
      oldDate.getMilliseconds()
    );
    const nextIso = nextDate.toISOString();

    inFlightMoves.current.add(eventId);
    const prevOverride = optimisticAt[eventId];
    setOptimisticAt((prev) => ({ ...prev, [eventId]: nextIso }));

    try {
      await api("/reminders/" + eventId, { method: "PATCH", body: { due_at: nextIso } });
      await ev.reload();
      setOptimisticAt((prev) => {
        const copy = { ...prev };
        delete copy[eventId];
        return copy;
      });
      window.dispatchEvent(new Event("naume-reminders-changed"));
      playSound("dndDrop");
      setToast({ kind: "ok", msg: `Moved "${item.title}" to ${targetYmd}` });
    } catch (e: any) {
      setOptimisticAt((prev) => {
        const copy = { ...prev };
        if (prevOverride) copy[eventId] = prevOverride;
        else delete copy[eventId];
        return copy;
      });
      playSound("error");
      setToast({ kind: "error", msg: e?.message || "Failed to reschedule event" });
    } finally {
      inFlightMoves.current.delete(eventId);
    }
  };

  const startTouchDrag = (evItem: any, startEvent: React.PointerEvent) => {
    if (startEvent.pointerType === "mouse" || !canMoveEvent(evItem)) return;
    startEvent.stopPropagation();
    setDragId(evItem.id);
    setTouchGhost({ title: evItem.title, x: startEvent.clientX, y: startEvent.clientY });

    const onMove = (pe: PointerEvent) => {
      setTouchGhost({ title: evItem.title, x: pe.clientX, y: pe.clientY });
      const el = document.elementFromPoint(pe.clientX, pe.clientY) as HTMLElement | null;
      const cell = el?.closest("[data-cal-date]") as HTMLElement | null;
      setDropTarget(cell?.dataset.calDate || null);
    };
    const onUp = (pe: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      const el = document.elementFromPoint(pe.clientX, pe.clientY) as HTMLElement | null;
      const cell = el?.closest("[data-cal-date]") as HTMLElement | null;
      const target = cell?.dataset.calDate || null;
      setTouchGhost(null);
      setDragId(null);
      setDropTarget(null);
      if (target) void moveEventToDate(evItem.id, target);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const dayEvents = byDate(selectedDay);
  const act = async (id: string, action: string) => {
    await api("/reminders/" + id, { method: "PATCH", body: { action } });
    await ev.reload();
    window.dispatchEvent(new Event("naume-reminders-changed"));
  };

  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="Calendar"
        sub="Tasks, calls, meetings in one place"
        actions={
          <>
            <select className="input !w-36" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="tasks">Tasks</option>
              <option value="activity">Activity log</option>
            </select>
            <button className="btn btn-ghost" onClick={() => download("/reminders/calendar/export.ics", "naume-calendar.ics")}>
              <Download size={14} /> Export iCal
            </button>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                setSyncMsg("Syncing…");
                try {
                  const r = await api("/reminders/calendar/sync", { method: "POST" });
                  setSyncMsg(`Synced (${r.pushed} pushed, ${r.pulled} pulled)`);
                  ev.reload();
                } catch (e: any) {
                  setSyncMsg(e.message);
                }
              }}
            >
              <RefreshCw size={14} /> Sync Google
            </button>
            <button className="btn btn-brand" onClick={() => setAdd(ymd(selectedDay))}>
              <Plus size={14} /> Add event
            </button>
          </>
        }
      />
      {syncMsg && <p className="text-xs text-muted">{syncMsg}</p>}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs font-semibold shadow-sm ${
            toast.kind === "error"
              ? "border-error/40 bg-error/10 text-error"
              : "border-emerald-400/50 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
          }`}
        >
          <span>{toast.msg}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss message" className="opacity-70 hover:opacity-100">
            ×
          </button>
        </div>
      )}

      <WeekProgressStrip
        scope="me"
        title="This Week's Follow-ups"
        subtitle="Click a day circle to jump the calendar & agenda"
        selectedDay={ymd(selectedDay)}
        onSelectDay={(d) => {
          const [yy, mm, dd] = d.split("-").map(Number);
          const picked = new Date(yy, mm - 1, dd);
          setSelectedDay(picked);
          setMonth(new Date(yy, mm - 1, 1));
        }}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Calendar Board */}
        <div className="bento animate-bento-reveal p-3 sm:p-4 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button className="btn btn-ghost !px-2.5" aria-label="Previous" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>←</button>
              <button className="btn btn-ghost !px-2.5" aria-label="Next" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>→</button>
              <button
                className="btn btn-ghost"
                onClick={() => {
                  const now = new Date();
                  setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                  setSelectedDay(now);
                }}
              >
                Today
              </button>
              <input
                type="month"
                aria-label="Jump to month"
                value={ym(month)}
                onChange={(e) => {
                  if (!e.target.value) return;
                  const [y, m] = e.target.value.split("-").map(Number);
                  setMonth(new Date(y, m - 1, 1));
                }}
                className="input !w-auto !py-1.5 text-xs"
              />
            </div>

            <h2 className="text-base font-bold sm:text-lg">
              {month.toLocaleString("en", { month: "long", year: "numeric" })}
            </h2>

            <div className="flex overflow-hidden rounded-xl border border-border">
              {(["month", "week", "day"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={`px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                    view === v ? "bg-primary text-primary-fg" : "bg-card text-muted hover:bg-subtle"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-3 text-[11px] font-medium text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-500" />Follow-up</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet-500" />Meeting / Demo</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-500" />Call</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-orange-500" />Task</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-500" />Snoozed</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />Completed</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" />Overdue</span>
          </div>

          {view === "month" && (
            <div className="overflow-x-auto rounded-xl border border-border">
              <div className="grid min-w-[600px] grid-cols-7 text-sm">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((x) => (
                  <div key={x} className="th border-b border-border bg-subtle/40 text-center">{x}</div>
                ))}
                {days.map((n, i) => {
                  const valid = n > 0 && n <= last.getDate();
                  const cellDate = new Date(month.getFullYear(), month.getMonth(), n);
                  const cellYmd = valid ? ymd(cellDate) : "";
                  const isSel = valid && cellYmd === ymd(selectedDay);
                  const isDropHot = valid && dropTarget === cellYmd;
                  const list = valid ? byDate(cellDate) : [];
                  return (
                    <div
                      key={i}
                      data-cal-date={valid ? cellYmd : undefined}
                      onClick={() => valid && setSelectedDay(cellDate)}
                      onDragOver={(de) => {
                        if (!valid || kind !== "tasks" || !dragId) return;
                        de.preventDefault();
                        if (dropTarget !== cellYmd) setDropTarget(cellYmd);
                      }}
                      onDragLeave={() => {
                        if (dropTarget === cellYmd) setDropTarget(null);
                      }}
                      onDrop={(de) => {
                        if (!valid || kind !== "tasks") return;
                        de.preventDefault();
                        const id = de.dataTransfer.getData("text/plain") || dragId;
                        setDragId(null);
                        setDropTarget(null);
                        if (id) void moveEventToDate(id, cellYmd);
                      }}
                      className={`min-h-24 border-b border-r border-border p-1.5 text-xs transition-colors ${
                        valid ? "cursor-pointer hover:bg-subtle/70" : "bg-subtle/20"
                      } ${isSel ? "bg-brand/8 ring-1 ring-inset ring-brand/50" : ""} ${
                        isDropHot ? "!bg-brand/15 ring-2 ring-inset ring-brand" : ""
                      }`}
                    >
                      {valid && (
                        <>
                          <div className="flex justify-between font-semibold">
                            <span className={isToday(n) ? "rounded-full bg-brand px-1.5 text-brand-fg" : ""}>{n}</span>
                            <button
                              type="button"
                              aria-label={`Add event on ${cellYmd}`}
                              className="rounded px-1 text-muted hover:bg-subtle hover:text-foreground"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAdd(cellYmd);
                              }}
                            >
                              +
                            </button>
                          </div>
                          {list.slice(0, 3).map((e) => {
                            const tone = eventTone(e);
                            const draggable = canMoveEvent(e);
                            return (
                              <div
                                key={e.id}
                                title={draggable ? `${e.title} (drag to reschedule)` : e.title}
                                draggable={draggable}
                                onDragStart={(de) => {
                                  if (!draggable) return;
                                  de.stopPropagation();
                                  de.dataTransfer.setData("text/plain", e.id);
                                  de.dataTransfer.effectAllowed = "move";
                                  setDragId(e.id);
                                }}
                                onDragEnd={() => {
                                  setDragId(null);
                                  setDropTarget(null);
                                }}
                                onPointerDown={(pe) => startTouchDrag(e, pe)}
                                className={`mt-1 flex items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-transform hover:scale-[1.01] ${
                                  draggable ? "cursor-grab active:cursor-grabbing touch-none" : ""
                                } ${dragId === e.id ? "opacity-45" : ""} ${tone.pill} ${
                                  e.status === "completed" ? "line-through" : ""
                                }`}
                              >
                                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
                                <span className="truncate">{e.title}</span>
                              </div>
                            );
                          })}
                          {list.length > 3 && <div className="text-muted">+{list.length - 3} more</div>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {view === "week" && (
            <div className="grid gap-2 sm:grid-cols-7">
              {Array.from({ length: 7 }, (_, i) => {
                const start = new Date(selectedDay);
                start.setDate(selectedDay.getDate() - selectedDay.getDay() + i);
                const cellYmd = ymd(start);
                const list = byDate(start);
                const isDropHot = dropTarget === cellYmd;
                return (
                  <div
                    key={i}
                    data-cal-date={cellYmd}
                    onClick={() => setSelectedDay(start)}
                    onDragOver={(de) => {
                      if (kind !== "tasks" || !dragId) return;
                      de.preventDefault();
                      if (dropTarget !== cellYmd) setDropTarget(cellYmd);
                    }}
                    onDragLeave={() => {
                      if (dropTarget === cellYmd) setDropTarget(null);
                    }}
                    onDrop={(de) => {
                      if (kind !== "tasks") return;
                      de.preventDefault();
                      const id = de.dataTransfer.getData("text/plain") || dragId;
                      setDragId(null);
                      setDropTarget(null);
                      if (id) void moveEventToDate(id, cellYmd);
                    }}
                    className={`cursor-pointer rounded-xl border border-border p-2 text-xs transition-colors hover:bg-subtle/60 ${
                      cellYmd === ymd(selectedDay) ? "border-brand bg-brand/5" : ""
                    } ${isDropHot ? "!bg-brand/15 ring-2 ring-brand" : ""}`}
                  >
                    <div className="mb-2 font-bold">
                      {start.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" })}
                    </div>
                    {list.length ? (
                      list.map((e) => {
                        const tone = eventTone(e);
                        const draggable = canMoveEvent(e);
                        return (
                          <div
                            key={e.id}
                            draggable={draggable}
                            onDragStart={(de) => {
                              if (!draggable) return;
                              de.stopPropagation();
                              de.dataTransfer.setData("text/plain", e.id);
                              setDragId(e.id);
                            }}
                            onDragEnd={() => {
                              setDragId(null);
                              setDropTarget(null);
                            }}
                            onPointerDown={(pe) => startTouchDrag(e, pe)}
                            className={`mb-1 flex items-center gap-1.5 truncate rounded-md px-1.5 py-1 text-[11px] font-medium ${
                              draggable ? "cursor-grab touch-none" : ""
                            } ${tone.pill} ${e.status === "completed" ? "line-through" : ""}`}
                          >
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
                            <span className="truncate">{e.title}</span>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-muted">No items</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {view === "day" && (
            <div className="space-y-2 rounded-xl border border-border p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">
                  {selectedDay.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                </h3>
                <button className="btn btn-ghost text-xs" onClick={() => setAdd(ymd(selectedDay))}>
                  + Add on this day
                </button>
              </div>
              {dayEvents.length ? (
                dayEvents.map((e) => {
                  const tone = eventTone(e);
                  return (
                    <div key={e.id} className={`flex items-center justify-between rounded-xl border border-border p-3 text-sm transition-colors ${tone.card}`}>
                      <div className="flex items-start gap-2.5">
                        <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${tone.dot}`} />
                        <div>
                          <b className={e.status === "completed" ? "line-through opacity-60" : ""}>{e.title}</b>
                          <p className="text-xs text-muted">{fdate(e.at)}{e.lead_name ? ` · ${e.lead_name}` : ""}</p>
                        </div>
                      </div>
                      <span className={`chip capitalize ${tone.badge}`}>{e.status || e.type}</span>
                    </div>
                  );
                })
              ) : (
                <p className="py-8 text-center text-sm text-muted">No scheduled events on this day.</p>
              )}
            </div>
          )}
        </div>

        {/* Selected Day Agenda Panel */}
        <Card
          idx={2}
          title={selectedDay.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        >
          <div className="mb-3 flex items-center justify-between text-xs text-muted">
            <span>{dayEvents.length} {kind === "tasks" ? "tasks" : "activities"}</span>
            <button className="font-semibold text-brand hover:underline" onClick={() => setAdd(ymd(selectedDay))}>
              + Add on this day
            </button>
          </div>
          <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {dayEvents.length ? (
              dayEvents.map((e) => {
                const tone = eventTone(e);
                return (
                  <div key={e.id} className={`rounded-xl border border-border/70 p-3 text-sm transition-colors ${tone.card}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${tone.dot}`} />
                        <b className={`min-w-0 break-words ${e.status === "completed" ? "line-through opacity-60" : ""}`}>{e.title}</b>
                      </div>
                      {(e.status || e.type) && <span className={`chip shrink-0 capitalize ${tone.badge}`}>{e.status || e.type}</span>}
                    </div>
                    <p className="mt-0.5 pl-4 text-xs text-muted">{fdate(e.at)}{e.lead_name ? ` · ${e.lead_name}` : ""}</p>
                    {kind === "tasks" && e.status !== "completed" && e.status !== "cancelled" && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-4 text-xs">
                        {canMoveEvent(e) && (
                          <span
                            className="inline-flex cursor-grab items-center rounded border border-border/60 bg-card px-1.5 py-1 text-muted touch-none"
                            onPointerDown={(pe) => startTouchDrag(e, pe)}
                            title="Drag onto a calendar day to reschedule"
                          >
                            <GripVertical size={12} />
                          </span>
                        )}
                        <button className="btn btn-ghost !py-1 !px-2 text-emerald-700 dark:text-emerald-300" onClick={() => act(e.id, "complete")}>
                          <Check size={12} /> Done
                        </button>
                        <button className="btn btn-ghost !py-1 !px-2" onClick={() => act(e.id, "snooze")}>
                          <Clock size={12} /> 1h
                        </button>
                        {canMoveEvent(e) && (
                          <button
                            type="button"
                            className="btn btn-ghost !py-1 !px-2"
                            onClick={() => {
                              setMovingEventId(movingEventId === e.id ? null : e.id);
                              setMoveTargetDate(ymd(new Date(e.at)));
                            }}
                          >
                            <CalendarClock size={12} /> Move to date
                          </button>
                        )}
                        <button className="btn btn-ghost !py-1 !px-2 text-red-600 dark:text-red-300" onClick={() => act(e.id, "cancel")}>
                          <X size={12} /> Cancel
                        </button>
                      </div>
                    )}
                    {movingEventId === e.id && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 pl-4">
                        <input
                          type="date"
                          aria-label={`Move ${e.title} to date`}
                          value={moveTargetDate}
                          onChange={(evDate) => setMoveTargetDate(evDate.target.value)}
                          className="input !w-auto !py-1 text-xs"
                        />
                        <button
                          type="button"
                          className="btn btn-brand !py-1 !px-2.5 text-xs"
                          onClick={() => {
                            const target = moveTargetDate;
                            setMovingEventId(null);
                            if (target) void moveEventToDate(e.id, target);
                          }}
                        >
                          Confirm Move
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <p className="py-10 text-center text-sm text-muted">No items on this day.</p>
            )}
          </div>
        </Card>
      </div>

      <Modal open={!!add} onClose={() => setAdd(null)} title="Add calendar event">
        <Field label="Title">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Date & time">
          <input type="datetime-local" className="input" defaultValue={add ? add + "T10:00" : ""} id="evt" />
        </Field>
        <button
          className="btn btn-brand"
          onClick={async () => {
            const v = (document.getElementById("evt") as HTMLInputElement).value;
            await api("/reminders", { method: "POST", body: { title, due_at: new Date(v).toISOString(), type: "meeting" } });
            setTitle("");
            setAdd(null);
            await ev.reload();
            window.dispatchEvent(new Event("naume-reminders-changed"));
          }}
        >
          Save
        </button>
      </Modal>

      {touchGhost && (
        <div
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-8 rounded-full border border-brand bg-brand px-3 py-1 text-xs font-semibold text-brand-fg shadow-xl"
          style={{ left: touchGhost.x, top: touchGhost.y }}
        >
          {touchGhost.title}
        </div>
      )}
    </div>
  );
}
