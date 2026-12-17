"use client";
import { useId } from "react";

interface Sphere3DProps {
  size: number;
  className?: string;
  opacity?: number;
  tilt?: number;
  floatClass?: string;
}

/** Lightweight glossy 3D sphere with curved latitude/longitude lines in Naume Maroon/Terracotta/Cream tones. */
export default function Sphere3D({
  size,
  className = "",
  opacity = 0.92,
  tilt = -18,
  floatClass = "animate-sphere-1",
}: Sphere3DProps) {
  const uid = useId().replace(/:/g, "");
  const gradId = `sph-g-${uid}`;
  const specId = `sph-s-${uid}`;
  const clipId = `sph-c-${uid}`;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none will-change-transform ${className}`}
      style={{ width: size, height: size, opacity }}
    >
      <div
        className={`h-full w-full rounded-full ${floatClass}`}
        style={{
          boxShadow:
            "0 24px 48px -12px rgba(26, 8, 5, 0.55), inset 0 -10px 24px rgba(34, 9, 6, 0.45)",
        }}
      >
        <svg viewBox="0 0 200 200" className="h-full w-full overflow-visible" fill="none">
          <defs>
            <radialGradient id={gradId} cx="32%" cy="28%" r="72%" fx="28%" fy="24%">
              <stop offset="0%" stopColor="#F5EAE0" />
              <stop offset="16%" stopColor="#D78471" />
              <stop offset="48%" stopColor="#A5513F" />
              <stop offset="78%" stopColor="#7B392D" />
              <stop offset="100%" stopColor="#3B140E" />
            </radialGradient>
            <radialGradient id={specId} cx="28%" cy="24%" r="36%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.72" />
              <stop offset="55%" stopColor="#EBDECD" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#EBDECD" stopOpacity="0" />
            </radialGradient>
            <clipPath id={clipId}>
              <circle cx="100" cy="100" r="98" />
            </clipPath>
          </defs>

          {/* Base glossy 3D sphere */}
          <circle cx="100" cy="100" r="98" fill={`url(#${gradId})`} />

          {/* Curved latitude & longitude wireframe grid */}
          <g
            clipPath={`url(#${clipId})`}
            transform={`rotate(${tilt} 100 100)`}
            stroke="#EBDECD"
            strokeWidth="1.05"
            strokeOpacity="0.26"
          >
            {/* Longitude meridians */}
            <ellipse cx="100" cy="100" rx="22" ry="98" />
            <ellipse cx="100" cy="100" rx="52" ry="98" />
            <ellipse cx="100" cy="100" rx="78" ry="98" />
            <line x1="100" y1="2" x2="100" y2="198" />
            {/* Latitude parallels */}
            <ellipse cx="100" cy="100" rx="98" ry="22" />
            <ellipse cx="100" cy="100" rx="98" ry="52" />
            <ellipse cx="100" cy="100" rx="98" ry="78" />
            <path d="M 16 44 Q 100 66 184 44" strokeOpacity="0.22" />
            <path d="M 16 156 Q 100 134 184 156" strokeOpacity="0.22" />
          </g>

          {/* Glossy upper-left reflection & crisp edge rim */}
          <circle cx="100" cy="100" r="98" fill={`url(#${specId})`} />
          <circle cx="100" cy="100" r="97.5" stroke="#EBDECD" strokeOpacity="0.22" strokeWidth="1" />
        </svg>
      </div>
    </div>
  );
}
