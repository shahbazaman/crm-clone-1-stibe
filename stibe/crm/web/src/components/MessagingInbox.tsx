"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PageHeader, Tabs, Empty, ErrorBox, Modal } from "@/components/ui";
import { useApi, api, fdate, uploadFile } from "@/lib/api";
import { playSound } from "@/lib/sound";
import {
  Send,
  Sparkles,
  Plus,
  ArrowLeft,
  Paperclip,
  MessageSquare,
  Instagram,
  Mail,
  FileSpreadsheet,
  Globe,
  Settings,
  RefreshCw,
  FileText,
  Image as ImageIcon,
  Mic,
  X,
  Link2,
} from "lucide-react";

type ChannelMode = "whatsapp" | "instagram" | "email" | "sheets" | "other";

const CHANNEL_CONFIG: Record<
  ChannelMode,
  {
    label: string;
    pageTitle: string;
    pageSub: string;
    listTitle: string;
    prefix: string;
    headerCls: string;
    activePillCls: string;
    iconColorCls: string;
    avatarCls: string;
    badgeCls: string;
    searchPlaceholder: string;
    emptyTitle: string;
    emptyCta: string;
    inputPlaceholder: string;
    tabs: { id: string; label: string }[];
  }
> = {
  whatsapp: {
    label: "WhatsApp",
    pageTitle: "Chats",
    pageSub: "WhatsApp Cloud API & omnichannel inbox",
    listTitle: "WhatsApp Chats",
    prefix: "/whatsapp",
    headerCls: "bg-[#075E54]",
    activePillCls: "bg-emerald-600 text-white shadow-xs",
    iconColorCls: "text-[#25D366]",
    avatarCls: "bg-brand text-cream",
    badgeCls: "bg-emerald-600",
    searchPlaceholder: "Search or start new chat",
    emptyTitle: "No WhatsApp conversations",
    emptyCta: "WhatsApp conversations will appear here",
    inputPlaceholder: "Type a WhatsApp message…",
    tabs: [
      { id: "all", label: "All" },
      { id: "sales", label: "Sales" },
      { id: "hiring", label: "Hiring" },
    ],
  },
  instagram: {
    label: "Instagram",
    pageTitle: "Instagram DMs",
    pageSub: "Instagram Direct Messaging synced with CRM Leads",
    listTitle: "Instagram DMs",
    prefix: "/instagram",
    headerCls: "bg-gradient-to-r from-purple-700 via-rose-600 to-amber-500",
    activePillCls: "bg-gradient-to-r from-purple-600 via-rose-500 to-amber-500 text-white shadow-xs",
    iconColorCls: "text-[#E1306C]",
    avatarCls: "bg-gradient-to-tr from-purple-600 via-rose-500 to-amber-500",
    badgeCls: "bg-rose-600",
    searchPlaceholder: "Search Instagram handle or lead…",
    emptyTitle: "No Instagram conversations",
    emptyCta: "Inbound Instagram DMs will appear here automatically",
    inputPlaceholder: "Reply via Instagram DM…",
    tabs: [
      { id: "all", label: "All" },
      { id: "sales", label: "Sales" },
      { id: "support", label: "Support" },
      { id: "followup", label: "Follow-up" },
    ],
  },
  email: {
    label: "Mail",
    pageTitle: "Mail Inbox",
    pageSub: "Direct lead email replies & logged correspondence",
    listTitle: "Mail Threads",
    prefix: "/channels/email",
    headerCls: "bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600",
    activePillCls: "bg-blue-600 text-white shadow-xs",
    iconColorCls: "text-blue-600 dark:text-blue-400",
    avatarCls: "bg-blue-600",
    badgeCls: "bg-blue-600",
    searchPlaceholder: "Search lead name or email…",
    emptyTitle: "No email leads found",
    emptyCta: "Leads with an email address appear here automatically",
    inputPlaceholder: "Write an email reply…",
    tabs: [{ id: "all", label: "All Mail Leads" }],
  },
  sheets: {
    label: "Sheets",
    pageTitle: "Google Sheets",
    pageSub: "Synced Google Sheets & CSV imported leads",
    listTitle: "Google Sheets Leads",
    prefix: "/channels/sheets",
    headerCls: "bg-gradient-to-r from-emerald-700 via-green-600 to-teal-600",
    activePillCls: "bg-emerald-700 text-white shadow-xs",
    iconColorCls: "text-[#0F9D58]",
    avatarCls: "bg-emerald-600",
    badgeCls: "bg-emerald-700",
    searchPlaceholder: "Search synced sheet leads…",
    emptyTitle: "No Google Sheets leads yet",
    emptyCta: "Connect a Google Sheet under Settings → Integrations to import leads",
    inputPlaceholder: "Add follow-up note to this sheet lead…",
    tabs: [{ id: "all", label: "Synced Rows" }],
  },
  other: {
    label: "Other",
    pageTitle: "Other Channels",
    pageSub: "Web Forms, Inbound Calls, Meta & Manual lead timelines",
    listTitle: "Other Lead Sources",
    prefix: "/channels/other",
    headerCls: "bg-gradient-to-r from-violet-700 via-purple-600 to-indigo-600",
    activePillCls: "bg-violet-600 text-white shadow-xs",
    iconColorCls: "text-violet-600 dark:text-violet-400",
    avatarCls: "bg-violet-600",
    badgeCls: "bg-violet-600",
    searchPlaceholder: "Search source, campaign or lead…",
    emptyTitle: "No leads in this source",
    emptyCta: "Web Form, Meta, Call & Manual leads appear here",
    inputPlaceholder: "Log a CRM follow-up note…",
    tabs: [
      { id: "all", label: "All" },
      { id: "web_form", label: "Web Form" },
      { id: "meta", label: "Meta" },
      { id: "inbound_call", label: "Calls" },
      { id: "manual", label: "Manual" },
    ],
  },
};

