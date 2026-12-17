"use client";

import dynamic from "next/dynamic";
import { ReactNode, useEffect, useState } from "react";
import { BarChart2, Box, Grid, Table2 } from "lucide-react";
import { ChartDisplayMode } from "@/lib/themes";
import { getStoredChartMode, saveChartMode } from "@/lib/themeManager";
import { playSound } from "@/lib/sound";
import type { ChartSeriesDef } from "./DotMatrixChart";

const DotMatrixChart = dynamic(
  () => import("./DotMatrixChart").then((m) => m.DotMatrixChart),
  { ssr: false, loading: () => <div className="h-44 animate-pulse rounded-xl bg-subtle/60" /> }
);
const Bar3DChart = dynamic(
  () => import("./Bar3DChart").then((m) => m.Bar3DChart),
  { ssr: false, loading: () => <div className="h-44 animate-pulse rounded-xl bg-subtle/60" /> }
);

export function getTodayLabelCandidates(): string[] {
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  const p = (n: number) => String(n).padStart(2, "0");
  const y = ist.getUTCFullYear();
  const m = p(ist.getUTCMonth() + 1);
  const d = p(ist.getUTCDate());
  const ymd = `${y}-${m}-${d}`;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return [ymd, `${ist.getUTCDate()} ${months[ist.getUTCMonth()]}`, `${y}-${m}`];
}

export function findTodayLabel(data: any[], xKey: string): string | undefined {
  if (!Array.isArray(data) || !data.length) return undefined;
  const candidates = new Set(getTodayLabelCandidates());
  for (const row of data) {
    const val = String(row?.[xKey] ?? "");
    if (candidates.has(val)) return val;
  }
  return undefined;
}

export default function ChartShell({
  chartId,
  data,
  xKey,
  xLabel = "Period",
  series,
  height = 220,
  disabledModes,
  badge,
  children,
}: {
  chartId: string;
  data: any[];
  xKey: string;
  xLabel?: string;
  series: ChartSeriesDef[];
  height?: number;
  disabledModes?: { dot?: string; bar3d?: string };
  badge?: string;
  children: (ctx: { todayLabel?: string }) => ReactNode;
}) {
  const [mode, setMode] = useState<ChartDisplayMode>("standard");
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    setMode(getStoredChartMode(chartId));
    const onSync = (e: Event) => {
      const m = (e as CustomEvent).detail?.[chartId];
      if (m === "standard" || m === "dot" || m === "bar3d") setMode(m);
    };
    window.addEventListener("naume-chart-modes-sync", onSync);
    return () => window.removeEventListener("naume-chart-modes-sync", onSync);
  }, [chartId]);

  const effectiveMode: ChartDisplayMode =
    (mode === "dot" && disabledModes?.dot) || (mode === "bar3d" && disabledModes?.bar3d)
      ? "standard"
      : mode;

  const chooseMode = (next: ChartDisplayMode) => {
    setShowTable(false);
    setMode(next);
    saveChartMode(chartId, next);
    playSound("chartMode");
  };
  const altHeight = Math.max(height, 260);

  const todayLabel = findTodayLabel(data, xKey);
  const disabledReason = disabledModes?.dot || disabledModes?.bar3d || "";

  return (
    <div data-chart-id={chartId} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
          {badge && <span className="chip text-[10px]">{badge}</span>}
          {todayLabel && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-brand">
              <span className="h-1.5 w-1.5 rounded-full bg-brand" /> Today marker
            </span>
          )}
          {disabledReason && (
            <span className="text-[10px] text-muted" title={disabledReason}>
              {disabledReason}
            </span>
          )}
        </div>

        <div className="ml-auto inline-flex items-center gap-0.5 rounded-full border border-border bg-subtle/70 p-0.5">
          <button
            type="button"
            onClick={() => chooseMode("standard")}
            aria-label="Standard chart view"
            aria-pressed={effectiveMode === "standard" && !showTable}
            title="Standard chart"
            className={`grid h-7 w-7 place-items-center rounded-full transition-colors ${
              effectiveMode === "standard" && !showTable
                ? "bg-primary text-primary-fg shadow-2xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            <BarChart2 size={13} />
          </button>

          <button
            type="button"
            disabled={Boolean(disabledModes?.dot)}
            onClick={() => chooseMode("dot")}
            aria-label="Dot matrix chart view"
            aria-pressed={effectiveMode === "dot" && !showTable}
            title={disabledModes?.dot || "Dot Matrix view"}
            className={`grid h-7 w-7 place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
              effectiveMode === "dot" && !showTable
                ? "bg-primary text-primary-fg shadow-2xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Grid size={13} />
          </button>

          <button
            type="button"
            disabled={Boolean(disabledModes?.bar3d)}
            onClick={() => chooseMode("bar3d")}
            aria-label="3D prism bar chart view"
            aria-pressed={effectiveMode === "bar3d" && !showTable}
            title={disabledModes?.bar3d || "3D Bars view"}
            className={`grid h-7 w-7 place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
              effectiveMode === "bar3d" && !showTable
                ? "bg-primary text-primary-fg shadow-2xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Box size={13} />
          </button>

          <button
            type="button"
            onClick={() => {
              playSound("tab");
              setShowTable((s) => !s);
            }}
            aria-label="Toggle accessible data table"
            aria-pressed={showTable}
            title={showTable ? "Show chart" : "Show accessible data table"}
            className={`grid h-7 w-7 place-items-center rounded-full transition-colors ${
              showTable
                ? "bg-brand text-brand-fg shadow-2xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            <Table2 size={13} />
          </button>
        </div>
      </div>

      {!data || !data.length ? (
        <div className="flex items-center justify-center rounded-xl border border-dashed border-border/80 bg-subtle/20 py-10 text-xs text-muted">
          No data available for this period.
        </div>
      ) : showTable ? (
        <div className="max-h-64 overflow-auto rounded-xl border border-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-subtle/60">
              <tr>
                <th className="px-3 py-2 font-semibold text-muted">{xLabel}</th>
                {series.map((s) => (
                  <th key={s.key} className="px-3 py-2 text-right font-semibold text-muted">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {data.map((row, idx) => (
                <tr key={String(row?.[xKey] ?? idx)} className="hover:bg-hover-bg/40">
                  <td className="px-3 py-1.5 font-medium text-foreground">{String(row?.[xKey] ?? "—")}</td>
                  {series.map((s) => (
                    <td key={s.key} className="px-3 py-1.5 text-right font-mono tabular-nums text-foreground">
                      {(Number(row?.[s.key]) || 0).toLocaleString()}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : effectiveMode === "dot" ? (
        <DotMatrixChart data={data} xKey={xKey} series={series} height={altHeight} todayLabel={todayLabel} />
      ) : effectiveMode === "bar3d" ? (
        <Bar3DChart data={data} xKey={xKey} series={series} height={altHeight} todayLabel={todayLabel} />
      ) : (
        children({ todayLabel })
      )}
    </div>
  );
}
