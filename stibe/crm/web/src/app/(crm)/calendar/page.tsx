"use client";
import { useState } from "react";
import { PageHeader, Modal, Field, Card } from "@/components/ui";
import { useApi, api, download, fdate } from "@/lib/api";
import { Download, Plus, Check, Clock, X, RefreshCw } from "lucide-react";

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

  const pad = (n: number) => String(n).padStart(2, "0");
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ym = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const ev = useApi<any[]>(`/reminders/calendar/events?from=${ymd(month)}&to=${ymd(last)}&kind=${kind}`);
  const days = Array.from({ length: 42 }, (_, i) => i - month.getDay() + 1);
  const today = new Date();
  const isToday = (n: number) =>
    n === today.getDate() && month.getMonth() === today.getMonth() && month.getFullYear() === today.getFullYear();

  const byDate = (d: Date) =>
    (ev.data || []).filter((e) => {
      const ed = new Date(e.at);
      return ed.getFullYear() === d.getFullYear() && ed.getMonth() === d.getMonth() && ed.getDate() === d.getDate();
    });

  const dayEvents = byDate(selectedDay);
  const act = async (id: string, action: string) => {
    await api("/reminders/" + id, { method: "PATCH", body: { action } });
    ev.reload();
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

          {view === "month" && (
            <div className="overflow-x-auto rounded-xl border border-border">
              <div className="grid min-w-[600px] grid-cols-7 text-sm">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((x) => (
                  <div key={x} className="th border-b border-border bg-subtle/40 text-center">{x}</div>
                ))}
                {days.map((n, i) => {
                  const valid = n > 0 && n <= last.getDate();
                  const cellDate = new Date(month.getFullYear(), month.getMonth(), n);
                  const isSel = valid && ymd(cellDate) === ymd(selectedDay);
                  const list = valid ? byDate(cellDate) : [];
                  return (
                    <div
                      key={i}
                      onClick={() => valid && setSelectedDay(cellDate)}
                      className={`min-h-24 border-b border-r border-border p-1.5 text-xs transition-colors ${
                        valid ? "cursor-pointer hover:bg-subtle/70" : "bg-subtle/20"
                      } ${isSel ? "bg-brand/8 ring-1 ring-inset ring-brand/50" : ""}`}
                    >
                      {valid && (
                        <>
                          <div className="flex justify-between font-semibold">
                            <span className={isToday(n) ? "rounded-full bg-brand px-1.5 text-white" : ""}>{n}</span>
                            <button
                              type="button"
                              className="rounded px-1 text-muted hover:bg-subtle hover:text-foreground"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAdd(ymd(cellDate));
                              }}
                            >
                              +
                            </button>
                          </div>
                          {list.slice(0, 3).map((e) => (
                            <div
                              key={e.id}
                              className={`mt-0.5 truncate rounded bg-subtle px-1 py-0.5 ${e.status === "completed" ? "line-through opacity-60" : ""}`}
                            >
                              {e.title}
                            </div>
                          ))}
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
                const list = byDate(start);
                return (
                  <div
                    key={i}
                    onClick={() => setSelectedDay(start)}
                    className={`cursor-pointer rounded-xl border border-border p-2 text-xs transition-colors hover:bg-subtle/60 ${
                      ymd(start) === ymd(selectedDay) ? "border-brand bg-brand/5" : ""
                    }`}
                  >
                    <div className="mb-2 font-bold">
                      {start.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" })}
                    </div>
                    {list.length ? (
                      list.map((e) => (
                        <div key={e.id} className="mb-1 truncate rounded bg-subtle px-1.5 py-1">
                          {e.title}
                        </div>
                      ))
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
                dayEvents.map((e) => (
                  <div key={e.id} className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">
                    <div>
                      <b className={e.status === "completed" ? "line-through opacity-60" : ""}>{e.title}</b>
                      <p className="text-xs text-muted">{fdate(e.at)}</p>
                    </div>
                    <span className="chip">{e.status || e.type}</span>
                  </div>
                ))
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
              dayEvents.map((e) => (
                <div key={e.id} className="rounded-xl border border-border/70 bg-subtle/50 p-3 text-sm transition-colors hover:bg-subtle">
                  <div className="flex items-start justify-between gap-2">
                    <b className={e.status === "completed" ? "line-through opacity-60" : ""}>{e.title}</b>
                    {e.status && <span className="chip shrink-0">{e.status}</span>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">{fdate(e.at)}</p>
                  {kind === "tasks" && e.status !== "completed" && e.status !== "cancelled" && (
                    <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                      <button className="btn btn-ghost !py-1 !px-2 text-emerald-700" onClick={() => act(e.id, "complete")}>
                        <Check size={12} /> Done
                      </button>
                      <button className="btn btn-ghost !py-1 !px-2" onClick={() => act(e.id, "snooze")}>
                        <Clock size={12} /> 1h
                      </button>
                      <button className="btn btn-ghost !py-1 !px-2 text-red-600" onClick={() => act(e.id, "cancel")}>
                        <X size={12} /> Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))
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
            ev.reload();
          }}
        >
          Save
        </button>
      </Modal>
    </div>
  );
}
