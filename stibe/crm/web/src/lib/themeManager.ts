"use client";

import {
  AppearanceMode,
  ChartDisplayMode,
  DEFAULT_THEME_ID,
  getThemeTokens,
  resolveThemeId,
  ThemeId,
} from "@/lib/themes";
import { api } from "@/lib/api";
import { playSound } from "@/lib/sound";

export const STORAGE_KEYS = {
  theme: "naume_theme",
  mode: "theme",
  chartModes: "naume_chart_modes",
} as const;

export function applyThemeTokens(themeId: ThemeId, mode: AppearanceMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const tk = getThemeTokens(themeId, mode);

  root.dataset.theme = themeId;
  root.classList.toggle("dark", mode === "dark");
  root.style.colorScheme = mode;

  root.style.setProperty("--background", tk.background);
  root.style.setProperty("--foreground", tk.foreground);
  root.style.setProperty("--card", tk.card);
  root.style.setProperty("--muted", tk.muted);
  root.style.setProperty("--border", tk.border);
  root.style.setProperty("--subtle", tk.subtle);
  root.style.setProperty("--primary", tk.primary);
  root.style.setProperty("--primary-fg", tk.primaryFg);
  root.style.setProperty("--brand", tk.brand);
  root.style.setProperty("--brand-2", tk.brand2);
  root.style.setProperty("--brand-fg", tk.brandFg);
  root.style.setProperty("--brand-cream", tk.brandCream);
  root.style.setProperty("--hover-bg", tk.hoverBg);
  root.style.setProperty("--active-bg", tk.activeBg);
  root.style.setProperty("--focus-ring", tk.focusRing);
  root.style.setProperty("--success", tk.success);
  root.style.setProperty("--warning", tk.warning);
  root.style.setProperty("--error", tk.error);
  tk.chart.forEach((hex, idx) => root.style.setProperty(`--chart-${idx + 1}`, hex));

  try {
    localStorage.setItem(STORAGE_KEYS.theme, themeId);
    localStorage.setItem(STORAGE_KEYS.mode, mode);
  } catch {
    // ignore storage quota errors in restricted sandboxes
  }

  window.dispatchEvent(new CustomEvent("naume-theme-change", { detail: { theme: themeId, mode } }));
}

export function readStoredAppearance(): { theme: ThemeId; mode: AppearanceMode } {
  if (typeof window === "undefined") {
    return { theme: DEFAULT_THEME_ID, mode: "light" };
  }
  try {
    const theme = resolveThemeId(localStorage.getItem(STORAGE_KEYS.theme));
    const mode: AppearanceMode = localStorage.getItem(STORAGE_KEYS.mode) === "dark" ? "dark" : "light";
    return { theme, mode };
  } catch {
    return { theme: DEFAULT_THEME_ID, mode: "light" };
  }
}

export function setThemeSelection(themeId: ThemeId, persistRemote = true) {
  const { mode } = readStoredAppearance();
  applyThemeTokens(themeId, mode);
  playSound("wipe");
  if (persistRemote) {
    api("/me/preferences", { method: "PATCH", body: { theme: themeId } }).catch(() => {});
  }
}

function buildAmoebaClipKeyframes(cx: number, cy: number, maxRadius: number): Keyframe[] {
  const POINTS = 36;
  const STEPS = 14;
  const frames: Keyframe[] = [];

  for (let s = 0; s <= STEPS; s++) {
    const t = s / STEPS;
    // Cubic ease-out base expansion extended past corners so valleys clear viewport cleanly
    const eased = 1 - Math.pow(1 - t, 2.65);
    const baseR = eased * maxRadius * 1.32;
    // Water-ripple / amoeba lobe wobble swells smoothly mid-transition and settles evenly at start/end
    const swell = Math.sin(Math.PI * Math.min(1, t * 1.04)) * (1 - t * 0.35);
    const phaseA = t * Math.PI * 1.6;
    const phaseB = t * Math.PI * 2.2;
    const pts: string[] = [];

    for (let i = 0; i < POINTS; i++) {
      const a = (i / POINTS) * Math.PI * 2;
      const lobeWave =
        0.22 * Math.sin(3 * a + phaseA) +
        0.15 * Math.cos(5 * a - phaseB) +
        0.09 * Math.sin(7 * a + phaseA * 0.7);
      const r = Math.max(0, baseR * (1 + swell * lobeWave));
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      pts.push(`${px.toFixed(1)}px ${py.toFixed(1)}px`);
    }

    frames.push({ clipPath: `polygon(${pts.join(", ")})` });
  }

  return frames;
}

export function toggleAppearanceWithWipe(
  nextMode: AppearanceMode,
  originEl?: HTMLElement | null,
  persistRemote = true
) {
  const { theme } = readStoredAppearance();
  const commit = () => applyThemeTokens(theme, nextMode);
  playSound("wipe");

  if (persistRemote) {
    api("/me/preferences", { method: "PATCH", body: { mode: nextMode } }).catch(() => {});
  }

  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const startVT = (document as unknown as { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } })
    .startViewTransition;

  if (!startVT || reduced || typeof document === "undefined") {
    commit();
    return;
  }

  let x = window.innerWidth - 40;
  let y = 24;
  if (originEl) {
    const rect = originEl.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  }

  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  const root = document.documentElement;
  root.classList.add("vt-wiping");

  try {
    const transition = startVT.call(document, commit);
    transition.ready
      .then(() => {
        document.documentElement.animate(
          buildAmoebaClipKeyframes(x, y, maxRadius),
          {
            duration: 1850,
            easing: "cubic-bezier(0.32, 0.08, 0.24, 1)",
            fill: "both",
            pseudoElement: "::view-transition-new(root)",
          }
        );
      })
      .catch(() => {});
    transition.finished.finally(() => {
      root.classList.remove("vt-wiping");
    });
  } catch {
    root.classList.remove("vt-wiping");
    commit();
  }
}

export function getStoredChartMode(chartId: string): ChartDisplayMode {
  if (typeof window === "undefined") return "standard";
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.chartModes);
    const parsed = raw ? JSON.parse(raw) : {};
    const m = parsed?.[chartId];
    return m === "dot" || m === "bar3d" ? m : "standard";
  } catch {
    return "standard";
  }
}

export function saveChartMode(chartId: string, mode: ChartDisplayMode) {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.chartModes);
      const parsed = raw ? JSON.parse(raw) : {};
      parsed[chartId] = mode;
      localStorage.setItem(STORAGE_KEYS.chartModes, JSON.stringify(parsed));
    } catch {
      // ignore storage errors
    }
  }
  api("/me/preferences", { method: "PATCH", body: { chartModes: { [chartId]: mode } } }).catch(() => {});
}

export function hydratePreferencesFromServer(uiPrefs?: {
  theme?: string;
  mode?: string;
  chartModes?: Record<string, string>;
} | null) {
  if (!uiPrefs) return;
  const current = readStoredAppearance();
  const nextTheme = uiPrefs.theme ? resolveThemeId(uiPrefs.theme) : current.theme;
  const nextMode: AppearanceMode =
    uiPrefs.mode === "dark" || uiPrefs.mode === "light" ? uiPrefs.mode : current.mode;

  applyThemeTokens(nextTheme, nextMode);

  if (uiPrefs.chartModes && typeof uiPrefs.chartModes === "object") {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.chartModes);
      const merged = { ...(raw ? JSON.parse(raw) : {}), ...uiPrefs.chartModes };
      localStorage.setItem(STORAGE_KEYS.chartModes, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent("naume-chart-modes-sync", { detail: merged }));
    } catch {
      // ignore storage errors
    }
  }
}
