"use client";

export type SoundKind = "tab" | "click" | "save" | "delete" | "toggle";

let ctx: AudioContext | null = null;
function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (localStorage.getItem("stibe_sound") === "off") return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx?.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function tone(freq: number, endFreq: number, dur: number, type: OscillatorType = "sine", gainVal = 0.045, delay = 0) {
  const c = getCtx();
  if (!c) return;
  const now = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(gainVal, now + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(now);
  osc.stop(now + dur + 0.01);
}

export function playSound(kind: SoundKind) {
  try {
    switch (kind) {
      case "tab":
        tone(560, 760, 0.045, "sine", 0.04);
        break;
      case "click":
        tone(390, 470, 0.035, "triangle", 0.032);
        break;
      case "toggle":
        tone(480, 640, 0.045, "sine", 0.035);
        break;
      case "save":
        tone(523.25, 523.25, 0.08, "sine", 0.045, 0);
        tone(659.25, 659.25, 0.09, "sine", 0.045, 0.06);
        tone(783.99, 783.99, 0.14, "sine", 0.04, 0.12);
        break;
      case "delete":
        tone(340, 210, 0.11, "triangle", 0.045, 0);
        tone(220, 150, 0.1, "sine", 0.03, 0.07);
        break;
    }
  } catch {
    // ignore audio errors
  }
}

export const isSoundOn = () => typeof window === "undefined" || localStorage.getItem("stibe_sound") !== "off";
export const setSoundOn = (on: boolean) => {
  if (typeof window !== "undefined") localStorage.setItem("stibe_sound", on ? "on" : "off");
};
