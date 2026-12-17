"use client";
import { useState } from "react";
import { Sparkles, Send, X, ChevronRight, ChevronLeft } from "lucide-react";

const SUGGEST = [
  "Campaign performance overview",
  "Best agent by conversion rate?",
  "Pipeline health check",
  "WhatsApp engagement summary",
];

function NaumeBotLogo({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v3" />
      <circle cx="12" cy="2.5" r="1.1" fill="currentColor" stroke="none" />
      <rect x="4" y="6" width="16" height="12" rx="5" />
      <path d="M2 11v2" />
      <path d="M22 11v2" />
      <circle cx="9.2" cy="11.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="14.8" cy="11.5" r="1.2" fill="currentColor" stroke="none" />
      <path d="M9.5 14.8c.7.7 1.5 1 2.5 1s1.8-.3 2.5-1" />
      <path d="M8.5 21h7" />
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
          className="fixed bottom-[4.75rem] right-0 z-40 grid h-10 w-6 place-items-center rounded-l-full bg-brand text-cream shadow-md transition-all hover:w-8 md:bottom-6"
        >
          <ChevronLeft size={14} />
        </button>
      ) : (
        <div className="fixed bottom-[4.5rem] right-3 z-40 flex items-center gap-1 md:bottom-5 md:right-5">
          <button
            onClick={() => { setOpen(false); setHidden(true); }}
            aria-label="Hide Naume Bot button"
            title="Hide"
            className="grid h-6 w-6 place-items-center rounded-full border border-border bg-card text-muted shadow-sm transition-colors hover:bg-subtle hover:text-foreground"
          >
            <ChevronRight size={12} />
          </button>
          <button
            onClick={() => setOpen((o) => !o)}
            aria-label="Naume Bot AI"
            title="Ask Naume Bot AI"
            className="relative grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-[#7B392D] to-[#A5513F] text-[#EBDECD] shadow-lg ring-2 ring-[#EBDECD]/35 transition-all duration-200 hover:scale-105 hover:brightness-110 active:scale-95"
          >
            <NaumeBotLogo className="h-6 w-6" />
            <Sparkles size={10} className="absolute right-2 top-2 text-[#EBDECD]" />
          </button>
        </div>
      )}

      {open && (
        <div className="bento animate-dialog fixed bottom-32 right-3 z-40 flex h-[70dvh] max-h-[500px] w-[360px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden shadow-2xl md:bottom-20 md:right-5">
          <div className="flex items-center justify-between bg-gradient-to-r from-[#7B392D] to-[#A5513F] px-4 py-3 text-cream">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-white/15 ring-1 ring-white/25">
                <NaumeBotLogo className="h-5 w-5" />
              </span>
              <div>
                <div className="flex items-center gap-1.5 font-semibold leading-tight">
                  Naume Bot
                  <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide">AI</span>
                </div>
                <div className="text-[10px] opacity-80">CRM Assistant · Knowledge RAG</div>
              </div>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close AI chat" className="rounded-lg p-1 hover:bg-white/10">
              <X size={16} />
            </button>
          </div>
          <div className="flex-1 space-y-2 overflow-auto p-4 text-sm">
            {!msgs.length && (
              <>
                <div className="mb-3 flex items-center gap-2.5 rounded-2xl border border-border bg-subtle/60 p-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-cream">
                    <NaumeBotLogo className="h-5 w-5" />
                  </span>
                  <div className="text-xs">
                    <div className="font-semibold text-foreground">Hi! I’m Naume Bot</div>
                    <div className="text-[11px] text-muted">Your Naume CRM AI assistant. Pick a prompt or ask anything.</div>
                  </div>
                </div>
                {SUGGEST.map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="block w-full rounded-xl border border-border p-2.5 text-left text-xs transition-all hover:border-brand/40 hover:bg-subtle active:scale-[0.99]"
                  >
                    {s}
                  </button>
                ))}
              </>
            )}
            {msgs.map((m, i) => (
              <div
                key={i}
                className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 ${
                  m.role === "user" ? "ml-auto bg-primary text-primary-fg" : "bg-subtle"
                }`}
              >
                {m.content}
                {m.sources && m.sources.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1 border-t border-border/60 pt-1.5">
                    {m.sources.map((s, idx) => (
                      <span key={idx} className="rounded-full bg-card px-2 py-0.5 text-[10px] font-medium text-muted">
                        KB: {s.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="text-xs text-muted">Thinking…</div>}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(q);
            }}
            className="flex gap-2 border-t border-border p-3"
          >
            <input
              className="input"
              placeholder="Ask Naume Bot anything…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <button className="btn btn-brand" aria-label="Send">
              <Send size={14} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
