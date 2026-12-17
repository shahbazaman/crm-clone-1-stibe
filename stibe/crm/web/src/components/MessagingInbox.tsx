"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PageHeader, Tabs, Empty, ErrorBox, Modal } from "@/components/ui";
import { useApi, api, fdate } from "@/lib/api";
import { Send, Sparkles, Plus, ArrowLeft, Paperclip, MessageSquare, Instagram, Settings } from "lucide-react";

type ChannelMode = "whatsapp" | "instagram";

export default function MessagingInbox({ initialChannel = "whatsapp" }: { initialChannel?: ChannelMode }) {
  const me = useApi<any>("/me");
  const showIg = me.data?.show_instagram !== false;
  const [channel, setChannel] = useState<ChannelMode>(initialChannel);
  const effectiveChannel: ChannelMode = channel === "instagram" && !showIg ? "whatsapp" : channel;
  const isIg = effectiveChannel === "instagram";
  const prefix = isIg ? "/instagram" : "/whatsapp";

  const [cat, setCat] = useState("all");
  const [qs, setQs] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [selMeta, setSelMeta] = useState<{ username?: string }>({});
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [polish, setPolish] = useState("");
  const [nc, setNc] = useState(false);
  const [numQ, setNumQ] = useState("");
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaForm, setMediaForm] = useState({ type: isIg ? "image" : "document", url: "", caption: "", filename: "" });

  useEffect(() => {
    setSel(null);
    setCat("all");
    setText("");
    setErr("");
    setPolish("");
    setMediaForm({ type: effectiveChannel === "instagram" ? "image" : "document", url: "", caption: "", filename: "" });
  }, [effectiveChannel]);

  const convs = useApi<any[]>(
    `${prefix}/conversations?category=${cat}${qs ? "&q=" + encodeURIComponent(qs) : ""}`
  );
  const thread = useApi<any>(sel ? `${prefix}/messages/` + encodeURIComponent(sel) : null);
  const qr = useApi<any[]>(!isIg ? "/whatsapp/quick-replies" : null);
  const found = useApi<any>(nc && !isIg && numQ.length > 1 ? "/search?q=" + encodeURIComponent(numQ) : null);

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const ch = sp.get("channel");
    if (ch === "instagram" && showIg) setChannel("instagram");
    const to = sp.get("to");
    if (to) setSel(to);
  }, [showIg]);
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
      await api(`${prefix}/send`, {
        method: "POST",
        body: isIg ? { to: sel, body: text, ig_username: selMeta.username } : { to: sel, body: text },
      });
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

  if (initialChannel === "instagram" && me.data && !showIg) {
    return (
      <div className="bento p-8 text-center">
        <Instagram size={28} className="mx-auto mb-2 text-muted" />
        <h2 className="text-base font-bold">Instagram DM is hidden for this workspace</h2>
        <p className="mt-1 text-xs text-muted">
          Enable &ldquo;Show Instagram DM Messaging&rdquo; under Settings if you want to manage Instagram leads here.
        </p>
        <Link href="/settings?p=Instagram+DM" className="btn btn-brand mt-4">
          <Settings size={14} /> Open Settings
        </Link>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={isIg ? "Instagram DMs" : "Chats"}
        sub={isIg ? "Instagram Direct Messaging synced with CRM Leads" : "WhatsApp Cloud API & omnichannel inbox"}
        actions={
          <>
            {showIg && (
              <div className="inline-flex items-center rounded-full border border-border bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => setChannel("whatsapp")}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    !isIg ? "bg-emerald-600 text-white" : "text-muted hover:text-foreground"
                  }`}
                >
                  <MessageSquare size={12} /> WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => setChannel("instagram")}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    isIg ? "bg-gradient-to-r from-purple-600 via-rose-500 to-amber-500 text-white" : "text-muted hover:text-foreground"
                  }`}
                >
                  <Instagram size={12} /> Instagram
                </button>
              </div>
            )}
            <button
              className="btn btn-ghost"
              onClick={async () => {
                try {
                  const r = await api(`${prefix}/classify-all`, { method: "POST" });
                  alert(`Classified ${r.classified} chats`);
                  convs.reload();
                } catch (e: any) {
                  setErr(e.message);
                }
              }}
            >
              Route All
            </button>
            {!isIg && (
              <button className="btn btn-brand" onClick={() => setNc(true)}>
                <Plus size={14} /> New chat
              </button>
            )}
          </>
        }
      />

      <ErrorBox msg={err} />

      <div className="bento animate-bento-reveal grid h-[calc(100dvh-14.5rem)] min-h-[460px] overflow-hidden md:h-[75vh] md:grid-cols-[340px_1fr]">
        {/* Conversation list */}
        <div className={`${sel ? "hidden md:flex" : "flex"} flex-col overflow-hidden border-r border-border bg-card`}>
          <div className={`${isIg ? "bg-gradient-to-r from-purple-700 via-rose-600 to-amber-500" : "bg-[#075E54]"} p-3 text-white`}>
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold tracking-tight">
                {isIg ? <Instagram size={15} /> : <MessageSquare size={15} />}
                {isIg ? "Instagram DMs" : "WhatsApp Chats"}
              </span>
              <span className="text-[11px] opacity-85">{(convs.data || []).length} threads</span>
            </div>
            <input
              className="h-8 w-full rounded-full bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-500 outline-none"
              placeholder={isIg ? "Search Instagram handle or lead…" : "Search or start new chat"}
              value={qs}
              onChange={(e) => setQs(e.target.value)}
            />
          </div>
          <div className="px-3 pt-2">
            <Tabs
              value={cat}
              onChange={setCat}
              tabs={
                isIg
                  ? [
                      { id: "all", label: "All" },
                      { id: "sales", label: "Sales" },
                      { id: "support", label: "Support" },
                      { id: "followup", label: "Follow-up" },
                    ]
                  : [
                      { id: "all", label: "All" },
                      { id: "sales", label: "Sales" },
                      { id: "hiring", label: "Hiring" },
                    ]
              }
            />
          </div>
          <div className="flex-1 space-y-1 overflow-auto p-2">
            {convs.data?.length ? (
              convs.data.map((c) => {
                const key = isIg ? c.ig_user_id : c.wa_number;
                const display = isIg ? c.lead_name || c.ig_username || key : c.lead_name || c.wa_number;
                return (
                  <button
                    key={key}
                    onClick={() => {
                      setSel(key);
                      setSelMeta({ username: c.ig_username });
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-all hover:bg-subtle active:scale-[0.99] ${
                      sel === key ? "bg-subtle ring-1 ring-border" : ""
                    }`}
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${
                        isIg ? "bg-gradient-to-tr from-purple-600 via-rose-500 to-amber-500" : "bg-brand text-cream"
                      }`}
                    >
                      {String(display || "?").replace(/[@+]/g, "")[0]?.toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-sm">{display}</b>
                      <span className="block truncate text-xs text-muted">{c.last_body}</span>
                    </span>
                    {c.unread > 0 && (
                      <span className={`live-pulse rounded-full px-1.5 text-[10px] font-bold text-white ${isIg ? "bg-rose-600" : "bg-emerald-600"}`}>
                        {c.unread}
                      </span>
                    )}
                  </button>
                );
              })
            ) : (
              <Empty
                text={isIg ? "No Instagram conversations" : "No conversations"}
                cta={isIg ? "Inbound Instagram DMs will appear here automatically" : "WhatsApp conversations will appear here"}
              />
            )}
          </div>
        </div>

        {/* Thread view */}
        <div className={`${sel ? "flex" : "hidden md:flex"} min-h-0 flex-col bg-[#efeae2] dark:bg-[#0b141a]`}>
          {sel ? (
            <>
              <div
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-white sm:px-4 ${
                  isIg ? "bg-gradient-to-r from-purple-700 via-rose-600 to-amber-500" : "bg-[#075E54]"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSel(null)}
                    aria-label="Back to conversations"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/15 text-white md:hidden"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-600 text-xs font-bold text-white">
                    {((thread.data?.lead?.name || selMeta.username || sel) + "").replace(/[@+]/g, "").slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <b className="block truncate text-sm">{thread.data?.lead?.name || selMeta.username || sel}</b>
                    <p className="truncate font-mono text-[11px] text-white/85">
                      {isIg ? selMeta.username || sel : sel}
                      {thread.data?.lead?.stage ? ` · ${thread.data.lead.stage}` : ""}
                    </p>
                  </div>
                </div>
                {thread.data?.lead && (
                  <Link href={`/leads?lead=${thread.data.lead.id}`} className="text-xs font-medium underline hover:opacity-90">
                    Open Lead →
                  </Link>
                )}
              </div>

              <div className="flex-1 space-y-2 overflow-auto p-3 sm:p-4">
                {thread.data?.messages?.map((m: any) => {
                  const isOutbound = m.direction === "out" || m.direction === "outbound";
                  return (
                    <div
                      key={m.id}
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-xs sm:max-w-[70%] ${
                        isOutbound
                          ? isIg
                            ? "ml-auto bg-rose-50 text-zinc-900 dark:bg-rose-950/60 dark:text-zinc-100"
                            : "ml-auto bg-[#d9fdd3] text-zinc-900 dark:bg-[#005c4b] dark:text-zinc-100"
                          : "bg-white text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                      }`}
                    >
                      {m.media_url && (
                        <div className="mb-1.5 text-xs">
                          {m.media_type === "image" ? (
                            <img src={m.media_url} alt={m.body || "Media"} className="max-h-48 rounded-lg object-cover" />
                          ) : (
                            <a href={m.media_url} target="_blank" rel="noreferrer" className="underline text-blue-600 dark:text-blue-400">
                              Open attachment ({m.media_type || "file"})
                            </a>
                          )}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <div className="mt-1 flex items-center justify-end gap-2 text-[10px] text-zinc-500 dark:text-zinc-400">
                        <span>{fdate(m.created_at)}</span>
                        {m.status === "failed" && <span className="text-red-600">⚠ {m.error || "failed"}</span>}
                      </div>
                    </div>
                  );
                })}
                <div ref={end} />
              </div>

              {!isIg && qr.data && qr.data.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto border-t border-border bg-card px-3 py-1.5">
                  {qr.data.map((r) => (
                    <button key={r.id} onClick={() => setText(r.body)} className="chip shrink-0 whitespace-nowrap hover:border-brand">
                      {r.title}
                    </button>
                  ))}
                </div>
              )}

              {polish && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-amber-50/90 px-3 py-2 text-xs text-zinc-900 dark:bg-amber-950/60 dark:text-amber-100">
                  <span className="min-w-0 flex-1">
                    <b>AI:</b> {polish}
                  </span>
                  <div className="flex gap-2">
                    <button
                      className="font-semibold text-brand"
                      onClick={() => {
                        setText(polish);
                        setPolish("");
                      }}
                    >
                      Use
                    </button>
                    <button className="text-muted" onClick={() => setPolish("")}>
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 border-t border-border bg-card p-2.5 sm:p-3">
                <button
                  type="button"
                  title="Send media"
                  className="btn btn-ghost shrink-0 !px-2.5"
                  onClick={() => setMediaOpen(true)}
                >
                  <Paperclip size={14} />
                </button>
                <button
                  type="button"
                  title="AI rewrite"
                  className="btn btn-ghost shrink-0 !px-2.5"
                  onClick={async () => {
                    if (!text.trim()) return;
                    const r = await api(`${prefix}/polish`, { method: "POST", body: { text } });
                    setPolish(r.text);
                  }}
                >
                  <Sparkles size={14} />
                  <span className="hidden sm:inline">Polish</span>
                </button>
                <input
                  className="input flex-1"
                  placeholder={isIg ? "Reply via Instagram DM…" : "Type a message…"}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                />
                <button
                  type="button"
                  aria-label="Send message"
                  className={`btn shrink-0 ${isIg ? "bg-gradient-to-r from-purple-600 via-rose-500 to-amber-500 text-white hover:opacity-90" : "btn-brand"}`}
                  onClick={send}
                >
                  <Send size={14} />
                </button>
              </div>
            </>
          ) : (
            <Empty
              text="Pick a conversation"
              cta={isIg ? "Select an Instagram thread from the left" : "Select a chat on the left or click New chat"}
            />
          )}
        </div>
      </div>

      <Modal open={mediaOpen} onClose={() => setMediaOpen(false)} title={`Send ${isIg ? "Instagram" : "WhatsApp"} Media`}>
        <div className="space-y-3 text-sm">
          <select className="input" value={mediaForm.type} onChange={(e) => setMediaForm({ ...mediaForm, type: e.target.value })}>
            {!isIg && <option value="document">PDF / Document</option>}
            <option value="image">Image</option>
            <option value="audio">Audio / Voice note</option>
            <option value="video">Video</option>
          </select>
          <input
            className="input"
            placeholder="Public HTTPS file URL *"
            value={mediaForm.url}
            onChange={(e) => setMediaForm({ ...mediaForm, url: e.target.value })}
          />
          {!isIg && mediaForm.type === "document" && (
            <input
              className="input"
              placeholder="Filename (e.g. Naume-Brochure.pdf)"
              value={mediaForm.filename}
              onChange={(e) => setMediaForm({ ...mediaForm, filename: e.target.value })}
            />
          )}
          <input
            className="input"
            placeholder="Caption (optional)"
            value={mediaForm.caption}
            onChange={(e) => setMediaForm({ ...mediaForm, caption: e.target.value })}
          />
          <button
            type="button"
            className="btn btn-brand w-full justify-center"
            disabled={!mediaForm.url.trim() || !sel}
            onClick={async () => {
              try {
                await api(`${prefix}/send-media`, { method: "POST", body: { to: sel, ...mediaForm, ig_username: selMeta.username } });
                setMediaOpen(false);
                setMediaForm({ type: isIg ? "image" : "document", url: "", caption: "", filename: "" });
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

      <Modal open={nc} onClose={() => setNc(false)} title="Start WhatsApp chat">
        <input className="input mb-3" placeholder="Search lead or enter +91…" value={numQ} onChange={(e) => setNumQ(e.target.value)} />
        {numQ.startsWith("+") && (
          <button
            className="btn btn-brand mb-3 w-full justify-center"
            onClick={() => {
              setSel(numQ);
              setNc(false);
            }}
          >
            Chat with {numQ}
          </button>
        )}
        <div className="max-h-60 divide-y divide-border overflow-auto">
          {L.map((l) => (
            <button
              key={l.id}
              onClick={() => {
                setSel(l.phone);
                setNc(false);
              }}
              className="flex w-full justify-between px-1 py-2 text-sm hover:bg-subtle"
            >
              <b>{l.name}</b>
              <span className="font-mono text-xs text-muted">{l.phone}</span>
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
}
