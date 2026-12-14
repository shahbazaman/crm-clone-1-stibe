"use client";
import { useState } from "react";
import { Sparkles, Send, X, ChevronRight, ChevronLeft } from "lucide-react";
import { api } from "@/lib/api";

const SUGGEST = [
  "Campaign performance overview",
  "Best agent by conversion rate?",
  "Pipeline health check",
  "WhatsApp engagement summary",
];

export default function Enceladus() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [msgs, setMsgs] = useState<{ role: "user" | "assistant"; content: string; sources?: { title: string; category: string }[] }[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (t: string) => {
    if (!t.trim() || busy) return;
    const next = [...msgs, { role: "user" as const, content: t }];
    setMsgs(next);
    setQ("");
    setBusy(true);
    try {
      const r = await api("/enceladus/chat", { method: "POST", body: { message: t, history: msgs.map((m) => ({ role: m.role, content: m.content })) } });
      setMsgs([...next, { role: "assistant", content: r.reply, sources: r.sources || [] }]);
    } catch (e: any) {
      setMsgs([...next, { role: "assistant", content: "⚠ " + e.message }]);
    }
    setBusy(false);
  };

  return (
    <>
      {hidden ? (
        <button
          onClick={() => setHidden(false)}
          aria-label="Show Enceladus AI"
          title="Show Enceladus AI"
          className="fixed bottom-[4.75rem] right-0 z-40 grid h-10 w-6 place-items-center rounded-l-full bg-brand text-cream shadow-md transition-all hover:w-8 md:bottom-6"
        >
          <ChevronLeft size={14} />
        </button>
      ) : (
        <div className="fixed bottom-[4.5rem] right-3 z-40 flex items-center gap-1 md:bottom-5 md:right-5">
          <button
            onClick={() => { setOpen(false); setHidden(true); }}
            aria-label="Hide Enceladus button"
            title="Hide"
            className="grid h-6 w-6 place-items-center rounded-full border border-border bg-card text-muted shadow-sm transition-colors hover:bg-subtle hover:text-foreground"
          >
            <ChevronRight size={12} />
          </button>
          <button
            onClick={() => setOpen((o) => !o)}
            aria-label="Enceladus AI"
            title="Ask Enceladus AI"
            className="relative grid h-12 w-12 place-items-center rounded-full bg-[#1557c0] text-white shadow-lg ring-2 ring-white/25 transition-all duration-200 hover:scale-105 hover:bg-[#1a66de] active:scale-95"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
              <circle cx="12" cy="12" r="5" />
              <ellipse cx="12" cy="12" rx="10" ry="3.8" transform="rotate(-22 12 12)" />
            </svg>
            <Sparkles size={11} className="absolute right-2 top-2 text-white" />
          </button>
        </div>
      )}

      {open && (
        <div className="bento animate-dialog fixed bottom-32 right-3 z-40 flex h-[70dvh] max-h-[500px] w-[360px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden shadow-2xl md:bottom-20 md:right-5">
          <div className="flex items-center justify-between bg-brand px-4 py-3 text-cream">
            <div>
              <div className="flex items-center gap-2 font-semibold">
                <Sparkles size={16} />
                Enceladus
              </div>
              <div className="text-[10px] opacity-75">CRM RAG Intelligence · Naume AI</div>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close AI chat" className="rounded-lg p-1 hover:bg-white/10">
              <X size={16} />
            </button>
          </div>
          <div className="flex-1 space-y-2 overflow-auto p-4 text-sm">
            {!msgs.length &&
              SUGGEST.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="block w-full rounded-xl border border-border p-2.5 text-left text-xs transition-all hover:border-brand/40 hover:bg-subtle active:scale-[0.99]"
                >
                  {s}
                </button>
              ))}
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
              placeholder="Ask Enceladus anything…"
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