function ChannelIcon({ mode, size = 13, className = "" }: { mode: ChannelMode; size?: number; className?: string }) {
  if (mode === "whatsapp") return <MessageSquare size={size} className={className} />;
  if (mode === "instagram") return <Instagram size={size} className={className} />;
  if (mode === "email") return <Mail size={size} className={className} />;
  if (mode === "sheets") return <FileSpreadsheet size={size} className={className} />;
  return <Globe size={size} className={className} />;
}

export default function MessagingInbox({ initialChannel = "whatsapp" }: { initialChannel?: ChannelMode }) {
  const me = useApi<any>("/me");
  const showIg = me.data?.channels?.show_instagram !== false && me.data?.show_instagram !== false;
  const showEmail = me.data?.channels?.show_email !== false;
  const showSheets = me.data?.channels?.show_sheets !== false;
  const showOther = me.data?.channels?.show_other !== false;

  const isVisible: Record<ChannelMode, boolean> = {
    whatsapp: true,
    instagram: showIg,
    email: showEmail,
    sheets: showSheets,
    other: showOther,
  };

  const [channel, setChannel] = useState<ChannelMode>(initialChannel);
  const effectiveChannel: ChannelMode = isVisible[channel] ? channel : "whatsapp";
  const cfg = CHANNEL_CONFIG[effectiveChannel];
  const isWaOrIg = effectiveChannel === "whatsapp" || effectiveChannel === "instagram";
  const isIg = effectiveChannel === "instagram";
  const isEmail = effectiveChannel === "email";
  const isSheets = effectiveChannel === "sheets";

  const [cat, setCat] = useState("all");
  const [qs, setQs] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [selMeta, setSelMeta] = useState<{ username?: string; email?: string; source?: string }>({});
  const [text, setText] = useState("");
  const [emailSubject, setEmailSubject] = useState("Follow-up from Naume CRM");
  const [err, setErr] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [polish, setPolish] = useState("");
  const [nc, setNc] = useState(false);
  const [numQ, setNumQ] = useState("");
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [stagedAttachments, setStagedAttachments] = useState<any[]>([]);
  const [urlFallbackOpen, setUrlFallbackOpen] = useState(false);
  const [mediaForm, setMediaForm] = useState<{ type: string; url: string; media_id?: string; caption: string; filename: string; previewUrl?: string; size?: number }>({ type: isIg ? "image" : "document", url: "", caption: "", filename: "" });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pickerAccept, setPickerAccept] = useState("*/*");

  const openDevicePicker = (accept: string, defaultType: string) => {
    setAttachMenuOpen(false);
    setPickerAccept(accept);
    if (isWaOrIg) setMediaForm((p) => ({ ...p, type: defaultType }));
    setTimeout(() => fileInputRef.current?.click(), 10);
  };

  const handleLocalFilePicked = async (file?: File | null) => {
    if (!file) return;
    setErr("");
    setUploadingFile(true);
    const localPreview = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
    try {
      const up = await uploadFile(`${cfg.prefix}/upload-file`, file);
      playSound("save");
      if (isWaOrIg) {
        setMediaForm({
          type: up.type || (file.type.startsWith("image/") ? "image" : file.type.startsWith("audio/") ? "audio" : file.type.startsWith("video/") ? "video" : "document"),
          url: up.url || "",
          media_id: up.media_id || undefined,
          filename: up.filename || file.name,
          caption: text || "",
          previewUrl: localPreview || up.url || undefined,
          size: up.size || file.size,
        });
        setUrlFallbackOpen(false);
        setMediaOpen(true);
      } else {
        setStagedAttachments((prev) => [...prev, { ...up, previewUrl: localPreview, size: up.size || file.size }]);
      }
    } catch (e: any) {
      playSound("error");
      setErr(e?.message || "Failed to upload file");
    } finally {
      setUploadingFile(false);
    }
  };

  useEffect(() => {
    setSel(null);
    setCat("all");
    setText("");
    setErr("");
    setStatusMsg("");
    setPolish("");
    setAttachMenuOpen(false);
    setStagedAttachments([]);
    setMediaForm({ type: effectiveChannel === "instagram" ? "image" : "document", url: "", caption: "", filename: "" });
  }, [effectiveChannel]);

  useEffect(() => {
    const onChannelsChanged = () => me.reload();
    window.addEventListener("naume:channels-changed", onChannelsChanged);
    return () => window.removeEventListener("naume:channels-changed", onChannelsChanged);
  }, [me.reload]);

  const convs = useApi<any[]>(
    `${cfg.prefix}/conversations?category=${encodeURIComponent(cat)}${qs ? "&q=" + encodeURIComponent(qs) : ""}`
  );
  const thread = useApi<any>(sel ? `${cfg.prefix}/messages/` + encodeURIComponent(sel) : null);
  const qr = useApi<any[]>(effectiveChannel === "whatsapp" ? "/whatsapp/quick-replies" : null);
  const sheetStatus = useApi<any>(isSheets ? "/settings/google-sheets/status" : null);
  const found = useApi<any>(nc && effectiveChannel === "whatsapp" && numQ.length > 1 ? "/search?q=" + encodeURIComponent(numQ) : null);

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const ch = sp.get("channel") as ChannelMode | null;
    if (ch && ch in CHANNEL_CONFIG && isVisible[ch]) setChannel(ch);
    const to = sp.get("to");
    if (to) setSel(to);
  }, [showIg, showEmail, showSheets, showOther]);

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
    if ((!text.trim() && !stagedAttachments.length) || !sel) return;
    setErr("");
    setStatusMsg("");
    try {
      const payload = isIg
        ? { to: sel, body: text, ig_username: selMeta.username }
        : effectiveChannel === "whatsapp"
        ? { to: sel, body: text }
        : isEmail
        ? { lead_id: sel, subject: emailSubject, body: text, attachments: stagedAttachments }
        : { lead_id: sel, body: text, attachments: stagedAttachments };

      await api(`${cfg.prefix}/send`, { method: "POST", body: payload });
      playSound("save");
      setText("");
      setStagedAttachments([]);
      setStatusMsg(isEmail ? "Email sent and logged on lead timeline." : isWaOrIg ? "" : "Follow-up note saved.");
      thread.reload();
      convs.reload();
    } catch (e: any) {
      playSound("error");
      setErr(e.message);
      thread.reload();
    }
  };

  const L: any[] = Array.isArray(found.data) ? found.data : [];
  const visibleChannels = (Object.keys(CHANNEL_CONFIG) as ChannelMode[]).filter((m) => isVisible[m]);

  if (initialChannel === "instagram" && me.data && !showIg) {
    return (
      <div className="bento p-8 text-center">
        <Instagram size={28} className="mx-auto mb-2 text-muted" />
        <h2 className="text-base font-bold">Instagram DM is hidden for this workspace</h2>
        <p className="mt-1 text-xs text-muted">
          Enable &ldquo;Instagram DM&rdquo; under Settings → Messaging &amp; Channels if your team handles Instagram leads.
        </p>
        <Link href="/settings?p=Instagram+DM" className="btn btn-brand mt-4">
          <Settings size={14} /> Open Settings
        </Link>
      </div>
    );
  }

  const getThreadKey = (c: any) =>
    isIg ? c.ig_user_id : effectiveChannel === "whatsapp" ? c.wa_number : c.lead_id;

  const getDisplayName = (c: any) =>
    isIg
      ? c.lead_name || c.ig_username || c.ig_user_id
      : effectiveChannel === "whatsapp"
      ? c.lead_name || c.wa_number
      : c.lead_name || c.email || c.phone || "Unnamed Lead";

  return (
    <>
      <PageHeader
        title={cfg.pageTitle}
        sub={cfg.pageSub}
        actions={
          <>
            {isWaOrIg && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={async () => {
                  try {
                    const r = await api(`${cfg.prefix}/classify-all`, { method: "POST" });
                    playSound("save");
                    setStatusMsg(`Classified ${r.classified} chats`);
                    convs.reload();
                  } catch (e: any) {
                    playSound("error");
                    setErr(e.message);
                  }
                }}
              >
                Route All
              </button>
            )}

            {effectiveChannel === "whatsapp" && (
              <button type="button" className="btn btn-brand" onClick={() => setNc(true)}>
                <Plus size={14} /> New chat
              </button>
            )}

            {isSheets && (
              <button
                type="button"
                className="btn btn-brand"
                disabled={syncingSheet}
                onClick={async () => {
                  setSyncingSheet(true);
                  setErr("");
                  setStatusMsg("");
                  try {
                    const out = await api<any>("/settings/google-sheets/sync", {
                      method: "POST",
                      body: { direction: "both" },
                    });
                    playSound("save");
                    setStatusMsg(`Google Sheets synced${out?.pulled != null ? ` (${out.pulled} rows)` : ""}.`);
                    convs.reload();
                    sheetStatus.reload();
                  } catch (e: any) {
                    playSound("error");
                    setErr(e.message);
                  } finally {
                    setSyncingSheet(false);
                  }
                }}
              >
                <RefreshCw size={13} className={syncingSheet ? "animate-spin" : ""} />
                {syncingSheet ? "Syncing…" : "Sync Sheet"}
              </button>
            )}
          </>
        }
      />

      <div className="mb-3 flex items-center">
        <div
          role="tablist"
          aria-label="Inbox channels"
          className="inline-flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-border bg-card p-1 shadow-2xs"
        >
          {visibleChannels.map((mode) => {
            const active = effectiveChannel === mode;
            const mCfg = CHANNEL_CONFIG[mode];
            return (
              <button
                key={mode}
                type="button"
                role="tab"
                data-sound="tab"
                aria-selected={active}
                aria-pressed={active}
                onClick={() => setChannel(mode)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  active ? mCfg.activePillCls : "text-muted hover:bg-subtle hover:text-foreground"
                }`}
              >
                <ChannelIcon mode={mode} size={14} className={active ? "text-white" : mCfg.iconColorCls} />
                <span>{mCfg.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <ErrorBox msg={err} />
      {statusMsg && (
        <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      <div className="bento animate-bento-reveal grid h-[calc(100dvh-14.5rem)] min-h-[460px] overflow-hidden md:h-[75vh] md:grid-cols-[340px_1fr]">
        {/* Conversation / Lead list */}
        <div className={`${sel ? "hidden md:flex" : "flex"} flex-col overflow-hidden border-r border-border bg-card`}>
          <div className={`${cfg.headerCls} p-3 text-white`}>
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold tracking-tight">
                <ChannelIcon mode={effectiveChannel} size={15} className="text-white" />
                {cfg.listTitle}
              </span>
              <span className="text-[11px] opacity-85">{(convs.data || []).length} threads</span>
            </div>
            <input
              className="h-8 w-full rounded-full bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-500 outline-none"
              placeholder={cfg.searchPlaceholder}
              value={qs}
              onChange={(e) => setQs(e.target.value)}
            />
          </div>

          {cfg.tabs.length > 1 && (
            <div className="px-3 pt-2">
              <Tabs value={cat} onChange={setCat} tabs={cfg.tabs} />
            </div>
          )}

          {isSheets && sheetStatus.data && (
            <div className="flex items-center justify-between gap-2 border-b border-border bg-subtle/40 px-3 py-1.5 text-[11px] text-muted">
              {sheetStatus.data.connection?.sheet_id ? (
                <span className="truncate">
                  Tab: <b>{sheetStatus.data.connection.tab || "Sheet1"}</b>
                  {sheetStatus.data.connection.last_sync_at
                    ? ` · Synced ${fdate(sheetStatus.data.connection.last_sync_at)}`
                    : " · Connected"}
                </span>
              ) : (
                <span>No sheet connected yet</span>
              )}
              <Link href="/settings?p=Google+Sheets" className="shrink-0 font-semibold text-brand hover:underline">
                Setup
              </Link>
            </div>
          )}

          <div className="flex-1 space-y-1 overflow-auto p-2">
            {convs.data?.length ? (
              convs.data.map((c) => {
                const key = getThreadKey(c);
                const display = getDisplayName(c);
                const subline = isEmail
                  ? `${c.email || ""}${c.last_body ? " · " + c.last_body : ""}`
                  : effectiveChannel === "other"
                  ? `${c.source || "manual"}${c.last_body ? " · " + c.last_body : ""}`
                  : c.last_body;
                return (
                  <button
                    key={key}
                    type="button"
                    data-sound="tab"
                    onClick={() => {
                      setSel(key);
                      setSelMeta({ username: c.ig_username, email: c.email, source: c.source });
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-all hover:bg-subtle active:scale-[0.99] ${
                      sel === key ? "bg-subtle ring-1 ring-border" : ""
                    }`}
                  >
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${cfg.avatarCls}`}>
                      {String(display || "?").replace(/[@+]/g, "")[0]?.toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-sm text-foreground">{display}</b>
                      <span className="block truncate text-xs text-muted">{subline || "No messages yet"}</span>
                    </span>
                    {c.unread > 0 && (
                      <span className={`live-pulse rounded-full px-1.5 text-[10px] font-bold text-white ${cfg.badgeCls}`}>
                        {c.unread}
                      </span>
                    )}
                  </button>
                );
              })
            ) : (
              <Empty text={cfg.emptyTitle} cta={cfg.emptyCta} />
            )}
          </div>
        </div>

        {/* Thread view */}
        <div className={`${sel ? "flex" : "hidden md:flex"} min-h-0 flex-col bg-[#efeae2] dark:bg-[#0b141a]`}>
          {sel ? (
            <>
              <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-white sm:px-4 ${cfg.headerCls}`}>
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
                    {((thread.data?.lead?.name || selMeta.username || selMeta.email || sel) + "")
                      .replace(/[@+]/g, "")
                      .slice(0, 2)
                      .toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <b className="block truncate text-sm">
                      {thread.data?.lead?.name || selMeta.username || selMeta.email || sel}
                    </b>
                    <p className="truncate font-mono text-[11px] text-white/85">
                      {isIg
                        ? selMeta.username || sel
                        : isEmail
                        ? thread.data?.lead?.email || selMeta.email || sel
                        : effectiveChannel === "whatsapp"
                        ? sel
                        : thread.data?.lead?.source || selMeta.source || "Lead"}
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

              {isEmail && thread.data && thread.data.smtp_configured === false && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/60 dark:text-amber-200">
                  <span>Email sending is disabled until SMTP or Resend is configured in Admin Settings.</span>
                  <Link href="/settings" className="font-bold underline">
                    Check Settings
                  </Link>
                </div>
              )}

              <div className="flex-1 space-y-2 overflow-auto p-3 sm:p-4">
                {thread.data?.messages?.length ? (
                  thread.data.messages.map((m: any) => {
                    const isOutbound = m.direction === "out" || m.direction === "outbound";
                    return (
                      <div
                        key={m.id}
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-xs sm:max-w-[70%] ${
                          isOutbound
                            ? isIg
                              ? "ml-auto bg-rose-50 text-zinc-900 dark:bg-rose-950/60 dark:text-zinc-100"
                              : isEmail
                              ? "ml-auto bg-blue-50 text-zinc-900 dark:bg-blue-950/60 dark:text-zinc-100"
                              : "ml-auto bg-[#d9fdd3] text-zinc-900 dark:bg-[#005c4b] dark:text-zinc-100"
                            : "bg-white text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                        }`}
                      >
                        {m.media_url && (
                          <div className="mb-1.5 text-xs">
                            {m.media_type === "image" ? (
                              <img src={m.media_url} alt={m.body || "Media"} className="max-h-48 rounded-lg object-cover" />
                            ) : (
                              <a href={m.media_url} target="_blank" rel="noreferrer" className="text-blue-600 underline dark:text-blue-400">
                                Open attachment ({m.media_type || "file"})
                              </a>
                            )}
                          </div>
                        )}
                        {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                          <div className="mb-1.5 flex flex-wrap gap-1.5">
                            {m.attachments.map((att: any, idx: number) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 rounded-lg border border-black/10 bg-black/5 px-2 py-1 text-[11px] font-medium dark:border-white/15 dark:bg-white/10"
                              >
                                <FileText size={11} />
                                {att.url ? (
                                  <a href={att.url} target="_blank" rel="noreferrer" className="underline">
                                    {att.filename}
                                  </a>
                                ) : (
                                  <span>{att.filename}</span>
                                )}
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <div className="mt-1 flex items-center justify-end gap-2 text-[10px] text-zinc-500 dark:text-zinc-400">
                          {m.type && !isWaOrIg && <span className="uppercase">{m.type.replace(/_/g, " ")}</span>}
                          <span>{fdate(m.created_at)}</span>
                          {m.status === "failed" && <span className="text-red-600">⚠ {m.error || "failed"}</span>}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="py-12 text-center text-xs text-muted">
                    {isEmail
                      ? "No logged emails yet. Compose and send the first reply below."
                      : isWaOrIg
                      ? "No messages yet."
                      : "No timeline notes yet. Add a follow-up note below."}
                  </p>
                )}
                <div ref={end} />
              </div>

              {effectiveChannel === "whatsapp" && qr.data && qr.data.length > 0 && (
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

              {isEmail && (
                <div className="border-t border-border bg-card px-3 pt-2">
                  <input
                    className="input h-8 text-xs"
                    placeholder="Email subject…"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                  />
                </div>
              )}

              {stagedAttachments.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-t border-border bg-subtle/40 px-3 py-2 text-xs">
                  {stagedAttachments.map((a, idx) => (
                    <div key={idx} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 shadow-xs">
                      {a.previewUrl ? (
                        <img src={a.previewUrl} alt={a.filename} className="h-4 w-4 rounded object-cover" />
                      ) : (
                        <FileText size={12} className="text-brand" />
                      )}
                      <span className="max-w-[160px] truncate font-medium">{a.filename}</span>
                      <button
                        type="button"
                        onClick={() => setStagedAttachments((prev) => prev.filter((_, j) => j !== idx))}
                        className="text-muted hover:text-foreground"
                        aria-label="Remove attachment"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="relative flex items-center gap-2 border-t border-border bg-card p-2.5 sm:p-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={pickerAccept}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    handleLocalFilePicked(f);
                  }}
                />
                {attachMenuOpen && (
                  <div className="bento animate-dropdown absolute bottom-14 left-2.5 z-30 w-56 p-2 shadow-xl">
                    <button
                      type="button"
                      onClick={() => openDevicePicker(".pdf,.doc,.docx,.txt,application/pdf", "document")}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-subtle"
                    >
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-indigo-500 text-white shadow-xs">
                        <FileText size={15} />
                      </span>
                      <div>
                        <div>Document</div>
                        <div className="text-[10px] font-normal text-muted">PDF, DOC, TXT</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => openDevicePicker("image/jpeg,image/png,image/webp,video/mp4", "image")}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-subtle"
                    >
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-rose-500 text-white shadow-xs">
                        <ImageIcon size={15} />
                      </span>
                      <div>
                        <div>Photos &amp; Videos</div>
                        <div className="text-[10px] font-normal text-muted">JPG, PNG, WebP, MP4</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => openDevicePicker("audio/*,.mp3,.m4a,.ogg,.aac,.wav", "audio")}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-subtle"
                    >
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-amber-500 text-white shadow-xs">
                        <Mic size={15} />
                      </span>
                      <div>
                        <div>Audio</div>
                        <div className="text-[10px] font-normal text-muted">Voice note, MP3, M4A</div>
                      </div>
                    </button>
                    {isWaOrIg && (
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          setUrlFallbackOpen(true);
                          setMediaOpen(true);
                        }}
                        className="mt-1 flex w-full cursor-pointer items-center gap-2 border-t border-border px-2.5 pt-2 pb-1 text-left text-[11px] font-medium text-muted hover:text-foreground"
                      >
                        <Link2 size={12} /> Use external HTTPS link
                      </button>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  disabled={uploadingFile}
                  title={uploadingFile ? "Uploading…" : "Attach local file"}
                  aria-label="Attach local file"
                  className="btn btn-ghost shrink-0 !px-2.5"
                  onClick={() => {
                    playSound("click");
                    setAttachMenuOpen((v) => !v);
                  }}
                >
                  <Paperclip size={14} className={uploadingFile ? "animate-spin" : ""} />
                </button>
                <button
                  type="button"
                  title="AI rewrite"
                  className="btn btn-ghost shrink-0 !px-2.5"
                  onClick={async () => {
                    if (!text.trim()) return;
                    const r = await api(`${cfg.prefix}/polish`, { method: "POST", body: { text } });
                    setPolish(r.text);
                  }}
                >
                  <Sparkles size={14} />
                  <span className="hidden sm:inline">Polish</span>
                </button>
                <input
                  className="input flex-1"
                  placeholder={cfg.inputPlaceholder}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                />
                <button
                  type="button"
                  data-sound="primary"
                  aria-label="Send message"
                  className={`btn shrink-0 ${cfg.activePillCls} hover:opacity-90`}
                  onClick={send}
                >
                  <Send size={14} />
                </button>
              </div>
            </>
          ) : (
            <Empty
              text="Pick a conversation"
              cta={`Select a ${cfg.label} item from the left${effectiveChannel === "whatsapp" ? " or click New chat" : ""}`}
            />
          )}
        </div>
      </div>

      <Modal open={mediaOpen} onClose={() => setMediaOpen(false)} title={`Send ${isIg ? "Instagram" : "WhatsApp"} File`}>
        <div className="space-y-3 text-sm">
          {mediaForm.previewUrl && mediaForm.type === "image" && (
            <div className="overflow-hidden rounded-xl border border-border bg-subtle/40 p-2 text-center">
              <img src={mediaForm.previewUrl} alt={mediaForm.filename || "Preview"} className="mx-auto max-h-52 rounded-lg object-contain" />
            </div>
          )}
          {mediaForm.filename && !mediaForm.previewUrl && (
            <div className="flex items-center gap-2.5 rounded-xl border border-border bg-subtle/50 p-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/15 text-brand">
                <FileText size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{mediaForm.filename}</p>
                <p className="text-[11px] text-muted">
                  {mediaForm.type.toUpperCase()} {mediaForm.size ? `· ${(mediaForm.size / 1024).toFixed(1)} KB` : ""}
                </p>
              </div>
            </div>
          )}
          {(!mediaForm.url && !mediaForm.media_id || urlFallbackOpen) && (
            <>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-border p-3">
                <div className="text-xs text-muted">Choose a photo, PDF brochure, video or audio from your device</div>
                <button
                  type="button"
                  onClick={() => openDevicePicker(isIg ? "image/*,video/mp4,audio/*" : ".pdf,.doc,.docx,.txt,image/*,audio/*,video/mp4", isIg ? "image" : "document")}
                  className="btn btn-brand shrink-0 text-xs"
                >
                  Choose File
                </button>
              </div>
              {urlFallbackOpen && (
                <>
                  <select className="input" value={mediaForm.type} onChange={(e) => setMediaForm({ ...mediaForm, type: e.target.value })}>
                    {!isIg && <option value="document">PDF / Document</option>}
                    <option value="image">Image</option>
                    <option value="audio">Audio / Voice note</option>
                    <option value="video">Video</option>
                  </select>
                  <input
                    className="input"
                    placeholder="Public HTTPS file URL"
                    value={mediaForm.url}
                    onChange={(e) => setMediaForm({ ...mediaForm, url: e.target.value })}
                  />
                </>
              )}
            </>
          )}
          <input
            className="input"
            placeholder="Add a caption (optional)"
            value={mediaForm.caption}
            onChange={(e) => setMediaForm({ ...mediaForm, caption: e.target.value })}
          />
          <button
            type="button"
            className="btn btn-brand w-full justify-center"
            disabled={(!mediaForm.url.trim() && !mediaForm.media_id) || !sel || uploadingFile}
            onClick={async () => {
              try {
                await api(`${cfg.prefix}/send-media`, {
                  method: "POST",
                  body: {
                    to: sel,
                    type: mediaForm.type,
                    url: mediaForm.url || undefined,
                    media_id: mediaForm.media_id || undefined,
                    filename: mediaForm.filename || undefined,
                    caption: mediaForm.caption,
                    ig_username: selMeta.username,
                  },
                });
                setMediaOpen(false);
                setUrlFallbackOpen(false);
                setMediaForm({ type: isIg ? "image" : "document", url: "", caption: "", filename: "" });
                thread.reload();
                convs.reload();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            {uploadingFile ? "Uploading…" : "Send"}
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
