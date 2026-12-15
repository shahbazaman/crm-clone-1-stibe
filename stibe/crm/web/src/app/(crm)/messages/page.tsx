"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PageHeader, Tabs, Empty, ErrorBox, Modal } from "@/components/ui";
import { useApi, api, fdate } from "@/lib/api";
import { Send, Sparkles, Plus, ArrowLeft, Paperclip } from "lucide-react";

export default function Messages() {
  const [cat, setCat] = useState("all");
  const [qs, setQs] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [polish, setPolish] = useState("");
  const [nc, setNc] = useState(false);
  const [numQ, setNumQ] = useState("");
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaForm, setMediaForm] = useState({ type: "document", url: "", caption: "", filename: "" });

  const convs = useApi<any[]>(
    `/whatsapp/conversations?category=${cat}${qs ? "&q=" + encodeURIComponent(qs) : ""}`
  );
  const thread = useApi<any>(sel ? "/whatsapp/messages/" + encodeURIComponent(sel) : null);
  const qr = useApi<any[]>("/whatsapp/quick-replies");
  const found = useApi<any>(nc && numQ.length > 1 ? "/search?q=" + encodeURIComponent(numQ) : null);

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const to = new URLSearchParams(window.location.search).get("to");
    if (to) setSel(to);
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView();
  }, [thread.data]);
  useEffect(() => {
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      convs.reload();
      if (sel) thread.reload();
    }, 15000);
    return () => clearInterval(t);
  }, [convs.reload, thread.reload, sel]);

  const send = async () => {
    if (!text.trim() || !sel) return;
    try {
      await api("/whatsapp/send", { method: "POST", body: { to: sel, body: text } });
      setText("");
      setErr("");
      thread.reload();
      convs.reload();
    } catch (e: any) {
      setErr(e.message);
      thread.reload();
    }
  };

  const L: any[] = Array.isArray(found.data) ? found.data : [];

  return (
    <>
      <PageHeader
        title="Chats"
        actions={
          <>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                try {
                  const r = await api("/whatsapp/classify-all", { method: "POST" });
                  alert(`Classified ${r.classified} chats`);
                  convs.reload();
                } catch (e: any) {
                  setErr(e.message);
                }
              }}
            >
              Route All
            </button>
            <button className="btn btn-brand" onClick={() => setNc(true)}>
              <Plus size={14} />
              New chat
            </button>
            <Modal open={mediaOpen} onClose={() => setMediaOpen(false)} title="Send WhatsApp Media / Brochure">
        <div className="space-y-3 text-sm">
          <select className="input" value={mediaForm.type} onChange={(e) => setMediaForm({ ...mediaForm, type: e.target.value })}>
            <option value="document">PDF / Document</option>
            <option value="image">Image</option>
            <option value="audio">Audio / Voice note</option>
            <option value="video">Video</option>
          </select>
          <input className="input" placeholder="Public HTTPS file URL (PDF / JPG / MP3 / MP4) *" value={mediaForm.url} onChange={(e) => setMediaForm({ ...mediaForm, url: e.target.value })} />
          {mediaForm.type === "document" && (
            <input className="input" placeholder="Filename (e.g. Naume-Brochure.pdf)" value={mediaForm.filename} onChange={(e) => setMediaForm({ ...mediaForm, filename: e.target.value })} />
          )}
          <input className="input" placeholder="Caption (optional)" value={mediaForm.caption} onChange={(e) => setMediaForm({ ...mediaForm, caption: e.target.value })} />
          <button
            type="button"
            className="btn btn-brand w-full justify-center"
            disabled={!mediaForm.url.trim() || !sel}
            onClick={async () => {
              try {
                await api("/whatsapp/send-media", { method: "POST", body: { to: sel, ...mediaForm } });
                setMediaOpen(false);
                setMediaForm({ type: "document", url: "", caption: "", filename: "" });
                thread.reload();
                convs.reload();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            Send Media
          </button>
        </div>
      </Modal>
    </>
        }
      />
      <ErrorBox msg={err} />

      <div className="bento animate-bento-reveal grid h-[calc(100dvh-14.5rem)] min-h-[460px] overflow-hidden md:h-[75vh] md:grid-cols-[340px_1fr]">
        {/* Conversation list: hidden on mobile when a thread is open */}
        <div className={`${sel ? "hidden md:flex" : "flex"} flex-col overflow-hidden border-r border-border bg-card`}>
          <div className="bg-[#075E54] p-3 text-white">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-bold tracking-tight">Chats</span>
              <span className="text-[11px] opacity-80">{(convs.data || []).length} threads</span>
            </div>
            <input
              className="h-8 w-full rounded-full bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-500 outline-none"
              placeholder="Search or start new chat"
              value={qs}
              onChange={(e) => setQs(e.target.value)}
            />
          </div>
          <div className="px-3 pt-2">
            <Tabs
              value={cat}
              onChange={setCat}
              tabs={[
                { id: "all", label: "All" },
                { id: "sales", label: "Sales" },
                { id: "hiring", label: "Hiring" },
              ]}
            />
          </div>
          <div className="flex-1 space-y-1 overflow-auto p-2">
            {convs.data?.length ? (
              convs.data.map((c) => (
                <button
                  key={c.wa_number}
                  onClick={() => setSel(c.wa_number)}
                  className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-all hover:bg-subtle active:scale-[0.99] ${
                    sel === c.wa_number ? "bg-subtle ring-1 ring-border" : ""
                  }`}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-xs font-bold text-cream">
                    {(c.lead_name || c.wa_number).replace("+", "")[0]?.toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-sm">{c.lead_name || c.wa_number}</b>
                    <span className="block truncate text-xs text-muted">{c.last_body}</span>
                  </span>
                  {c.unread > 0 && (
                    <span className="live-pulse rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white">
                      {c.unread}
                    </span>
                  )}
                </button>
              ))
            ) : (
              <Empty text="No conversations" cta="WhatsApp conversations will appear here" />
            )}
          </div>
        </div>

        {/* Thread view: hidden on mobile until a chat is selected */}
        <div className={`${sel ? "flex" : "hidden md:flex"} min-h-0 flex-col bg-[#efeae2] dark:bg-[#0b141a]`}>
          {sel ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#075E54] px-3 py-2.5 text-white sm:px-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSel(null)}
                    aria-label="Back to conversations"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/15 text-white md:hidden"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-600 text-xs font-bold text-white">
                    {((thread.data?.lead?.name || sel) + "").replace("+", "").slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <b className="block truncate text-sm">{thread.data?.lead?.name || sel}</b>
                    <p className="truncate font-mono text-[11px] text-white/80">
                      {sel}
                      {thread.data?.lead?.stage ? ` · ${thread.data.lead.stage}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {thread.data?.lead && (
                    <Link
                      className="rounded-lg border border-white/25 bg-white/15 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/25"
                      href={"/leads?lead=" + thread.data.lead.id}
                    >
                      View Lead
                    </Link>
                  )}
                  <button
                    className="cursor-pointer rounded-lg border border-white/25 bg-white/15 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/25"
                    onClick={() =>
                      api("/whatsapp/route", { method: "POST", body: { number: sel, category: "hiring" } }).then(() =>
                        convs.reload()
                      )
                    }
                  >
                    Route to HR
                  </button>
                </div>
              </div>
              <div className="flex-1 space-y-2 overflow-auto p-4">
                {thread.data?.messages.map((m: any) => (
                  <div
                    key={m.id}
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-2xs sm:max-w-[72%] ${
                      m.direction === "out"
                        ? "ml-auto rounded-tr-xs bg-[#d9fdd3] text-zinc-900 dark:bg-[#005c4b] dark:text-white"
                        : "rounded-tl-xs bg-white text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                    }`}
                  >
                    {m.media_url && (
                      <div className="mb-1 text-xs">
                        {m.media_type === "image" ? (
                          <img src={m.media_url} alt={m.body || "Media"} className="max-h-44 rounded-lg object-cover" />
                        ) : (
                          <a href={m.media_url} target="_blank" rel="noreferrer" className="underline">
                            📎 {m.media_type || "file"} attachment
                          </a>
                        )}
                      </div>
                    )}
                    {m.body}
                    <div className="mt-1 text-[10px] opacity-60">
                      {fdate(m.created_at)}
                      {m.direction === "out" && ` · ${m.status}`}
                      {m.error && ` · ${m.error}`}
                    </div>
                  </div>
                ))}
                <div ref={end} />
              </div>
              {qr.data && qr.data.length > 0 && (
                <div className="flex gap-1.5 overflow-auto border-t border-border px-3 pt-2">
                  {qr.data.map((r) => (
                    <button key={r.id} className="chip whitespace-nowrap hover:border-brand" onClick={() => setText(r.body)}>
                      {r.title}
                    </button>
                  ))}
                </div>
              )}
              <div className="border-t border-border bg-card p-3">
                <div className="mb-2 flex flex-col gap-2 sm:flex-row">
                  <input
                    className="input"
                    placeholder="Write better (AI): type roughly what you want to say"
                    value={polish}
                    onChange={(e) => setPolish(e.target.value)}
                  />
                  <button
                    className="btn btn-ghost whitespace-nowrap"
                    onClick={async () => {
                      try {
                        const r = await api("/whatsapp/polish", { method: "POST", body: { text: polish } });
                        setText(r.text);
                        setPolish("");
                      } catch (e: any) {
                        setErr(e.message);
                      }
                    }}
                  >
                    <Sparkles size={14} />
                    Polish reply
                  </button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    send();
                  }}
                  className="flex gap-2"
                >
                  <textarea
                    className="input"
                    rows={1}
                    placeholder="Type a message"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setMediaOpen(true)}
                    title="Send PDF brochure / image / media"
                    aria-label="Send media"
                    className="btn btn-ghost"
                  >
                    <Paperclip size={14} />
                  </button>
                  <button className="btn btn-brand" aria-label="Send message">
                    <Send size={14} />
                  </button>
                </form>
              </div>
              <Modal open={mediaOpen} onClose={() => setMediaOpen(false)} title="Send WhatsApp Media / Brochure">
        <div className="space-y-3 text-sm">
          <select className="input" value={mediaForm.type} onChange={(e) => setMediaForm({ ...mediaForm, type: e.target.value })}>
            <option value="document">PDF / Document</option>
            <option value="image">Image</option>
            <option value="audio">Audio / Voice note</option>
            <option value="video">Video</option>
          </select>
          <input className="input" placeholder="Public HTTPS file URL (PDF / JPG / MP3 / MP4) *" value={mediaForm.url} onChange={(e) => setMediaForm({ ...mediaForm, url: e.target.value })} />
          {mediaForm.type === "document" && (
            <input className="input" placeholder="Filename (e.g. Naume-Brochure.pdf)" value={mediaForm.filename} onChange={(e) => setMediaForm({ ...mediaForm, filename: e.target.value })} />
          )}
          <input className="input" placeholder="Caption (optional)" value={mediaForm.caption} onChange={(e) => setMediaForm({ ...mediaForm, caption: e.target.value })} />
          <button
            type="button"
            className="btn btn-brand w-full justify-center"
            disabled={!mediaForm.url.trim() || !sel}
            onClick={async () => {
              try {
                await api("/whatsapp/send-media", { method: "POST", body: { to: sel, ...mediaForm } });
                setMediaOpen(false);
                setMediaForm({ type: "document", url: "", caption: "", filename: "" });
                thread.reload();
                convs.reload();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            Send Media
          </button>
        </div>
      </Modal>
    </>
          ) : (
            <Empty text="Select a conversation" />
          )}
        </div>
      </div>

      <Modal open={nc} onClose={() => setNc(false)} title="New chat">
        <input
          className="input mb-3"
          autoFocus
          placeholder="Type lead name or number"
          value={numQ}
          onChange={(e) => setNumQ(e.target.value)}
        />
        {L.map((l) => (
          <button
            key={l.id}
            className="flex w-full justify-between border-t border-border py-2 text-sm transition-colors hover:bg-subtle"
            onClick={() => {
              setSel(l.phone);
              setNc(false);
            }}
          >
            <span>{l.name}</span>
            <span className="font-mono text-muted">{l.phone}</span>
          </button>
        ))}
        {numQ.length > 5 && !L.length && (
          <button
            className="btn btn-ghost mt-2"
            onClick={() => {
              setSel(numQ);
              setNc(false);
            }}
          >
            Chat with number {numQ}
          </button>
        )}
      </Modal>
      <Modal open={mediaOpen} onClose={() => setMediaOpen(false)} title="Send WhatsApp Media / Brochure">
        <div className="space-y-3 text-sm">
          <select className="input" value={mediaForm.type} onChange={(e) => setMediaForm({ ...mediaForm, type: e.target.value })}>
            <option value="document">PDF / Document</option>
            <option value="image">Image</option>
            <option value="audio">Audio / Voice note</option>
            <option value="video">Video</option>
          </select>
          <input className="input" placeholder="Public HTTPS file URL (PDF / JPG / MP3 / MP4) *" value={mediaForm.url} onChange={(e) => setMediaForm({ ...mediaForm, url: e.target.value })} />
          {mediaForm.type === "document" && (
            <input className="input" placeholder="Filename (e.g. Naume-Brochure.pdf)" value={mediaForm.filename} onChange={(e) => setMediaForm({ ...mediaForm, filename: e.target.value })} />
          )}
          <input className="input" placeholder="Caption (optional)" value={mediaForm.caption} onChange={(e) => setMediaForm({ ...mediaForm, caption: e.target.value })} />
          <button
            type="button"
            className="btn btn-brand w-full justify-center"
            disabled={!mediaForm.url.trim() || !sel}
            onClick={async () => {
              try {
                await api("/whatsapp/send-media", { method: "POST", body: { to: sel, ...mediaForm } });
                setMediaOpen(false);
                setMediaForm({ type: "document", url: "", caption: "", filename: "" });
                thread.reload();
                convs.reload();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            Send Media
          </button>
        </div>
      </Modal>
    </>
  );
}
