"use client";

import { useEffect, useRef, useState } from "react";
import { ChartDisplayMode } from "@/lib/themes";

export interface ChartSeriesDef {
  key: string;
  label: string;
  color: string;
  isProjected?: boolean;
}

export function DotMatrixChart({
  data,
  xKey,
  series,
  height = 300,
  todayLabel,
}: {
  data: any[];
  xKey: string;
  series: ChartSeriesDef[];
  height?: number;
  todayLabel?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [containerW, setContainerW] = useState(520);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const sync = () => {
      if (el.clientWidth > 180) setContainerW(el.clientWidth);
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const items = data.slice(-14);
  if (!items.length) {
    return <p className="py-10 text-center text-xs text-muted">No chart data for this period.</p>;
  }

  const effH = Math.max(height, 300);
  const maxVal = Math.max(
    1,
    ...items.flatMap((row) => series.map((s) => Math.max(0, Number(row[s.key]) || 0)))
  );
  const rowsMax = 10;
  const colsCount = items.length;
  const padL = 42;
  const padR = 18;
  const padT = 20;
  const padB = 38;
  const minReqW = colsCount * Math.max(48, series.length * 22 + 18) + padL + padR;
  const width = Math.max(containerW, minReqW);
  const plotW = width - padL - padR;
  const plotH = effH - padT - padB;
  const groupW = plotW / Math.max(1, colsCount);
  const subW = groupW / Math.max(1, series.length);
  const dotR = Math.max(5.4, Math.min(8.6, (subW - 4) / 2, plotH / (rowsMax * 2.2)));

  return (
    <div ref={wrapRef} className="relative w-full overflow-x-auto" data-chart-mode="dot">
      <svg
        viewBox={`0 0 ${width} ${effH}`}
        style={{ width: `${width}px`, height: `${effH}px`, minWidth: "100%" }}
        role="img"
        aria-label="Dot matrix chart visualization"
      >
        {[0, 0.5, 1].map((t) => {
          const y = padT + plotH - t * plotH;
          const v = Math.round(maxVal * t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--border)" strokeDasharray="3 3" strokeOpacity={0.65} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={11} fill="var(--muted)" fontFamily="var(--font-mono)">
                {v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}
              </text>
            </g>
          );
        })}

        {items.map((row, idx) => {
          const gx = padL + idx * groupW;
          const label = String(row[xKey] ?? "");
          const isToday = Boolean(todayLabel && label === todayLabel);
          const isHover = hoverIdx === idx;

          return (
            <g
              key={label + idx}
              tabIndex={0}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(idx)}
              onBlur={() => setHoverIdx(null)}
              className="cursor-pointer outline-none"
            >
              <rect
                x={gx}
                y={padT}
                width={groupW}
                height={plotH}
                rx={8}
                fill={isHover ? "var(--hover-bg)" : "transparent"}
                fillOpacity={0.55}
              />

              {isToday && (
                <line
                  x1={gx + groupW / 2}
                  y1={padT}
                  x2={gx + groupW / 2}
                  y2={padT + plotH}
                  stroke="var(--brand)"
                  strokeWidth={1.6}
                  strokeDasharray="4 3"
                />
              )}

              {series.map((s, sIdx) => {
                const raw = Math.max(0, Number(row[s.key]) || 0);
                const filledDots = raw > 0 ? Math.max(1, Math.round((raw / maxVal) * rowsMax)) : 0;
                const cx = gx + sIdx * subW + subW / 2;
                return Array.from({ length: rowsMax }, (_, rIdx) => {
                  const cy = padT + plotH - ((rIdx + 0.5) / rowsMax) * plotH;
                  const active = rIdx < filledDots;
                  if (!active && !isHover) return null;
                  return (
                    <circle
                      key={rIdx}
                      cx={cx}
                      cy={cy}
                      r={active ? dotR : dotR * 0.55}
                      fill={active && !s.isProjected ? s.color : "transparent"}
                      stroke={active ? s.color : "var(--border)"}
                      strokeWidth={s.isProjected && active ? 2.2 : active ? 1.2 : 0.8}
                      strokeDasharray={s.isProjected && active ? "2.5 1.5" : undefined}
                      opacity={active ? 1 : 0.38}
                    />
                  );
                });
              })}

              {(colsCount <= 12 || idx % Math.ceil(colsCount / 8) === 0 || isToday) && (
                <text
                  x={gx + groupW / 2}
                  y={effH - 10}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={isToday ? 700 : 500}
                  fill={isToday ? "var(--brand)" : "var(--muted)"}
                >
                  {label.length > 10 ? label.slice(0, 10) + "…" : label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && items[hoverIdx] && (
        <div
          role="status"
          className="pointer-events-none mt-1.5 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3 py-1.5 text-xs shadow-sm"
        >
          <b className="text-foreground">{String(items[hoverIdx][xKey] ?? "")}</b>
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
              <span
                className="h-2.5 w-2.5 rounded-full border"
                style={{
                  backgroundColor: s.isProjected ? "transparent" : s.color,
                  borderColor: s.color,
                }}
              />
              <span className="text-muted">{s.label}:</span>
              <b className="text-foreground">{(Number(items[hoverIdx][s.key]) || 0).toLocaleString()}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
