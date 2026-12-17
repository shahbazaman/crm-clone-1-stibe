"use client";

export type SoundKind =
  | "tab"
  | "nav"
  | "click"
  | "primary"
  | "save"
  | "delete"
  | "toggle"
  | "wipe"
  | "modalOpen"
  | "modalClose"
  | "chartMode"
  | "dndDrop"
  | "toast"
  | "error";

let ctx: AudioContext | null = null;
const KEY = "stibe_sound";

export function isSoundOn(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem(KEY) !== "off";
}

export function setSoundOn(on: boolean) {
  if (typeof window !== "undefined") localStorage.setItem(KEY, on ? "on" : "off");
}

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

interface ToneStep {
  freq: number;
  freqEnd?: number;
  dur: number;
  vol: number;
  type?: OscillatorType;
  delay?: number;
}

function tone({ freq, freqEnd, dur, vol, type = "sine", delay = 0 }: ToneStep) {
  const c = getCtx();
  if (!c) return;
  const now = c.currentTime + delay;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (freqEnd && freqEnd !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + dur);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(vol, now + Math.min(0.006, dur * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + dur + 0.015);
}

const RECIPES: Record<SoundKind, ToneStep[]> = {
  // Subtle organic wooden tap for secondary buttons & interactive cards
  click: [
    { freq: 520, freqEnd: 380, dur: 0.032, vol: 0.032, type: "triangle" },
    { freq: 1040, freqEnd: 820, dur: 0.018, vol: 0.012, type: "sine" },
  ],
  // Warm rising pentatonic chime for sidebar/dock route changes
  nav: [
    { freq: 523.25, dur: 0.045, vol: 0.03, type: "sine" },
    { freq: 783.99, dur: 0.065, vol: 0.034, type: "triangle", delay: 0.03 },
  ],
  // Crisp glass switch tick for tabs, filters, table toggle
  tab: [
    { freq: 784, dur: 0.03, vol: 0.028, type: "triangle" },
    { freq: 987.77, dur: 0.04, vol: 0.024, type: "sine", delay: 0.022 },
  ],
  // Confident marimba pop for primary CTA / submit / send buttons
  primary: [
    { freq: 587.33, dur: 0.045, vol: 0.034, type: "triangle" },
    { freq: 880, dur: 0.065, vol: 0.032, type: "sine", delay: 0.032 },
  ],
  // Satisfying two-chord resolution for saves & completed tasks
  save: [
    { freq: 587.33, dur: 0.055, vol: 0.036, type: "triangle" },
    { freq: 880, dur: 0.07, vol: 0.036, type: "sine", delay: 0.045 },
    { freq: 1174.66, dur: 0.095, vol: 0.03, type: "sine", delay: 0.085 },
  ],
  // Gentle tactile snap for checkboxes & switches
  toggle: [
    { freq: 620, freqEnd: 880, dur: 0.032, vol: 0.03, type: "sine" },
    { freq: 1240, dur: 0.018, vol: 0.012, type: "triangle", delay: 0.018 },
  ],
  // Airy sweep + shimmer for dark/light theme wipe & palette switch
  wipe: [
    { freq: 392, freqEnd: 784, dur: 0.09, vol: 0.032, type: "sine" },
    { freq: 1046.5, dur: 0.08, vol: 0.024, type: "triangle", delay: 0.05 },
  ],
  // Soft ascending bell for drawers & modals opening
  modalOpen: [
    { freq: 440, dur: 0.04, vol: 0.028, type: "sine" },
    { freq: 659.25, dur: 0.06, vol: 0.03, type: "triangle", delay: 0.028 },
  ],
  // Gentle downward feather note for dismissing modals/drawers
  modalClose: [
    { freq: 587.33, freqEnd: 415, dur: 0.045, vol: 0.024, type: "sine" },
  ],
  // Harmonic morph tone for Dot Matrix / 3D Bars / Standard chart switching
  chartMode: [
    { freq: 493.88, dur: 0.035, vol: 0.028, type: "triangle" },
    { freq: 739.99, dur: 0.05, vol: 0.028, type: "sine", delay: 0.026 },
    { freq: 987.77, dur: 0.06, vol: 0.022, type: "sine", delay: 0.052 },
  ],
  // Tactile magnetic lock pop for Kanban / Calendar drag-and-drop reschedule
  dndDrop: [
    { freq: 349.23, freqEnd: 523.25, dur: 0.05, vol: 0.038, type: "triangle" },
    { freq: 783.99, dur: 0.065, vol: 0.03, type: "sine", delay: 0.035 },
  ],
  // Light notification ping
  toast: [
    { freq: 880, dur: 0.055, vol: 0.028, type: "sine" },
    { freq: 1318.5, dur: 0.075, vol: 0.022, type: "sine", delay: 0.04 },
  ],
  // Subtle cautious descending dual-tone for destructive actions
  delete: [
    { freq: 340, freqEnd: 240, dur: 0.05, vol: 0.034, type: "triangle" },
    { freq: 220, freqEnd: 170, dur: 0.06, vol: 0.028, type: "sine", delay: 0.038 },
  ],
  // Low gentle warning double-buzz
  error: [
    { freq: 240, dur: 0.06, vol: 0.034, type: "sawtooth" },
    { freq: 196, dur: 0.075, vol: 0.03, type: "triangle", delay: 0.055 },
  ],
};

export function playSound(kind: SoundKind = "click") {
  if (!isSoundOn()) return;
  try {
    const steps = RECIPES[kind] || RECIPES.click;
    for (const step of steps) tone(step);
  } catch {
    // Ignore AudioContext block before first user interaction
  }
}

export function inferSoundForElement(el: HTMLElement): SoundKind | null {
  const explicit = el.closest("[data-sound]")?.getAttribute("data-sound") as SoundKind | null;
  if (explicit && explicit in RECIPES) return explicit;
  if (el.closest(".crm-nav-link")) return "nav";
  const tab = el.closest('[role="tab"], .chip');
  if (tab) return "tab";
  const btn = el.closest("button, a.btn, [role='button']") as HTMLElement | null;
  if (btn) {
    const cls = btn.className || "";
    const txt = (btn.getAttribute("aria-label") || btn.textContent || "").toLowerCase();
    if (/delete|trash|remove|disconnect/.test(txt) || cls.includes("text-red") || cls.includes("bg-red")) {
      return "delete";
    }
    if (cls.includes("btn-brand") || cls.includes("bg-primary") || /\b(save|create|send|confirm|submit|sync|add)\b/.test(txt)) {
      return "primary";
    }
    return "click";
  }
  if (el.closest('input[type="checkbox"], input[type="radio"], [role="switch"]')) return "toggle";
  if (el.closest(".bento-interactive")) return "click";
  return null;
}
