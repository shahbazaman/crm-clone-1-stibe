"use client";

import { useEffect, useRef, useState } from "react";
import { ChartSeriesDef } from "./DotMatrixChart";

export function Bar3DChart({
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
  const padL = 42;
  const padR = 18;
  const padT = 24;
  const padB = 38;
  const colsCount = items.length;
  const minReqW = colsCount * Math.max(54, series.length * 28 + 20) + padL + padR;
  const width = Math.max(containerW, minReqW);
  const plotW = width - padL - padR;
  const plotH = effH - padT - padB;
  const groupW = plotW / Math.max(1, colsCount);
  const depthX = Math.min(11, Math.max(6, groupW * 0.16));
  const depthY = Math.round(depthX * 0.72);

  return (
    <div ref={wrapRef} className="relative w-full overflow-x-auto" data-chart-mode="bar3d">
      <svg
        viewBox={`0 0 ${width} ${effH}`}
        style={{ width: `${width}px`, height: `${effH}px`, minWidth: "100%" }}
        role="img"
        aria-label="3D prism bar chart visualization"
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
          const innerPad = Math.min(8, groupW * 0.12);
          const slotW = (groupW - innerPad * 2) / Math.max(1, series.length);
          const barW = Math.min(58, Math.max(18, slotW - depthX - 3));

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
                fillOpacity={0.5}
              />

              {isToday && (
                <line
                  x1={gx + groupW / 2}
                  y1={padT - 4}
                  x2={gx + groupW / 2}
                  y2={padT + plotH}
                  stroke="var(--brand)"
                  strokeWidth={1.6}
                  strokeDasharray="4 3"
                />
              )}

              {series.map((s, sIdx) => {
                const raw = Math.max(0, Number(row[s.key]) || 0);
                const h = raw > 0 ? Math.max(8, (raw / maxVal) * plotH) : 0;
                const offsetCenter = Math.max(0, (slotW - depthX - barW) / 2);
                const bx = gx + innerPad + sIdx * slotW + offsetCenter;
                const by = padT + plotH - h;
                if (h === 0) return null;

                const topPts = `${bx},${by} ${bx + depthX},${by - depthY} ${bx + barW + depthX},${by - depthY} ${bx + barW},${by}`;
                const rightPts = `${bx + barW},${by} ${bx + barW + depthX},${by - depthY} ${bx + barW + depthX},${by + h - depthY} ${bx + barW},${by + h}`;
                const op = s.isProjected ? 0.58 : isHover ? 1 : 0.94;

                return (
                  <g key={s.key} opacity={op}>
                    <rect
                      x={bx}
                      y={by}
                      width={barW}
                      height={h}
                      fill={s.color}
                      stroke={s.isProjected ? s.color : "none"}
                      strokeDasharray={s.isProjected ? "3 2" : undefined}
                    />
                    <polygon points={topPts} fill={s.color} />
                    <polygon points={topPts} fill="#ffffff" fillOpacity={0.3} />
                    <polygon points={rightPts} fill={s.color} />
                    <polygon points={rightPts} fill="#000000" fillOpacity={0.22} />
                  </g>
                );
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
