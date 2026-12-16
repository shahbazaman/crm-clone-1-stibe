"use client";
import { useEffect, useRef, useState } from "react";
import { Play, Pause, Download } from "lucide-react";
import { api } from "@/lib/api";

export default function AudioPlayer({
  id,
  onTime,
  seekRequest,
}: {
  id: string;
  onTime?: (sec: number) => void;
  seekRequest?: { sec: number; seq: number } | null;
}) {
  const [src, setSrc] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [total, setTotal] = useState(0);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (src) URL.revokeObjectURL(src);
    };
  }, [src]);

  useEffect(() => {
    if (!seekRequest || !audioRef.current) return;
    audioRef.current.currentTime = Math.max(0, seekRequest.sec);
    setCur(Math.max(0, seekRequest.sec));
    onTime?.(Math.max(0, seekRequest.sec));
  }, [seekRequest?.seq]);

  const loadAndPlay = async () => {
    setErr("");
    setLoading(true);
    try {
      const blob = await api<Blob>(`/calls/${id}/recording`, { raw: true });
      const url = URL.createObjectURL(blob);
      setSrc(url);
      setTimeout(() => {
        audioRef.current?.play().catch(() => {});
      }, 60);
    } catch (e: any) {
      setErr(e.message || "Unavailable");
    } finally {
      setLoading(false);
    }
  };

  if (!src) {
    return (
      <button
        type="button"
        disabled={loading}
        className="btn btn-ghost h-8 shrink-0 whitespace-nowrap px-2.5 text-xs"
        onClick={loadAndPlay}
      >
        <Play size={12} />
        <span>{loading ? "Loading…" : err || "Load recording"}</span>
      </button>
    );
  }

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-subtle/40 px-2.5 py-1.5 text-xs">
      <audio
        ref={audioRef}
        src={src}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCur(t);
          onTime?.(t);
        }}
        onLoadedMetadata={(e) => setTotal(e.currentTarget.duration || 0)}
      />
      <button
        type="button"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => (playing ? audioRef.current?.pause() : audioRef.current?.play())}
        className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full bg-zinc-950 text-white shadow-xs transition-opacity hover:opacity-90 dark:bg-white dark:text-zinc-950"
      >
        {playing ? <Pause size={13} /> : <Play size={13} />}
      </button>
      <input
        type="range"
        min={0}
        max={total || 100}
        value={cur}
        onChange={(e) => {
          const t = Number(e.target.value);
          if (audioRef.current) audioRef.current.currentTime = t;
          setCur(t);
        }}
        className="h-1.5 w-24 accent-zinc-950 dark:accent-white sm:w-32"
        aria-label="Audio scrubber"
      />
      <span className="font-mono text-[10px] text-muted tabular-nums">
        {fmt(cur)} / {fmt(total)}
      </span>
      <div className="flex items-center gap-0.5">
        {([1, 1.5, 2] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => {
              setRate(r);
              if (audioRef.current) audioRef.current.playbackRate = r;
            }}
            className={`cursor-pointer rounded-md px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
              rate === r ? "bg-foreground text-card" : "text-muted hover:bg-subtle hover:text-foreground"
            }`}
          >
            {r}x
          </button>
        ))}
      </div>
      <a
        href={src}
        download={`call-${id}.m4a`}
        title="Download recording"
        aria-label="Download recording"
        className="ml-auto grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-foreground"
      >
        <Download size={13} />
      </a>
    </div>
  );
}
