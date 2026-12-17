"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";

export interface WeekProgressDay {
  date: string;
  total: number;
  completed: number;
}

export interface WeekProgressPayload {
  weekStart: string;
  total: number;
  completed: number;
  days: WeekProgressDay[];
  team?: { user_id: string; days: WeekProgressDay[] }[];
}

function getIstTodayYmd() {
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${ist.getUTCFullYear()}-${p(ist.getUTCMonth() + 1)}-${p(ist.getUTCDate())}`;
}

function getCurrentWeekDatesIst(): string[] {
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  const isoDow = (ist.getUTCDay() + 6) % 7;
  ist.setUTCDate(ist.getUTCDate() - isoDow);
  const p = (n: number) => String(n).padStart(2, "0");
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(ist.getTime() + i * 86400e3);
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  });
}

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default function WeekProgressStrip({
  days: externalDays,
  total: externalTotal,
  completed: externalCompleted,
  scope = "me",
  start,
  selectedDay = null,
  onSelectDay,
  title,
  subtitle,
  compact = false,
  refreshKey = 0,
}: {
  days?: WeekProgressDay[];
  total?: number;
  completed?: number;
  scope?: "me" | "all" | string;
  start?: string;
  selectedDay?: string | null;
  onSelectDay?: (date: string) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  refreshKey?: number;
}) {
  const [data, setData] = useState<WeekProgressPayload | null>(null);
  const [loading, setLoading] = useState(!externalDays);
  const [err, setErr] = useState("");
  const [bump, setBump] = useState(0);

  const load = useCallback(() => {
    if (externalDays) return;
    setLoading(true);
    setErr("");
    const qs = new URLSearchParams({ scope });
    if (start) qs.set("start", start);
    api<WeekProgressPayload>(`/reminders/week?${qs.toString()}`)
      .then((res) => setData(res))
      .catch((e: any) => setErr(e?.message || "Failed to load weekly progress"))
      .finally(() => setLoading(false));
  }, [externalDays, scope, start]);

  useEffect(() => {
    load();
  }, [load, refreshKey, bump]);

  useEffect(() => {
    if (externalDays) return;
    const onChanged = () => setBump((n) => n + 1);
    window.addEventListener("naume-reminders-changed", onChanged);
    return () => window.removeEventListener("naume-reminders-changed", onChanged);
  }, [externalDays]);

  const fallbackDates = useMemo(() => getCurrentWeekDatesIst(), []);
  const days: WeekProgressDay[] = useMemo(() => {
    if (externalDays && externalDays.length === 7) return externalDays;
    if (data?.days?.length === 7) return data.days;
    return fallbackDates.map((date) => ({ date, total: 0, completed: 0 }));
  }, [externalDays, data, fallbackDates]);

  const total = externalTotal ?? data?.total ?? days.reduce((s, d) => s + d.total, 0);
  const completed = externalCompleted ?? data?.completed ?? days.reduce((s, d) => s + d.completed, 0);
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const todayYmd = useMemo(() => getIstTodayYmd(), []);

  const size = compact ? 36 : 44;
  const strokeW = compact ? 3.5 : 4;
  const r = (size - strokeW * 2) / 2;
  const circ = 2 * Math.PI * r;

  return (
    <div className={compact ? "space-y-2" : "bento p-4 sm:p-5"}>
      {(title || subtitle) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            {title && <div className="truncate text-sm font-bold text-foreground">{title}</div>}
            {subtitle && <div className="truncate text-xs text-muted">{subtitle}</div>}
          </div>
          {selectedDay && onSelectDay && (
            <button
              type="button"
              onClick={() => onSelectDay(selectedDay)}
              className="chip cursor-pointer text-[11px] hover:bg-hover-bg"
            >
              Day: {selectedDay} ×
            </button>
          )}
        </div>
      )}

      {err ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-xs text-error">
          <span>{err}</span>
          <button type="button" onClick={load} className="font-semibold underline">
            Retry
          </button>
        </div>
      ) : (
        <>
          <div
            role="group"
            aria-label={title || "Weekly follow-up completion"}
            className="grid grid-cols-7 gap-1 sm:gap-2"
          >
            {days.map((d, idx) => {
              const dt = new Date(`${d.date}T12:00:00Z`);
              const dayNum = dt.getUTCDate();
              const isToday = d.date === todayYmd;
              const isFuture = d.date > todayYmd;
              const isSelected = selectedDay === d.date;
              const dayPct = d.total > 0 ? Math.min(1, d.completed / d.total) : 0;

              let strokeColor = "var(--border)";
              let dashFrac = 0;
              if (d.total > 0) {
                if (d.completed >= d.total) {
                  strokeColor = "#16a34a";
                  dashFrac = 1;
                } else if (isToday) {
                  strokeColor = "var(--brand)";
                  dashFrac = Math.max(0.14, dayPct);
                } else if (!isFuture || d.completed > 0) {
                  strokeColor = "#ea580c";
                  dashFrac = Math.max(0.12, dayPct);
                }
              } else if (isToday) {
                strokeColor = "var(--brand)";
                dashFrac = 0.08;
              }

              const dashOffset = circ * (1 - dashFrac);
              const label = `${isToday ? "Today, " : ""}${WEEKDAY_NAMES[idx]} ${dayNum}: ${d.completed} of ${d.total} done`;

              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => onSelectDay?.(d.date)}
                  disabled={!onSelectDay || loading}
                  aria-label={label}
                  aria-pressed={Boolean(isSelected)}
                  title={label}
                  className={`group flex flex-col items-center gap-1 rounded-2xl py-1 transition-colors focus-visible:outline-none ${
                    onSelectDay ? "cursor-pointer hover:bg-hover-bg" : "cursor-default"
                  } ${isSelected ? "bg-brand/10 ring-1 ring-brand/40" : ""}`}
                >
                  <span
                    className={`text-[11px] font-bold tracking-wide ${
                      isToday ? "text-brand" : "text-muted group-hover:text-foreground"
                    }`}
                  >
                    {WEEKDAY_LETTERS[idx]}
                  </span>
                  <div
                    className={`relative grid place-items-center rounded-full transition-transform ${
                      onSelectDay ? "group-hover:scale-105 group-active:scale-95" : ""
                    } ${isToday ? "ring-2 ring-brand/30 ring-offset-1 ring-offset-card" : ""}`}
                    style={{ width: size, height: size }}
                  >
                    <svg
                      width={size}
                      height={size}
                      viewBox={`0 0 ${size} ${size}`}
                      className="-rotate-90"
                      aria-hidden="true"
                    >
                      <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={r}
                        fill="none"
                        stroke="var(--border)"
                        strokeWidth={strokeW}
                        opacity={0.75}
                      />
                      {dashFrac > 0 && (
                        <circle
                          cx={size / 2}
                          cy={size / 2}
                          r={r}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={strokeW}
                          strokeLinecap="round"
                          strokeDasharray={circ}
                          strokeDashoffset={dashOffset}
                          className="transition-[stroke-dashoffset] duration-300"
                        />
                      )}
                    </svg>
                    <span
                      className={`absolute font-mono font-bold tabular-nums ${
                        compact ? "text-[11px]" : "text-xs"
                      } ${isToday ? "text-brand" : isFuture && d.total === 0 ? "text-muted" : "text-foreground"}`}
                    >
                      {dayNum}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <p className={`mt-2.5 text-muted tabular-nums ${compact ? "text-[11px]" : "text-xs"}`}>
            {loading && !data && !externalDays ? (
              "Loading weekly progress…"
            ) : total > 0 ? (
              <>
                <span className="font-bold text-foreground">{pct}% this week</span> · {completed} of {total}{" "}
                follow-ups done
              </>
            ) : (
              "No follow-ups scheduled this week"
            )}
          </p>
        </>
      )}
    </div>
  );
}
