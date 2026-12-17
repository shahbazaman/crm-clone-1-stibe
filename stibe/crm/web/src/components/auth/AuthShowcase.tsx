"use client";
import { useEffect, useRef, useState } from "react";
import Sphere3D from "./Sphere3D";
import LoginForm from "./LoginForm";
import ForgotForm from "./ForgotForm";

export type AuthMode = "login" | "forgot";

interface AuthShowcaseProps {
  initialMode?: AuthMode;
}

const SWEEP_MS = 860;

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Generates an organic C1-continuous S-curve wave polygon inside a 1000x600 SVG viewBox:
 * p = 0   -> branded panel on the LEFT (~48%), sweeping concave/convex S-curve right boundary
 * p = 0.5 -> wave swells organically across 100% of card width, covering both halves
 * p = 1   -> branded panel on the RIGHT (~48%), mirrored S-curve left boundary
 */
function buildWavePath(p: number, rimOffset = 0): string {
  // Left boundary moves only after p >= 0.44
  const uRaw = Math.max(0, Math.min(1, (p - 0.44) / 0.56));
  const u = easeInOutCubic(uRaw);
  const lxTop = p <= 0.44 ? 0 : lerp(0, 515 - rimOffset, u);
  const lMidX = p <= 0.44 ? 0 : lerp(0, 535 - rimOffset, u);
  const lxBot = p <= 0.44 ? 0 : lerp(0, 505 - rimOffset, u);
  const lSlope = p <= 0.44 ? 0 : lerp(0, 88, u);
  const lBulgeTop = p <= 0.44 ? 0 : lerp(0, 425 - rimOffset, u);
  const lBulgeBot = p <= 0.44 ? 0 : lerp(0, 585 - rimOffset, u);

  // Right boundary expands across full card during p <= 0.56
  const vRaw = Math.max(0, Math.min(1, p / 0.56));
  const v = easeInOutCubic(vRaw);
  const rxTop = p >= 0.56 ? 1000 : lerp(485 + rimOffset, 1080, v);
  const rMidX = p >= 0.56 ? 1000 : lerp(465 + rimOffset, 1140, v);
  const rxBot = p >= 0.56 ? 1000 : lerp(495 + rimOffset, 1080, v);
  const rSlope = p >= 0.56 ? 0 : lerp(88, 120, Math.sin(v * Math.PI));
  const rBulgeTop = p >= 0.56 ? 1000 : lerp(575 + rimOffset, 1160, v);
  const rBulgeBot = p >= 0.56 ? 1000 : lerp(415 + rimOffset, 1080, v);

  return [
    `M ${lxTop.toFixed(1)} 0`,
    `L ${rxTop.toFixed(1)} 0`,
    `C ${rBulgeTop.toFixed(1)} 105, ${(rMidX - rSlope).toFixed(1)} 210, ${rMidX.toFixed(1)} 305`,
    `C ${(rMidX + rSlope).toFixed(1)} 400, ${rBulgeBot.toFixed(1)} 505, ${rxBot.toFixed(1)} 600`,
    `L ${lxBot.toFixed(1)} 600`,
    `C ${lBulgeBot.toFixed(1)} 505, ${(lMidX + lSlope).toFixed(1)} 400, ${lMidX.toFixed(1)} 305`,
    `C ${(lMidX - lSlope).toFixed(1)} 210, ${lBulgeTop.toFixed(1)} 105, ${lxTop.toFixed(1)} 0 Z`,
  ].join(" ");
}

