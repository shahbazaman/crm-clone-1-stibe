"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PageHeader, Empty, ErrorBox, Modal } from "@/components/ui";
import { useApi, api, ago } from "@/lib/api";
import {
  Send,
  Zap,
  Plus,
  ArrowLeft,
  Paperclip,
  MessageSquare,
  Instagram,
  Settings,
  Search,
  Inbox,
  CheckCheck,
  StickyNote,
  ExternalLink,
} from "lucide-react";

type ChannelMode = "all" | "whatsapp" | "instagram";
type StatusFilter = "all" | "open" | "unread" | "closed";

interface UnifiedConv {
  key: string;
  channel: "whatsapp" | "instagram";
  contactId: string;
  displayName: string;
  handle: string;
  lastBody: string;
  lastAt: string;
  direction: string;
  category: string;
  leadId?: string;
  leadStage?: string;
  unread: number;
}

function fmtTime(d?: string) {
  if (!d) return "";
  return new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}

export default function MessagingInbox({ initialChannel = "whatsapp" }: { initialChannel?: ChannelMode }) {
  const me = useApi<any>("/me");
  const showIg = me.data?.show_instagram !== false;
  const [channel, setChannel] = useState<ChannelMode>(initialChannel);
  const effectiveChannel: ChannelMode = channel === "instagram" && !showIg ? "whatsapp" : channel;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [cat, setCat] = useState("all");
  const [qs, setQs] = useState("");
  const [selected, setSelected] = useState<{ channel: "whatsapp" | "instagram"; contactId: string; username?: string } | null>(null);

  const [composerMode, setComposerMode] = useState<"reply" | "note">("reply");
  const [text, setText] = useState("");
  const [optimisticMsgs, setOptimisticMsgs] = useState<any[]>([]);
  const [optimisticNotes, setOptimisticNotes] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [polish, setPolish] = useState("");
  const [nc, setNc] = useState(false);
  const [numQ, setNumQ] = useState("");
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaForm, setMediaForm] = useState({ type: "image", url: "", caption: "", filename: "" });

  const loadWa = effectiveChannel === "all" || effectiveChannel === "whatsapp";
  const loadIg = showIg && (effectiveChannel === "all" || effectiveChannel === "instagram");

  const waConvs = useApi<any[]>(
    loadWa ? `/whatsapp/conversations?category=${cat}${qs ? "&q=" + encodeURIComponent(qs) : ""}` : null
  );
  const igConvs = useApi<any[]>(
    loadIg ? `/instagram/conversations?category=${cat}${qs ? "&q=" + encodeURIComponent(qs) : ""}` : null
  );

  const activeThreadPrefix = selected?.channel === "instagram" ? "/instagram" : "/whatsapp";
  const thread = useApi<any>(selected ? `${activeThreadPrefix}/messages/${encodeURIComponent(selected.contactId)}` : null);
  const qr = useApi<any[]>(selected?.channel === "whatsapp" ? "/whatsapp/quick-replies" : null);
  const found = useApi<any>(nc && numQ.length > 1 ? "/search?q=" + encodeURIComponent(numQ) : null);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const ch = sp.get("channel");
    if (ch === "instagram" && showIg) setChannel("instagram");
    else if (ch === "whatsapp") setChannel("whatsapp");
    const to = sp.get("to");
    if (to) setSelected({ channel: ch === "instagram" ? "instagram" : "whatsapp", contactId: to });
  }, [showIg]);

  useEffect(() => {
    setOptimisticMsgs([]);
    setOptimisticNotes([]);
    setPolish("");
    setErr("");
    setOkMsg("");
  }, [selected?.channel, selected?.contactId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [thread.data, optimisticMsgs.length, optimisticNotes.length]);

  useEffect(() => {
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (loadWa) waConvs.reload();
      if (loadIg) igConvs.reload();
      if (selected) thread.reload();
    }, 15000);
    return () => clearInterval(t);
  }, [loadWa, loadIg, selected, waConvs.reload, igConvs.reload, thread.reload]);

  const unifiedConvs = useMemo<UnifiedConv[]>(() => {
    const merged: UnifiedConv[] = [];
    if (loadWa && Array.isArray(waConvs.data)) {
      for (const c of waConvs.data) {
        merged.push({
          key: `wa:${c.wa_number}`,
          channel: "whatsapp",
          contactId: c.wa_number,
          displayName: c.lead_name || c.wa_number,
          handle: c.wa_number,
          lastBody: c.last_body || "",
          lastAt: c.last_at || "",
          direction: c.direction || "in",
          category: c.category || "sales",
          leadId: c.lead_id,
          unread: Number(c.unread || 0),
        });
      }
    }
    if (loadIg && Array.isArray(igConvs.data)) {
      for (const c of igConvs.data) {
        merged.push({
          key: `ig:${c.ig_user_id}`,
          channel: "instagram",
          contactId: c.ig_user_id,
          displayName: c.lead_name || c.ig_username || c.ig_user_id,
          handle: c.ig_username || c.ig_user_id,
          lastBody: c.last_body || "",
          lastAt: c.last_at || "",
          direction: c.direction || "inbound",
          category: c.category || "sales",
          leadId: c.lead_id,
          leadStage: c.lead_stage,
          unread: Number(c.unread || 0),
        });
      }
    }
    return merged.sort((a, b) => new Date(b.lastAt || 0).getTime() - new Date(a.lastAt || 0).getTime());
  }, [loadWa, loadIg, waConvs.data, igConvs.data]);

  const counts = useMemo(() => {
    let unread = 0;
    let open = 0;
    let closed = 0;
    for (const c of unifiedConvs) {
      if (c.unread > 0) unread++;
      const st = String(c.leadStage || "").toLowerCase();
      if (st.includes("won") || st.includes("lost") || st.includes("closed") || st.includes("junk")) closed++;
      else open++;
    }
    return { all: unifiedConvs.length, open, unread, closed };
  }, [unifiedConvs]);

  const filteredConvs = useMemo(() => {
    return unifiedConvs.filter((c) => {
      const st = String(c.leadStage || "").toLowerCase();
      const isClosed = st.includes("won") || st.includes("lost") || st.includes("closed") || st.includes("junk");
      if (statusFilter === "unread") return c.unread > 0;
      if (statusFilter === "closed") return isClosed;
      if (statusFilter === "open") return !isClosed;
      return true;
    });
  }, [unifiedConvs, statusFilter]);

  const reloadActiveConvs = () => {
    if (loadWa) waConvs.reload();
    if (loadIg) igConvs.reload();
  };

  const handleSend = async () => {
    if (!text.trim() || !selected) return;
    const bodyText = text.trim();
    setErr("");
    setOkMsg("");

    if (composerMode === "note") {
      const leadId = thread.data?.lead?.id;
      if (!leadId) {
        setErr("This conversation is not linked to a CRM Lead yet.");
        return;
      }
      const optNote = { id: "opt-note-" + Date.now(), body: bodyText, created_at: new Date().toISOString(), _isNote: true, _pending: true };
      setOptimisticNotes((n) => [...n, optNote]);
      setText("");
      try {
        await api(`/leads/${leadId}/notes`, { method: "POST", body: { body: bodyText } });
        setOptimisticNotes((n) => n.map((x) => (x.id === optNote.id ? { ...x, _pending: false } : x)));
        setOkMsg("Internal note saved to Lead");
      } catch (e: any) {
        setOptimisticNotes((n) => n.filter((x) => x.id !== optNote.id));
        setText(bodyText);
        setErr(e?.message || "Failed to save note");
      }
      return;
    }

    // Optimistic outgoing message bubble
    const tempId = "opt-" + Date.now();
    const optMsg = {
      id: tempId,
      direction: "outbound",
      body: bodyText,
      created_at: new Date().toISOString(),
      status: "sending",
      _pending: true,
    };
    setOptimisticMsgs((prev) => [...prev, optMsg]);
    setText("");

    try {
      const isIg = selected.channel === "instagram";
      await api(`${activeThreadPrefix}/send`, {
        method: "POST",
        body: isIg
          ? { to: selected.contactId, body: bodyText, ig_username: selected.username }
          : { to: selected.contactId, body: bodyText },
      });
      await thread.reload();
      setOptimisticMsgs((prev) => prev.filter((x) => x.id !== tempId));
      reloadActiveConvs();
    } catch (e: any) {
      setOptimisticMsgs((prev) => prev.map((x) => (x.id === tempId ? { ...x, status: "failed", error: e.message, _pending: false } : x)));
      setErr(e.message);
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

  const threadMessages = [...(thread.data?.messages || []), ...optimisticMsgs, ...optimisticNotes];

  return (
    <div className="space-y-3">
      <PageHeader
        title={effectiveChannel === "instagram" ? "Instagram Inbox" : effectiveChannel === "all" ? "Omnichannel Inbox" : "WhatsApp Inbox"}
        sub="Chatwoot-inspired unified messaging — reply to DMs or add internal CRM notes in one workspace"
        actions={
          <>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                try {
                  const target = effectiveChannel === "instagram" ? "/instagram/classify-all" : "/whatsapp/classify-all";
                  const r = await api(target, { method: "POST" });
                  setOkMsg(`Classified ${r.classified} chats`);
                  reloadActiveConvs();
                } catch (e: any) {
                  setErr(e.message);
                }
              }}
            >
              <Zap size={14} /> AI Route All
            </button>
            <button className="btn btn-brand" onClick={() => setNc(true)}>
              <Plus size={14} /> New Chat
            </button>
          </>
        }
      />

      <ErrorBox msg={err} />
      {okMsg && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{okMsg}</p>}

      {/* Chatwoot-style two-pane unified Inbox */}
      <div className="bento animate-bento-reveal grid h-[calc(100dvh-13.5rem)] min-h-[500px] overflow-hidden md:h-[76vh] md:grid-cols-[340px_1fr]">
        {/* Left pane: Inbox conversations + Status pills + Channels dock */}
        <div className={`${selected ? "hidden md:flex" : "flex"} min-h-0 flex-col border-r border-border bg-card`}>
          {/* Top Inbox bar */}
          <div className="border-b border-border px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-white shadow-xs">
                  <Inbox size={14} />
                </span>
                <select
                  aria-label="Filter inbox channel"
                  value={effectiveChannel}
                  onChange={(e) => setChannel(e.target.value as ChannelMode)}
                  className="bg-transparent text-sm font-bold text-foreground outline-none cursor-pointer"
                >
                  <option value="all">Inbox · All ({unifiedConvs.length})</option>
                  {showIg && <option value="instagram">Instagram DMs</option>}
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => setNc(true)}
                title="New WhatsApp chat"
                className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-white transition hover:bg-indigo-700 active:scale-95"
              >
                <Plus size={15} />
              </button>
            </div>

            {/* Search bar */}
            <div className="relative mt-2.5">
              <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                className="input h-8 !pl-8 !py-1 text-xs"
                placeholder="Search contacts, handles, leads…"
                value={qs}
                onChange={(e) => setQs(e.target.value)}
              />
            </div>

            {/* Status filter pills (All | Open | Unread | Closed) */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", "All", counts.all],
                  ["open", "Open", counts.open],
                  ["unread", "Unread", counts.unread],
                  ["closed", "Closed", counts.closed],
                ] as const
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatusFilter(id)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    statusFilter === id
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-subtle text-muted hover:text-foreground"
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`rounded-full px-1.5 text-[10px] ${
                      statusFilter === id ? "bg-white/20 text-white" : "bg-card text-foreground"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Conversation threads */}
          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
            {filteredConvs.length ? (
              filteredConvs.map((c) => {
                const isSel = selected?.channel === c.channel && selected?.contactId === c.contactId;
                const isIgRow = c.channel === "instagram";
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setSelected({ channel: c.channel, contactId: c.contactId, username: c.handle })}
                    className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-all ${
                      isSel
                        ? "bg-indigo-50/90 ring-1 ring-indigo-300 dark:bg-indigo-950/50 dark:ring-indigo-700"
                        : "hover:bg-subtle/70"
                    }`}
                  >
                    <div className="relative shrink-0">
                      <span
                        className={`grid h-10 w-10 place-items-center rounded-full text-xs font-bold text-white ${
                          isIgRow
                            ? "bg-gradient-to-tr from-purple-600 via-rose-500 to-amber-500"
                            : "bg-emerald-600"
                        }`}
                      >
                        {String(c.displayName || "?").replace(/[@+]/g, "")[0]?.toUpperCase()}
                      </span>
                      <span
                        title={isIgRow ? "Instagram" : "WhatsApp"}
                        className={`absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full border-2 border-card text-white ${
                          isIgRow ? "bg-gradient-to-tr from-purple-600 to-rose-500" : "bg-emerald-500"
                        }`}
                      >
                        {isIgRow ? <Instagram size={8} /> : <MessageSquare size={8} />}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <b className="truncate text-[13px] text-foreground">{c.displayName}</b>
                        <span className="shrink-0 text-[10px] text-muted">{ago(c.lastAt)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs text-muted">{c.lastBody || "—"}</span>
                        {c.unread > 0 && (
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-500 ring-2 ring-indigo-500/30" />
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            ) : (
              <Empty
                text={effectiveChannel === "instagram" ? "No Instagram DMs yet" : "No matching conversations"}
                cta={
                  effectiveChannel === "instagram"
                    ? "Connect your Instagram Business account under Settings → Instagram DM"
                    : "Try switching status filter or starting a new chat"
                }
              />
            )}
          </div>

          {/* Bottom Channels dock (like Chatwoot's Channels icon strip) */}
          <div className="border-t border-border bg-subtle/40 px-3 py-2.5">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted">Channels</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                title="All Channels"
                onClick={() => setChannel("all")}
                className={`grid h-8 w-8 place-items-center rounded-full border transition ${
                  effectiveChannel === "all"
                    ? "border-indigo-500 bg-indigo-600 text-white shadow-xs"
                    : "border-border bg-card text-muted hover:text-foreground"
                }`}
              >
                <Inbox size={14} />
              </button>
              <button
                type="button"
                title="WhatsApp"
                onClick={() => setChannel("whatsapp")}
                className={`grid h-8 w-8 place-items-center rounded-full border transition ${
                  effectiveChannel === "whatsapp"
                    ? "border-emerald-500 bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-500/25"
                    : "border-border bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                }`}
              >
                <MessageSquare size={14} />
              </button>
              {showIg && (
                <button
                  type="button"
                  title="Instagram DM"
                  onClick={() => setChannel("instagram")}
                  className={`grid h-8 w-8 place-items-center rounded-full border transition ${
                    effectiveChannel === "instagram"
                      ? "border-rose-400 bg-gradient-to-tr from-purple-600 via-rose-500 to-amber-500 text-white shadow-xs ring-2 ring-rose-500/30"
                      : "border-border bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300"
                  }`}
                >
                  <Instagram size={14} />
                </button>
              )}
              <select
                aria-label="Category filter"
                value={cat}
                onChange={(e) => setCat(e.target.value)}
                className="ml-auto rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground outline-none"
              >
                <option value="all">All Categories</option>
                <option value="sales">Sales</option>
                <option value="support">Support</option>
                <option value="hiring">Hiring</option>
              </select>
            </div>
          </div>
        </div>

        {/* Right pane: Thread view + Chatwoot-style Reply/Note composer */}
        <div className={`${selected ? "flex" : "hidden md:flex"} min-h-0 flex-col bg-subtle/25 dark:bg-zinc-950/80`}>
          {selected ? (
            <>
              {/* Thread header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    aria-label="Back to conversations"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-subtle text-foreground md:hidden"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <span
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-white ${
                      selected.channel === "instagram"
                        ? "bg-gradient-to-tr from-purple-600 via-rose-500 to-amber-500"
                        : "bg-emerald-600"
                    }`}
                  >
                    {selected.channel === "instagram" ? <Instagram size={14} /> : <MessageSquare size={14} />}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <b className="truncate text-sm">{thread.data?.lead?.name || selected.username || selected.contactId}</b>
                      <span className="rounded-full bg-subtle px-2 py-0.5 text-[10px] font-semibold capitalize text-muted">
                        {selected.channel}
                      </span>
                    </div>
                    <p className="truncate font-mono text-[11px] text-muted">
                      {selected.username || selected.contactId}
                      {thread.data?.lead?.stage ? ` · Stage: ${thread.data.lead.stage}` : ""}
                    </p>
                  </div>
                </div>
                {thread.data?.lead && (
                  <Link
                    href={`/leads?lead=${thread.data.lead.id}`}
                    className="btn btn-ghost min-h-[32px] !py-1 text-xs"
                  >
                    Open Lead <ExternalLink size={12} />
                  </Link>
                )}
              </div>

              {/* Message bubbles */}
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5 sm:p-5">
                {threadMessages.map((m: any) => {
                  if (m._isNote) {
                    return (
                      <div key={m.id} className="ml-auto max-w-[80%] rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                        <div className="mb-0.5 flex items-center gap-1 font-bold text-[10px] uppercase tracking-wider text-amber-700 dark:text-amber-300">
                          <StickyNote size={11} /> Internal Note {m._pending ? "(Saving…)" : ""}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                        <div className="mt-1 text-right text-[10px] opacity-70">{fmtTime(m.created_at)}</div>
                      </div>
                    );
                  }
                  const isOutbound = m.direction === "out" || m.direction === "outbound";
                  return (
                    <div key={m.id} className={`flex flex-col ${isOutbound ? "items-end" : "items-start"}`}>
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm shadow-xs sm:max-w-[70%] ${
                          isOutbound
                            ? "rounded-br-sm bg-indigo-600 text-white"
                            : "rounded-bl-sm border border-border bg-card text-foreground"
                        }`}
                      >
                        {m.media_url && (
                          <div className="mb-1.5 text-xs">
                            {m.media_type === "image" ? (
                              <img
                                src={m.media_url}
                                alt={m.body || "Attachment"}
                                loading="lazy"
                                decoding="async"
                                className="max-h-48 rounded-lg object-cover"
                              />
                            ) : (
                              <a
                                href={m.media_url}
                                target="_blank"
                                rel="noreferrer"
                                className="underline"
                              >
                                Open attachment ({m.media_type || "file"})
                              </a>
                            )}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      </div>
                      <div className="mt-1 flex items-center gap-1 px-1 text-[10px] text-muted">
                        <span>{fmtTime(m.created_at)}</span>
                        {isOutbound && (
                          m.status === "failed" ? (
                            <span className="text-red-500">⚠ {m.error || "failed"}</span>
                          ) : m._pending ? (
                            <span>Sending…</span>
                          ) : (
                            <CheckCheck size={12} className="text-indigo-500" />
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              {/* Quick replies bar for WhatsApp */}
              {selected.channel === "whatsapp" && composerMode === "reply" && qr.data && qr.data.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto border-t border-border bg-card px-3 py-1.5">
                  {qr.data.map((r) => (
                    <button key={r.id} onClick={() => setText(r.body)} className="chip shrink-0 whitespace-nowrap hover:border-indigo-500">
                      {r.title}
                    </button>
                  ))}
                </div>
              )}

              {/* AI Polish suggestion bar */}
              {polish && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-amber-50/90 px-3 py-2 text-xs text-zinc-900 dark:bg-amber-950/60 dark:text-amber-100">
                  <span className="min-w-0 flex-1">
                    <b>AI Suggestion:</b> {polish}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="font-semibold text-indigo-600 dark:text-indigo-300"
                      onClick={() => {
                        setText(polish);
                        setPolish("");
                      }}
                    >
                      Use
                    </button>
                    <button type="button" className="text-muted" onClick={() => setPolish("")}>
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {/* Chatwoot-style Reply | Note composer card */}
              <div className="p-2.5 sm:p-3">
                <div
                  className={`overflow-hidden rounded-2xl border shadow-xs transition-colors ${
                    composerMode === "note"
                      ? "border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30"
                      : "border-border bg-card"
                  }`}
                >
                  <div className="flex items-center gap-4 border-b border-border/60 px-3.5 py-2 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setComposerMode("reply")}
                      className={`pb-0.5 transition ${
                        composerMode === "reply"
                          ? "border-b-2 border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-300"
                          : "text-muted hover:text-foreground"
                      }`}
                    >
                      Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setComposerMode("note")}
                      className={`pb-0.5 transition ${
                        composerMode === "note"
                          ? "border-b-2 border-amber-500 text-amber-700 dark:text-amber-300"
                          : "text-muted hover:text-foreground"
                      }`}
                    >
                      Note
                    </button>
                    {composerMode === "note" && (
                      <span className="ml-auto text-[10px] text-amber-700 dark:text-amber-300">Private to your team only</span>
                    )}
                  </div>

                  <textarea
                    rows={2}
                    className="w-full resize-none bg-transparent px-3.5 py-2.5 text-sm outline-none placeholder:text-muted"
                    placeholder={
                      composerMode === "note"
                        ? "Add a private internal note on this lead…"
                        : selected.channel === "instagram"
                        ? "Reply via Instagram DM… (Enter to send)"
                        : "Reply via WhatsApp… (Enter to send)"
                    }
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                  />

                  <div className="flex items-center justify-between px-3 py-2">
                    <div className="flex items-center gap-1">
                      {composerMode === "reply" && (
                        <>
                          <button
                            type="button"
                            title="Attach media"
                            onClick={() => setMediaOpen(true)}
                            className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-foreground"
                          >
                            <Paperclip size={15} />
                          </button>
                          <button
                            type="button"
                            title="AI Polish reply"
                            onClick={async () => {
                              if (!text.trim()) return;
                              const r = await api(`${activeThreadPrefix}/polish`, { method: "POST", body: { text } });
                              setPolish(r.text);
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted hover:bg-subtle hover:text-foreground"
                          >
                            <Zap size={14} className="text-amber-500" /> Polish
                          </button>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!text.trim()}
                      onClick={handleSend}
                      aria-label={composerMode === "note" ? "Save note" : "Send reply"}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold text-white shadow-xs transition active:scale-95 disabled:opacity-40 ${
                        composerMode === "note"
                          ? "bg-amber-600 hover:bg-amber-700"
                          : "bg-indigo-600 hover:bg-indigo-700"
                      }`}
                    >
                      <span>{composerMode === "note" ? "Save Note" : "Send"}</span>
                      <Send size={13} />
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <Empty
              text="Select a conversation"
              cta="Pick an Instagram or WhatsApp thread from the left Inbox panel"
            />
          )}
        </div>
      </div>

      {/* Media attachment modal */}
      <Modal
        open={mediaOpen}
        onClose={() => setMediaOpen(false)}
        title={`Send ${selected?.channel === "instagram" ? "Instagram" : "WhatsApp"} Media`}
      >
        <div className="space-y-3 text-sm">
          <select className="input" value={mediaForm.type} onChange={(e) => setMediaForm({ ...mediaForm, type: e.target.value })}>
            {selected?.channel !== "instagram" && <option value="document">PDF / Document</option>}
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
          {selected?.channel !== "instagram" && mediaForm.type === "document" && (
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
            disabled={!mediaForm.url.trim() || !selected}
            onClick={async () => {
              if (!selected) return;
              try {
                await api(`${activeThreadPrefix}/send-media`, {
                  method: "POST",
                  body: { to: selected.contactId, ...mediaForm, ig_username: selected.username },
                });
                setMediaOpen(false);
                setMediaForm({ type: "image", url: "", caption: "", filename: "" });
                thread.reload();
                reloadActiveConvs();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            Send Media
          </button>
        </div>
      </Modal>

      {/* New WhatsApp chat modal */}
      <Modal open={nc} onClose={() => setNc(false)} title="Start WhatsApp chat">
        <input className="input mb-3" placeholder="Search lead or enter +91…" value={numQ} onChange={(e) => setNumQ(e.target.value)} />
        {numQ.startsWith("+") && (
          <button
            className="btn btn-brand mb-3 w-full justify-center"
            onClick={() => {
              setSelected({ channel: "whatsapp", contactId: numQ });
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
                setSelected({ channel: "whatsapp", contactId: l.phone });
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
    </div>
  );
}
