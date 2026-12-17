"use client";

import { useState } from "react";
import { ChartSeriesDef } from "./DotMatrixChart";

export function Bar3DChart({
  data,
  xKey,
  series,
  height = 260,
  todayLabel,
}: {
  data: any[];
  xKey: string;
  series: ChartSeriesDef[];
  height?: number;
  todayLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const items = data.slice(-16);
  if (!items.length) {
    return <p className="py-10 text-center text-xs text-muted">No chart data for this period.</p>;
  }

  const effH = Math.max(height, 260);
  const maxVal = Math.max(
    1,
    ...items.flatMap((row) => series.map((s) => Math.max(0, Number(row[s.key]) || 0)))
  );
  const padL = 40;
  const padR = 16;
  const padT = 22;
  const padB = 36;
  const colsCount = items.length;
  const width = Math.max(420, colsCount * Math.max(42, series.length * 24 + 16) + padL + padR);
  const plotW = width - padL - padR;
  const plotH = effH - padT - padB;
  const groupW = plotW / Math.max(1, colsCount);
  const depthX = Math.min(9, Math.max(5, groupW * 0.16));
  const depthY = Math.round(depthX * 0.72);

  return (
    <div className="relative w-full overflow-x-auto" data-chart-mode="bar3d">
      <svg
        viewBox={`0 0 ${width} ${effH}`}
        className="w-full min-w-[300px]"
        style={{ height: effH }}
        role="img"
        aria-label="3D prism bar chart visualization"
      >
        {[0, 0.5, 1].map((t) => {
          const y = padT + plotH - t * plotH;
          const v = Math.round(maxVal * t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--border)" strokeDasharray="3 3" strokeOpacity={0.6} />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize={10} fill="var(--muted)" fontFamily="var(--font-mono)">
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
          const innerPad = Math.min(6, groupW * 0.12);
          const slotW = (groupW - innerPad * 2) / Math.max(1, series.length);
          const barW = Math.min(54, Math.max(14, slotW - depthX - 2));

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
                rx={6}
                fill={isHover ? "var(--hover-bg)" : "transparent"}
                fillOpacity={0.5}
              />

              {isToday && (
                <line
                  x1={gx + groupW / 2}
                  y1={padT - 4}
                  x2={gx + groupW / 2}
                  y2={padT + plotH}
                  stroke="var(--brand)"
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
              )}

              {series.map((s, sIdx) => {
                const raw = Math.max(0, Number(row[s.key]) || 0);
                const h = raw > 0 ? Math.max(4, (raw / maxVal) * plotH) : 0;
                const offsetCenter = Math.max(0, (slotW - depthX - barW) / 2);
                const bx = gx + innerPad + sIdx * slotW + offsetCenter;
                const by = padT + plotH - h;
                if (h === 0) return null;

                const topPts = `${bx},${by} ${bx + depthX},${by - depthY} ${bx + barW + depthX},${by - depthY} ${bx + barW},${by}`;
                const rightPts = `${bx + barW},${by} ${bx + barW + depthX},${by - depthY} ${bx + barW + depthX},${by + h - depthY} ${bx + barW},${by + h}`;
                const op = s.isProjected ? 0.55 : isHover ? 1 : 0.92;

                return (
                  <g key={s.key} opacity={op}>
                    {/* Front face */}
                    <rect
                      x={bx}
                      y={by}
                      width={barW}
                      height={h}
                      fill={s.color}
                      stroke={s.isProjected ? s.color : "none"}
                      strokeDasharray={s.isProjected ? "3 2" : undefined}
                    />
                    {/* Top face highlight */}
                    <polygon points={topPts} fill={s.color} />
                    <polygon points={topPts} fill="#ffffff" fillOpacity={0.28} />
                    {/* Right side bevel shadow */}
                    <polygon points={rightPts} fill={s.color} />
                    <polygon points={rightPts} fill="#000000" fillOpacity={0.22} />
                  </g>
                );
              })}

              {(colsCount <= 10 || idx % Math.ceil(colsCount / 8) === 0 || isToday) && (
                <text
                  x={gx + groupW / 2}
                  y={effH - 10}
                  textAnchor="middle"
                  fontSize={10.5}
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
              <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: s.color }} />
              <span className="text-muted">{s.label}:</span>
              <b className="text-foreground">{(Number(items[hoverIdx][s.key]) || 0).toLocaleString()}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
