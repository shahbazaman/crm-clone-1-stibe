"use client";
import { useState } from "react";
import { Sparkles, Send, X, ChevronRight, ChevronLeft } from "lucide-react";

const SUGGEST = [
  "Campaign performance overview",
  "Best agent by conversion rate?",
  "Pipeline health check",
  "WhatsApp engagement summary",
];

function NaumeClayBotIcon({ className = "h-7 w-7", idSuffix = "fab" }: { className?: string; idSuffix?: string }) {
  const headId = `clay-head-${idSuffix}`;
  const earId = `clay-ear-${idSuffix}`;
  const visorId = `clay-visor-${idSuffix}`;
  return (
    <svg viewBox="0 0 36 36" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={headId} cx="35%" cy="25%" r="75%">
          <stop offset="0%" stopColor="#FFF8F0" />
          <stop offset="55%" stopColor="#EFE3D5" />
          <stop offset="100%" stopColor="#CDB8A3" />
        </radialGradient>
        <linearGradient id={earId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FCA5A5" />
          <stop offset="100%" stopColor="#B91C1C" />
        </linearGradient>
        <linearGradient id={visorId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#27272A" />
          <stop offset="100%" stopColor="#09090B" />
        </linearGradient>
      </defs>
      {/* Antenna stem & clay sphere */}
      <rect x="16.5" y="4.5" width="3" height="5" rx="1.5" fill="#E5D5C5" />
      <circle cx="18" cy="4.2" r="2.6" fill={`url(#${earId})`} />
      <circle cx="17.1" cy="3.4" r="0.85" fill="#FFFFFF" fillOpacity="0.7" />
      {/* Clay side ears */}
      <rect x="2.5" y="15.5" width="4.5" height="9" rx="2.2" fill={`url(#${earId})`} />
      <rect x="29" y="15.5" width="4.5" height="9" rx="2.2" fill={`url(#${earId})`} />
      {/* Plush 3D rounded clay head */}
      <rect x="6" y="8.5" width="24" height="20.5" rx="10" fill={`url(#${headId})`} />
      {/* Top glossy clay highlight */}
      <ellipse cx="14.5" cy="11.6" rx="5.5" ry="1.6" fill="#FFFFFF" fillOpacity="0.75" />
      {/* Visor display */}
      <rect x="9.2" y="13.5" width="17.6" height="10.2" rx="5.1" fill={`url(#${visorId})`} />
      {/* Glowing clay eyes */}
      <circle cx="14.2" cy="18.3" r="1.9" fill="#38BDF8" />
      <circle cx="21.8" cy="18.3" r="1.9" fill="#38BDF8" />
      <circle cx="13.6" cy="17.7" r="0.65" fill="#FFFFFF" />
      <circle cx="21.2" cy="17.7" r="0.65" fill="#FFFFFF" />
      {/* Warm smile */}
      <path d="M15.6 21.4c.7.65 1.55.95 2.4.95s1.7-.3 2.4-.95" stroke="#FBBF24" strokeWidth="1.5" strokeLinecap="round" />
      {/* Clay base neck / shadow */}
      <rect x="12.5" y="30" width="11" height="2.8" rx="1.4" fill="#D6C4B2" />
    </svg>
  );
}

export default function Enceladus() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [msgs, setMsgs] = useState<{ role: "user" | "assistant"; content: string; sources?: { title: string; category: string }[] }[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (t: string) => {
    if (!t.trim() || busy) return;
    const history = msgs.map((m) => ({ role: m.role, content: m.content }));
    const next = [...msgs, { role: "user" as const, content: t }];
    setMsgs(next);
    setQ("");
    setBusy(true);
    try {
      const resp = await fetch("/api/v1/crm/ai/chat/stream", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
        body: JSON.stringify({ message: t, history }),
      });
      if (resp.status === 401) {
        location.href = "/login";
        return;
      }
      const ctype = resp.headers.get("content-type") || "";
      if (!resp.ok || !ctype.includes("text/event-stream") || !resp.body) {
        const j = await resp.json().catch(() => ({}));
        throw new Error(j.error || "AI request failed");
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let evtName = "message";
      let accText = "";
      let accSources: { title: string; category: string }[] = [];
      let streamErr = "";
      setMsgs([...next, { role: "assistant", content: "", sources: [] }]);

      const handleFrame = (name: string, raw: string) => {
        try {
          const data = JSON.parse(raw);
          if (name === "sources" && Array.isArray(data)) {
            accSources = data;
          } else if (name === "delta" && data?.delta) {
            accText += data.delta;
            setBusy(false);
          } else if (name === "done") {
            if (typeof data?.reply === "string" && data.reply) accText = data.reply;
            if (Array.isArray(data?.sources)) accSources = data.sources;
          } else if (name === "error") {
            streamErr = data?.error || "AI stream error";
          }
        } catch {
          // ignore malformed SSE chunk
        }
        setMsgs([
          ...next,
          {
            role: "assistant",
            content: streamErr ? "⚠ " + streamErr : accText || (busy ? "Thinking…" : ""),
            sources: accSources,
          },
        ]);
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          evtName = "message";
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) evtName = line.slice(6).trim();
            else if (line.startsWith("data:")) handleFrame(evtName, line.slice(5).trim());
          }
        }
      }
      if (!accText && !streamErr) {
        setMsgs([...next, { role: "assistant", content: "No response received.", sources: accSources }]);
      }
    } catch (e: any) {
      setMsgs([...next, { role: "assistant", content: "⚠ " + (e?.message || "AI error") }]);
    }
    setBusy(false);
  };

  return (
    <>
      {hidden ? (
        <button
          onClick={() => setHidden(false)}
          aria-label="Show Naume Bot AI"
          title="Show Naume Bot AI"
          data-sound="modalOpen"
          className="clay-fab fixed bottom-[5.5rem] right-0 z-40 grid h-11 w-7 place-items-center rounded-l-2xl bg-gradient-to-br from-brand to-brand2 text-brand-fg transition-all hover:w-9 md:bottom-6"
        >
          <ChevronLeft size={14} />
        </button>
      ) : (
        <div className="fixed bottom-[5.25rem] right-3 z-40 flex items-center gap-1.5 md:bottom-5 md:right-5">
          <button
            onClick={() => { setOpen(false); setHidden(true); }}
            aria-label="Hide Naume Bot button"
            title="Hide"
            className="clay-chip grid h-6 w-6 place-items-center !rounded-full text-muted transition-all hover:scale-105 hover:text-foreground"
          >
            <ChevronRight size={12} />
          </button>
          <button
            onClick={() => setOpen((o) => !o)}
            aria-label="Naume Bot AI"
            title="Ask Naume Bot AI"
            data-sound={open ? "modalClose" : "modalOpen"}
            className="clay-fab relative grid h-14 w-14 place-items-center rounded-[22px] bg-gradient-to-br from-brand via-brand to-brand2 text-brand-fg transition-all duration-200 hover:-translate-y-0.5 hover:scale-105 active:translate-y-0 active:scale-95"
          >
            <NaumeClayBotIcon className="h-9 w-9 drop-shadow-sm" idSuffix="fab" />
            <Sparkles size={11} className="absolute right-1.5 top-1.5 text-amber-200" />
          </button>
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Naume Bot AI CRM Assistant"
          className="clay-panel animate-dialog fixed bottom-32 right-3 z-40 flex h-[70dvh] max-h-[520px] w-[370px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden md:bottom-22 md:right-5"
        >
          <div className="relative flex items-center justify-between bg-gradient-to-r from-brand to-brand2 px-4 py-3.5 text-brand-fg shadow-[inset_0_3px_8px_rgba(255,255,255,0.28),inset_0_-4px_10px_rgba(0,0,0,0.24)]">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-[15px] bg-white/20 shadow-[inset_0_2px_4px_rgba(255,255,255,0.45),inset_0_-3px_6px_rgba(0,0,0,0.2)] backdrop-blur-xs">
                <NaumeClayBotIcon className="h-7 w-7" idSuffix="hdr" />
              </span>
              <div>
                <div className="flex items-center gap-1.5 text-sm font-bold leading-tight">
                  Naume Bot
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider shadow-[inset_0_1px_2px_rgba(255,255,255,0.45)]">
                    AI
                  </span>
                </div>
                <div className="text-[10.5px] opacity-90">AI CRM Assistant · Knowledge RAG</div>
              </div>
            </div>
            <button
              onClick={() => setOpen(false)}
              data-sound="modalClose"
              aria-label="Close AI chat"
              className="grid h-8 w-8 place-items-center rounded-full bg-white/15 shadow-[inset_0_1px_3px_rgba(255,255,255,0.35)] transition hover:bg-white/25 active:scale-95"
            >
              <X size={15} />
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-auto p-4 text-sm">
            {!msgs.length && (
              <>
                <div className="clay-chip mb-3 flex items-center gap-3 p-3.5">
                  <span className="clay-fab grid h-11 w-11 shrink-0 place-items-center rounded-[16px] bg-gradient-to-br from-brand to-brand2 p-1">
                    <NaumeClayBotIcon className="h-8 w-8" idSuffix="welcome" />
                  </span>
                  <div className="text-xs">
                    <div className="font-bold text-foreground">Hi! I’m Naume Bot</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-muted">
                      AI CRM Assistant · Knowledge RAG. Pick a prompt or ask anything about your leads, calls &amp; docs.
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  {SUGGEST.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s)}
                      className="clay-chip block w-full px-3.5 py-2.5 text-left text-xs font-medium text-foreground transition-all hover:-translate-y-0.5 hover:border-brand/45 active:translate-y-0 active:scale-[0.99]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </>
            )}

            {msgs.map((m, i) => (
              <div
                key={i}
                className={`max-w-[88%] whitespace-pre-wrap px-3.5 py-2.5 text-[13px] leading-relaxed ${
                  m.role === "user"
                    ? "clay-bubble-user ml-auto text-primary-fg"
                    : "clay-bubble-bot text-foreground"
                }`}
              >
                {m.content}
                {m.sources && m.sources.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 border-t border-border/50 pt-1.5">
                    {m.sources.map((s, idx) => (
                      <span
                        key={idx}
                        className="clay-chip inline-flex items-center gap-1 !rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-muted"
                      >
                        KB: {s.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="clay-bubble-bot inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-muted">
                <Sparkles size={12} className="animate-pulse text-brand" /> Thinking…
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(q);
            }}
            className="flex items-center gap-2 border-t border-border/60 bg-subtle/40 p-3"
          >
            <input
              className="clay-well w-full border border-border/60 bg-card px-3.5 py-2 text-xs text-foreground placeholder:text-muted outline-none focus:border-brand"
              placeholder="Ask Naume Bot anything…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <button
              type="submit"
              data-sound="primary"
              className="clay-fab grid h-9 w-9 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-brand to-brand2 text-brand-fg transition-transform hover:scale-105 active:scale-95"
              aria-label="Send"
            >
              <Send size={14} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