export default function AuthShowcase({ initialMode = "login" }: AuthShowcaseProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [visibleForm, setVisibleForm] = useState<AuthMode>(initialMode);
  const [sweeping, setSweeping] = useState(false);

  const mainWaveRef = useRef<SVGPathElement>(null);
  const rimWaveRef = useRef<SVGPathElement>(null);
  const progressRef = useRef<number>(initialMode === "forgot" ? 1 : 0);
  const rafRef = useRef<number>(0);

  const switchMode = (target: AuthMode) => {
    if (target === mode || sweeping) return;
    setMode(target);

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    if (reducedMotion) {
      const endP = target === "forgot" ? 1 : 0;
      progressRef.current = endP;
      mainWaveRef.current?.setAttribute("d", buildWavePath(endP));
      rimWaveRef.current?.setAttribute("d", buildWavePath(endP, 20));
      setVisibleForm(target);
      return;
    }

    setSweeping(true);
    const startP = progressRef.current;
    const endP = target === "forgot" ? 1 : 0;
    const startTime = performance.now();
    let swapped = false;

    const tick = (now: number) => {
      const raw = Math.min(1, (now - startTime) / SWEEP_MS);
      const curP = lerp(startP, endP, raw);
      progressRef.current = curP;

      mainWaveRef.current?.setAttribute("d", buildWavePath(curP));
      rimWaveRef.current?.setAttribute("d", buildWavePath(curP, 22));

      if (!swapped && raw >= 0.48) {
        swapped = true;
        setVisibleForm(target);
      }

      if (raw < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setSweeping(false);
      }
    };

    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const isForgot = mode === "forgot";
  const initialP = initialMode === "forgot" ? 1 : 0;

  return (
    <div
      className="relative flex min-h-[100dvh] w-full flex-col items-stretch justify-center overflow-x-hidden md:items-center md:p-6 lg:p-8"
      style={{
        background:
          "radial-gradient(circle at 18% 15%, rgba(165, 81, 63, 0.55) 0%, transparent 45%), radial-gradient(circle at 85% 85%, rgba(235, 222, 205, 0.14) 0%, transparent 42%), linear-gradient(135deg, #270D09 0%, #4E2018 38%, #7B392D 74%, #38130D 100%)",
      }}
    >
      {/* Subtle abstract circular lighting patterns on outer backdrop */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 800"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none fixed inset-0 hidden h-full w-full opacity-25 md:block"
        fill="none"
      >
        <circle cx="150" cy="120" r="240" stroke="#EBDECD" strokeOpacity="0.14" strokeWidth="1" />
        <circle cx="150" cy="120" r="160" stroke="#EBDECD" strokeOpacity="0.1" strokeWidth="1" strokeDasharray="6 6" />
        <circle cx="1050" cy="680" r="280" stroke="#EBDECD" strokeOpacity="0.14" strokeWidth="1" />
        <circle cx="1050" cy="680" r="190" stroke="#EBDECD" strokeOpacity="0.1" strokeWidth="1" />
      </svg>

      {/* Main unified authentication card */}
      <div className="animate-auth-card relative flex w-full flex-1 flex-col overflow-hidden bg-white text-zinc-900 md:min-h-[600px] md:max-w-[1000px] md:flex-none md:rounded-[20px] md:shadow-[0_32px_80px_-14px_rgba(20,5,3,0.65)]">
        {/* ==================== MOBILE & TABLET HEADER (< md) ==================== */}
        <div
          className="relative overflow-hidden px-6 pb-12 pt-7 text-white md:hidden"
          style={{
            background:
              "radial-gradient(circle at 85% 20%, #A5513F 0%, #7B392D 58%, #471A13 100%)",
          }}
        >
          <Sphere3D size={115} className="absolute -bottom-10 -left-7" floatClass="animate-sphere-2" opacity={0.85} />
          <Sphere3D size={72} className="absolute bottom-4 right-5" floatClass="animate-sphere-1" opacity={0.75} />

          <div className="relative z-10 flex items-center gap-2.5">
            <img src="/icon.png" width={32} height={32} className="rounded-[28%] ring-1 ring-[#EBDECD]/35" alt="Naume CRM" />
            <span className="text-base font-bold tracking-tight">
              Naume <span className="text-[#EBDECD]">CRM</span>
            </span>
          </div>

          <div className="relative z-10 mt-6">
            <h2 className="text-2xl font-extrabold uppercase tracking-tight">
              {isForgot ? "Reset Access" : "Welcome Back"}
            </h2>
            <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[#EBDECD]/90">
              {isForgot ? "Back to your team in seconds" : "Your team’s pipeline. In one place"}
            </p>
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-white/80">
              {isForgot
                ? "Enter your work email and we will send a secure reset link straight to your inbox."
                : "Your work and leads start right here. Sign in, pick up and stay ahead on every call."}
            </p>
          </div>

          {/* Organic curved divider on mobile */}
          <svg
            aria-hidden="true"
            viewBox="0 0 400 40"
            preserveAspectRatio="none"
            className="pointer-events-none absolute -bottom-px left-0 h-8 w-full"
          >
            <path d="M0 16 C 110 44, 270 -8, 400 20 L 400 40 L 0 40 Z" fill="#ffffff" />
          </svg>
        </div>

        {/* ==================== FORM LAYER (DESKTOP + MOBILE) ==================== */}
        <div
          className={`relative z-0 flex flex-1 items-center transition-all duration-300 ${
            sweeping ? "pointer-events-none opacity-85" : "opacity-100"
          }`}
        >
          <div
            className={`w-full px-6 py-7 sm:px-10 md:w-[54%] md:px-12 md:py-10 ${
              visibleForm === "forgot" ? "md:mr-auto" : "md:ml-auto"
            }`}
          >
            <div className={visibleForm === "login" ? "block" : "hidden"}>
              <LoginForm onForgot={() => switchMode("forgot")} />
            </div>
            <div className={visibleForm === "forgot" ? "block" : "hidden"}>
              <ForgotForm onBackToLogin={() => switchMode("login")} />
            </div>
          </div>
        </div>

        {/* ==================== DESKTOP ORGANIC CURVED OVERLAY + 3D SPHERES (md+) ==================== */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 hidden md:block">
          <svg
            viewBox="0 0 1000 600"
            preserveAspectRatio="none"
            className="h-full w-full drop-shadow-[0_12px_32px_rgba(45,14,10,0.28)]"
          >
            <defs>
              <linearGradient id="naume-wave-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#652A20" />
                <stop offset="48%" stopColor="#7B392D" />
                <stop offset="100%" stopColor="#A5513F" />
              </linearGradient>
              <linearGradient id="naume-rim-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#EBDECD" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#A5513F" stopOpacity="0.32" />
              </linearGradient>
            </defs>
            <path ref={rimWaveRef} d={buildWavePath(initialP, 22)} fill="url(#naume-rim-grad)" />
            <path ref={mainWaveRef} d={buildWavePath(initialP, 0)} fill="url(#naume-wave-grad)" />
          </svg>

          {/* Animated 3D spheres gliding inside the curved Maroon/Terracotta field (percent-positioned for desktop + tablet) */}
          <div className="absolute inset-0 overflow-hidden">
            {/* Large bottom corner sphere */}
            <div
              className={`absolute -bottom-16 transition-[left,transform] duration-[860ms] ease-[cubic-bezier(0.76,0,0.24,1)] ${
                isForgot ? "left-[83%] -translate-y-2 scale-95" : "-left-[4%] translate-y-0 scale-100"
              }`}
            >
              <Sphere3D size={210} floatClass="animate-sphere-2" tilt={-20} opacity={0.96} />
            </div>

            {/* Medium lower-center sphere */}
            <div
              className={`absolute transition-[left,bottom,transform] duration-[860ms] ease-[cubic-bezier(0.76,0,0.24,1)] ${
                isForgot ? "bottom-[136px] left-[56%] scale-110" : "bottom-[84px] left-[22%] scale-100"
              }`}
            >
              <Sphere3D size={118} floatClass="animate-sphere-1" tilt={16} opacity={0.9} />
            </div>

            {/* Small accent lower-edge sphere */}
            <div
              className={`absolute bottom-5 transition-[left,transform] duration-[860ms] ease-[cubic-bezier(0.76,0,0.24,1)] ${
                isForgot ? "left-[57%] translate-y-1 scale-90" : "left-[35%] translate-y-0 scale-100"
              }`}
            >
              <Sphere3D size={66} floatClass="animate-sphere-3" tilt={-10} opacity={0.78} />
            </div>
          </div>
        </div>

        {/* ==================== DESKTOP WELCOME CONTENT LAYER (z-20) ==================== */}
        <div className="pointer-events-none absolute inset-0 z-20 hidden md:flex">
          {/* Login Welcome Copy (Left Side) */}
          <div
            className={`flex w-[44%] flex-col justify-between p-10 text-white transition-all duration-500 ${
              mode === "login" && !sweeping
                ? "translate-x-0 opacity-100"
                : "-translate-x-6 opacity-0"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <img
                src="/icon.png"
                width={34}
                height={34}
                className="rounded-[28%] ring-1 ring-[#EBDECD]/35"
                alt="Naume CRM"
              />
              <span className="text-base font-bold tracking-tight">
                Naume <span className="text-[#EBDECD]">CRM</span>
              </span>
            </div>

            <div className="mt-10 mb-auto">
              <h2 className="text-[30px] font-extrabold uppercase leading-tight tracking-tight">
                Welcome Back
              </h2>
              <p className="mt-2 text-xs font-bold uppercase tracking-[0.14em] text-[#EBDECD]/90">
                Your team’s pipeline. In one place
              </p>
              <p className="mt-3.5 max-w-[300px] text-[13px] leading-relaxed text-white/80">
                Your work and leads start right here. Sign in, pick up and stay ahead on every call.
              </p>
            </div>

            <div className="text-[11px] font-medium text-[#EBDECD]/60">© Naume CRM</div>
          </div>

          {/* Forgot Password Welcome Copy (Right Side) */}
          <div
            className={`ml-auto flex w-[44%] flex-col justify-between p-10 text-right text-white transition-all duration-500 ${
              mode === "forgot" && !sweeping
                ? "translate-x-0 opacity-100"
                : "translate-x-6 opacity-0"
            }`}
          >
            <div className="flex items-center justify-end gap-2.5">
              <img
                src="/icon.png"
                width={34}
                height={34}
                className="rounded-[28%] ring-1 ring-[#EBDECD]/35"
                alt="Naume CRM"
              />
              <span className="text-base font-bold tracking-tight">
                Naume <span className="text-[#EBDECD]">CRM</span>
              </span>
            </div>

            <div className="mt-10 mb-auto">
              <h2 className="text-[30px] font-extrabold uppercase leading-tight tracking-tight">
                Reset Access
              </h2>
              <p className="mt-2 text-xs font-bold uppercase tracking-[0.14em] text-[#EBDECD]/90">
                Back to your team in seconds
              </p>
              <p className="ml-auto mt-3.5 max-w-[300px] text-[13px] leading-relaxed text-white/80">
                Enter your work email and follow the secure one-hour recovery link sent to your inbox.
              </p>
            </div>

            <div className="text-[11px] font-medium text-[#EBDECD]/60">© Naume CRM</div>
          </div>
        </div>
      </div>
    </div>
  );
}
