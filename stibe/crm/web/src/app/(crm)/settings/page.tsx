"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { ChevronDown, ChevronRight, GripVertical, Plus, Search, Trash2, CheckCircle2, RefreshCw } from "lucide-react";
import { PageHeader, Card, Field, ErrorBox, Table, Loading, Kpi, PasswordInput } from "@/components/ui";
import { useApi, api, fdate } from "@/lib/api";
import { playSound } from "@/lib/sound";

const KnowledgeBasePanel = dynamic(() => import("@/components/SettingsExtras").then((m) => m.KnowledgeBasePanel), { ssr: false, loading: () => <Loading /> });
const LeadRoutingPanel = dynamic(() => import("@/components/SettingsExtras").then((m) => m.LeadRoutingPanel), { ssr: false, loading: () => <Loading /> });
const WhatsAppFlowsPanel = dynamic(() => import("@/components/SettingsExtras").then((m) => m.WhatsAppFlowsPanel), { ssr: false, loading: () => <Loading /> });
const AutomationsPanel = dynamic(() => import("@/components/SettingsExtras").then((m) => m.AutomationsPanel), { ssr: false, loading: () => <Loading /> });
const GoogleSyncPanel = dynamic(() => import("@/components/SettingsExtras").then((m) => m.GoogleSyncPanel), { ssr: false, loading: () => <Loading /> });
const UsageRetentionPanel = dynamic(() => import("@/components/SettingsExtras").then((m) => m.UsageRetentionPanel), { ssr: false, loading: () => <Loading /> });

const GROUPS: Record<string, string[]> = {
  Workspace: ["General", "Work activity", "Automations", "AI Usage & Retention"],
  "Leads & Pipeline": ["Pipeline Stages", "Lead Categories", "Lead Routing", "Lead Columns", "Lead Sources", "Tags"],
  Marketing: ["Campaign Categories", "Region Rules"],
  "Messaging & Channels": ["WhatsApp Connections", "WhatsApp Flows", "Instagram DM", "Auto-Reply & AI"],
  Integrations: ["Knowledge Base (RAG)", "Facebook / Meta", "Meta CAPI", "Exotel", "Browser WebRTC", "Android Call Sync", "AI keys", "Web Forms", "Google Sheets", "Google Calendar"],
  "Team & Access": ["Team Members"],
  System: ["Activity Log"],
};

const STAGE_SUBTITLES: Record<string, string> = {
  "Pipeline Stages": "Kanban columns & stage groups",
  "Lead Categories": "Department categories & sub-categories for organizing leads",
  "Lead Routing": "Round-robin & campaign assignment rules",
  "Knowledge Base (RAG)": "Upload FAQs, brochures & pricing for Naume Bot + WhatsApp AI",
  "WhatsApp Flows": "Keyword & multi-step interactive customer drip flows",
  "Instagram DM": "Instagram Direct Messaging inside the Messages inbox & visibility toggle",
  Automations: "Inactive lead nudges & automatic call Whisper transcription",
  "AI Usage & Retention": "Daily AI/STT quota meter & opt-in call recording retention",
  "Facebook / Meta": "Lead sync & ad accounts",
  "WhatsApp Connections": "Connected business numbers & webhook",
  "Auto-Reply & AI": "Greeting messages & AI agent behavior",
  "Browser WebRTC": "Headset & mic calling inside Chrome via SIP/WSS or Exotel/Twilio Voice",
  "Android Call Sync": "Internal SIM call ingestion, Neon/R2 audio uploads & AI transcript hook",
};

const STAGE_PRESET_COLORS = [
  "#3b82f6",
  "#8b5cf6",
  "#f59e0b",
  "#06b6d4",
  "#10b981",
  "#ef4444",
  "#6b7280",
];

const STAGE_SUGGESTIONS = [
  { label: "Warm Lead", color: "#f59e0b" },
  { label: "Fee Quote Sent", color: "#8b5cf6" },
  { label: "Parent Callback", color: "#06b6d4" },
  { label: "Enrolled", color: "#10b981" },
];

function Save({ onSave, label = "Save" }: { onSave: () => Promise<any>; label?: string }) {
  const [m, setM] = useState("");
  return (
    <div className="mt-3 flex items-center gap-3">
      <button
        type="button"
        className="btn btn-brand"
        onClick={async () => {
          try {
            await onSave();
            playSound("save");
            setM("Saved ✓");
          } catch (e: any) {
            setM("⚠ " + e.message);
          }
        }}
      >
        {label}
      </button>
      {m && <span className="text-sm text-muted">{m}</span>}
    </div>
  );
}

function Integration({ provider, fields, note }: { provider: string; fields: [string, string][]; note?: string }) {
  const { data } = useApi<any>("/settings/integrations/" + provider);
  const [f, setF] = useState<any>({});
  useEffect(() => {
    if (data) setF(data);
  }, [data]);
  if (!data) return <Loading />;
  return (
    <>
      {note && <p className="mb-3 text-sm text-muted">{note}</p>}
      {fields.map(([k, l]) => (
        <Field key={k} label={l}>
          <input className="input" placeholder={`Enter ${l}`} value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        </Field>
      ))}
      <Save onSave={() => api("/settings/integrations/" + provider, { method: "PUT", body: f })} />
    </>
  );
}

function Stages() {
  const { data, reload } = useApi<any[]>("/settings/stages");
  const [s, setS] = useState<any[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  useEffect(() => {
    if (data) setS(data);
  }, [data]);

  const up = (i: number, k: string, v: any) =>
    setS((prev) => prev.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const setGroup = (i: number, group: "open" | "won" | "lost") =>
    setS((prev) =>
      prev.map((x, j) =>
        j === i
          ? {
              ...x,
              is_won: group === "won",
              is_lost: group === "lost",
            }
          : x
      )
    );

  const moveRow = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= s.length || to >= s.length) return;
    const next = [...s];
    const [picked] = next.splice(from, 1);
    next.splice(to, 0, picked);
    setS(next);
    playSound("toggle");
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">
        Configure kanban columns and stage groups. Drag rows to reorder, then save. Click &apos;Add Stage&apos; for name and color suggestions.
      </p>

      <div className="space-y-2">
        {s.map((x, i) => {
          const groupValue = x.is_won ? "won" : x.is_lost ? "lost" : "open";
          const isOver = overIdx === i && dragIdx !== i;
          return (
            <div
              key={x.slug || `new-${i}`}
              draggable
              onDragStart={() => setDragIdx(i)}
              onDragOver={(e) => {
                e.preventDefault();
                if (overIdx !== i) setOverIdx(i);
              }}
              onDragLeave={() => setOverIdx((cur) => (cur === i ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIdx !== null) moveRow(dragIdx, i);
                setDragIdx(null);
                setOverIdx(null);
              }}
              onDragEnd={() => {
                setDragIdx(null);
                setOverIdx(null);
              }}
              className={`flex flex-wrap items-center gap-2.5 rounded-xl border bg-card px-3 py-2 transition ${
                isOver
                  ? "border-blue-500 ring-2 ring-blue-500/25"
                  : dragIdx === i
                  ? "opacity-50 border-border"
                  : "border-border hover:border-foreground/20"
              }`}
            >
              <span
                className="cursor-grab text-muted hover:text-foreground active:cursor-grabbing"
                title="Drag row to reorder"
              >
                <GripVertical size={15} />
              </span>

              <input
                className="input h-8 min-w-44 flex-1 text-xs font-medium"
                value={x.label || ""}
                placeholder="Stage name"
                onChange={(e) => up(i, "label", e.target.value)}
              />

              <select
                aria-label="Stage group"
                value={groupValue}
                onChange={(e) => setGroup(i, e.target.value as "open" | "won" | "lost")}
                className="input h-8 w-24 text-xs font-medium"
              >
                <option value="open">Open</option>
                <option value="won">Won</option>
                <option value="lost">Lost</option>
              </select>

              <label
                className="relative h-7 w-7 shrink-0 cursor-pointer rounded-lg border border-border shadow-2xs"
                style={{ backgroundColor: x.color || "#71717a" }}
                title="Pick custom color"
              >
                <input
                  type="color"
                  className="sr-only"
                  value={x.color || "#71717a"}
                  onChange={(e) => up(i, "color", e.target.value)}
                />
              </label>

              <div className="flex items-center gap-1">
                {STAGE_PRESET_COLORS.map((hex) => {
                  const selected = String(x.color || "").toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => {
                        playSound("click");
                        up(i, "color", hex);
                      }}
                      className={`h-4 w-4 cursor-pointer rounded-full transition ${
                        selected ? "ring-2 ring-foreground ring-offset-1 ring-offset-card scale-110" : "hover:scale-110"
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Color ${hex}`}
                    />
                  );
                })}
              </div>

              <span className="w-16 font-mono text-[11px] text-muted">{x.color || "#71717a"}</span>

              <button
                type="button"
                onClick={() => {
                  playSound("delete");
                  setS(s.filter((_, j) => j !== i));
                }}
                className="ml-auto cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                title="Remove stage"
                aria-label="Remove stage"
              >
                <Trash2 size={14} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          className="btn btn-ghost cursor-pointer text-xs"
          onClick={() => {
            playSound("click");
            const sug = STAGE_SUGGESTIONS[s.length % STAGE_SUGGESTIONS.length];
            setS([...s, { label: sug.label, color: sug.color, is_won: false, is_lost: false }]);
          }}
        >
          <Plus size={14} />
          <span>Add Stage</span>
        </button>

        <div className="[&>div]:mt-0">
          <Save
            onSave={async () => {
              await api("/settings/stages", { method: "PUT", body: { stages: s } });
              reload();
            }}
            label="Save Pipeline"
          />
        </div>
      </div>
    </div>
  );
}

function List({ path, cols, fields }: { path: string; cols: string[]; fields: [string, string][] }) {
  const { data, reload } = useApi<any[]>("/settings/" + path);
  const [f, setF] = useState<any>({});
  const [err, setErr] = useState("");
  return (
    <>
      <ErrorBox msg={err} />
      <div className="mb-3 flex flex-wrap gap-2">
        {fields.map(([k, p]) => (
          <input
            key={k}
            className="input w-full sm:max-w-48"
            placeholder={p}
            value={f[k] || ""}
            onChange={(e) => setF({ ...f, [k]: e.target.value })}
          />
        ))}
        <button
          className="btn btn-brand"
          onClick={async () => {
            try {
              await api("/settings/" + path, { method: "POST", body: f });
              playSound("save");
              setF({});
              reload();
            } catch (e: any) {
              setErr(e.message);
            }
          }}
        >
          Add
        </button>
      </div>
      <Table
        cols={[...cols, ""]}
        empty="None yet."
        rows={(data || []).map((d) => [
          ...cols.map((c) => d[c.toLowerCase()] ?? "—"),
          <button
            key="d"
            className="text-xs text-red-600"
            onClick={() => api(`/settings/${path}/${d.id}`, { method: "DELETE" }).then(reload)}
          >
            Delete
          </button>,
        ])}
      />
    </>
  );
}

function Meta() {
  const { data, reload } = useApi<any>("/settings/meta");
  const [tok, setTok] = useState("");
  const [m, setM] = useState("");
  if (!data) return <Loading />;

  const activePage = (data.pages || []).find((p: any) => p.is_active);
  const activeAcct = (data.accounts || []).find((a: any) => a.is_active);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-subtle/40 p-4">
        <div className="text-sm font-bold text-foreground">Meta Business Manager</div>
        <div className="mt-2 flex items-center gap-2 text-xs text-muted">
          <CheckCircle2 size={15} className={data.connection ? "text-emerald-600" : "text-muted"} />
          {data.connection ? (
            <span>
              Connected as <b className="text-foreground">{data.connection.user_name}</b>
              {activeAcct ? ` · Ad Account: ${activeAcct.ad_account_id}` : ""}
            </span>
          ) : (
            <span>Not connected yet — connect with your Meta System User / Graph token below.</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Connected Pages" value={(data.pages || []).length} />
        <Kpi label="Ad Accounts" value={(data.accounts || []).length} />
        <Kpi label="Active Page" value={activePage ? "Active" : "None"} />
        <Kpi label="Webhook Status" value={data.connection ? "Ready" : "Pending"} />
      </div>

      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-1 text-sm font-bold text-foreground">Lead Sync & Connection</div>
        <p className="mb-3 text-xs text-muted">
          Paste a Meta access token with <code>leads_retrieval, pages_show_list, pages_manage_metadata, ads_read, ads_management</code>. Leads arrive via <code>/api/webhooks/meta</code>.
        </p>
        <div className="flex flex-wrap gap-2">
          <PasswordInput
            wrapperClassName="flex-1 min-w-56"
            placeholder="Meta Access Token"
            value={tok}
            onChange={(e) => setTok(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-brand"
            onClick={async () => {
              try {
                const r = await api("/settings/meta/connect", { method: "POST", body: { token: tok } });
                playSound("save");
                const errs = [r.pagesError && `Pages: ${r.pagesError}`, r.accountsError && `Ads: ${r.accountsError}`].filter(Boolean).join(" · ");
                setM(`Connected ${r.user}: ${r.pages} pages, ${r.adAccounts} ad accounts${errs ? " (" + errs + ")" : ""}`);
                setTok("");
                reload();
              } catch (e: any) {
                setM("⚠ " + e.message);
              }
            }}
          >
            <RefreshCw size={13} />
            <span>{data.connection ? "Reconnect / Sync" : "Connect Meta"}</span>
          </button>
        </div>
        {m && <p className="mt-2 text-xs text-muted">{m}</p>}
      </div>

      {(data.pages.length > 0 || data.accounts.length > 0) ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-4">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Lead-source Page</h4>
            {data.pages.length > 0 ? (
              <div className="space-y-1.5">
                {data.pages.map((p: any) => (
                  <label key={p.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      checked={p.is_active}
                      onChange={() => api("/settings/meta/select", { method: "POST", body: { page_id: p.page_id } }).then(reload)}
                    />
                    <span>{p.page_name}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted">No Facebook Pages assigned to this Meta user/system user.</p>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card p-4">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Ad Account</h4>
            {data.accounts.length > 0 ? (
              <div className="space-y-1.5">
                {data.accounts.map((a: any) => (
                  <label key={a.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      checked={a.is_active}
                      onChange={() =>
                        api("/settings/meta/select", { method: "POST", body: { ad_account_id: a.ad_account_id } }).then(reload)
                      }
                    />
                    <span>
                      {a.name} ({a.ad_account_id})
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted">No Ad Accounts assigned to this Meta user/system user.</p>
            )}
          </div>
        </div>
      ) : data.connection ? (
        <div className="rounded-2xl border border-amber-300/70 bg-amber-50/50 p-4 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
          <b>0 Pages and 0 Ad Accounts returned by Meta.</b> In Meta Business Manager → <b>System Users → Assign Assets</b>, assign your <b>Facebook Page</b> and <b>Ad Account</b> (Full Control) to this user, generate a token with <code>pages_show_list</code>, <code>leads_retrieval</code>, <code>ads_read</code>, and click <b>Reconnect / Sync</b>.
        </div>
      ) : null}
    </div>
  );
}

function WA() {
  const { data, reload } = useApi<any>("/settings/whatsapp");
  const [f, setF] = useState<any>({});
  const [msg, setMsg] = useState("");
  const qr = useApi<any[]>("/whatsapp/quick-replies");
  const [q, setQ] = useState<any>({});
  const [ar, setAr] = useState<any>(null);
  useEffect(() => {
    if (data) setAr(data.autoreply);
  }, [data]);
  if (!data || !ar) return <Loading />;
  return (
    <>
      <h4 className="mb-2 text-sm font-semibold">Connections</h4>
      {data.connections.map((c: any) => (
        <p key={c.id} className="mb-1 text-sm">
          {c.display_number || c.phone_number_id} — {c.status}
        </p>
      ))}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {[
          ["phone_number_id", "Phone number ID"],
          ["waba_id", "WABA ID"],
          ["display_number", "Display number"],
          ["token", "Permanent access token"],
        ].map(([k, l]) =>
          k === "token" ? (
            <PasswordInput key={k} placeholder={l} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          ) : (
            <input
              key={k}
              className="input"
              type="text"
              placeholder={l}
              onChange={(e) => setF({ ...f, [k]: e.target.value })}
            />
          )
        )}
      </div>
      <button
        className="btn btn-brand mt-2"
        onClick={async () => {
          try {
            const r = await api("/settings/whatsapp/connect", { method: "POST", body: f });
            setMsg(`Connected. Webhook: <API>/api/webhooks/whatsapp · Verify token: ${r.verify_token}`);
            reload();
          } catch (e: any) {
            setMsg("⚠ " + e.message);
          }
        }}
      >
        Connect number
      </button>
      <p className="mt-2 break-all text-xs text-muted">{msg}</p>

      <h4 className="mt-6 mb-2 text-sm font-semibold">Quick replies</h4>
      <div className="mb-2 flex flex-wrap gap-2">
        <input className="input w-full sm:max-w-40" placeholder="Title" onChange={(e) => setQ({ ...q, title: e.target.value })} />
        <input className="input flex-1" placeholder="Message" onChange={(e) => setQ({ ...q, body: e.target.value })} />
        <button className="btn btn-ghost" onClick={() => api("/whatsapp/quick-replies", { method: "POST", body: q }).then(qr.reload)}>
          Add
        </button>
      </div>
      {qr.data?.map((r) => (
        <p key={r.id} className="text-sm">
          <b>{r.title}</b> — {r.body}{" "}
          <button className="text-xs text-red-600" onClick={() => api("/whatsapp/quick-replies/" + r.id, { method: "DELETE" }).then(qr.reload)}>
            ×
          </button>
        </p>
      ))}

      <h4 className="mt-6 mb-2 text-sm font-semibold">Auto-reply</h4>
      <label className="mb-2 block text-sm">
        <input type="checkbox" checked={!!ar.enabled} onChange={(e) => setAr({ ...ar, enabled: e.target.checked })} /> Reply to first message from a new contact
      </label>
      <label className="mb-2 block text-sm">
        <input type="checkbox" checked={!!ar.ai} onChange={(e) => setAr({ ...ar, ai: e.target.checked })} /> Use AI (message below becomes business instructions)
      </label>
      <textarea className="input" rows={3} placeholder="Type auto-reply greeting or AI instructions (e.g. Answer course & fee questions concisely)..." value={ar.message || ""} onChange={(e) => setAr({ ...ar, message: e.target.value })} />
      <Save onSave={() => api("/settings/whatsapp/autoreply", { method: "PUT", body: ar })} />
    </>
  );
}

function ChannelVisibilityCard() {
  const channels = useApi<any>("/settings/channels");
  const [vis, setVis] = useState({
    show_instagram: true,
    show_email: true,
    show_sheets: true,
    show_other: true,
  });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (channels.data) {
      setVis({
        show_instagram: channels.data.show_instagram !== false,
        show_email: channels.data.show_email !== false,
        show_sheets: channels.data.show_sheets !== false,
        show_other: channels.data.show_other !== false,
      });
    }
  }, [channels.data]);

  const ITEMS = [
    { key: "show_instagram" as const, label: "Instagram DM", desc: "Show Instagram DMs tab inside the Messages Inbox" },
    { key: "show_email" as const, label: "Mail / Email", desc: "Show Mail inbox tab & email activity threads" },
    { key: "show_sheets" as const, label: "Google Sheets", desc: "Show synced Google Sheets / CSV leads in Messages" },
    { key: "show_other" as const, label: "Other Channels", desc: "Show Web Forms, Calls & Manual leads in Messages" },
  ];

  const onToggle = async (key: keyof typeof vis, checked: boolean) => {
    const next = { ...vis, [key]: checked };
    setVis(next);
    setErr("");
    try {
      await api("/settings/channels", { method: "PUT", body: next });
      window.dispatchEvent(new Event("naume:channels-changed"));
      playSound("save");
      setMsg("Inbox channel visibility updated.");
    } catch (e: any) {
      setErr(e?.message || "Failed to update channel visibility");
    }
  };

  return (
    <div className="rounded-xl border border-border bg-subtle/40 p-4 text-sm">
      <h4 className="font-semibold text-foreground">Messages Tab &amp; Channel Visibility</h4>
      <p className="mt-0.5 text-xs text-muted">
        Show or hide omnichannel tabs in Messages depending on which lead channels your team uses.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {ITEMS.map((item) => (
          <label
            key={item.key}
            className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-3 py-2.5 text-xs transition hover:border-brand/50"
          >
            <span className="min-w-0">
              <b className="block text-foreground">{item.label}</b>
              <span className="block text-[11px] text-muted">{item.desc}</span>
            </span>
            <input
              type="checkbox"
              checked={vis[item.key]}
              onChange={(e) => onToggle(item.key, e.target.checked)}
              className="h-4 w-4 shrink-0 accent-brand"
            />
          </label>
        ))}
      </div>
      {err && <p className="mt-2 text-xs text-error">{err}</p>}
      {msg && !err && <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">{msg}</p>}
    </div>
  );
}

function InstagramSettings() {
  const { data, reload } = useApi<any>("/settings/instagram");
  const [f, setF] = useState<any>({ ig_account_id: "", ig_username: "", page_id: "", access_token: "" });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  return (
    <div className="space-y-5 text-sm">
      <ChannelVisibilityCard />

      {err && <ErrorBox msg={err} />}
      {msg && <p className="text-sm text-emerald-700 dark:text-emerald-400">{msg}</p>}

      <div>
        <h4 className="mb-2 font-semibold">Connected Instagram Accounts</h4>
        {data?.connections?.length ? (
          <div className="mb-4 space-y-2">
            {data.connections.map((c: any) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs">
                <div>
                  <b>{c.ig_username ? `@${c.ig_username}` : c.ig_account_id}</b>
                  <span className="ml-2 font-mono text-muted">ID: {c.ig_account_id}</span>
                  {c.verify_token && <span className="ml-2 font-mono text-muted">Verify token: {c.verify_token}</span>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="chip">{c.status}</span>
                  <button
                    type="button"
                    className="text-red-600 hover:underline"
                    onClick={async () => {
                      await api("/settings/instagram/" + c.id, { method: "DELETE" });
                      reload();
                    }}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mb-4 text-xs text-muted">No Instagram Business account connected yet.</p>
        )}

        <h4 className="mb-2 font-semibold">Connect Instagram Business Account</h4>
        <p className="mb-3 text-xs text-muted">
          Webhook URL: <code className="rounded bg-subtle px-1.5 py-0.5 font-mono">&lt;API&gt;/api/webhooks/instagram</code>
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Instagram Account ID *">
            <input className="input" placeholder="e.g. 17841400..." value={f.ig_account_id} onChange={(e) => setF({ ...f, ig_account_id: e.target.value })} />
          </Field>
          <Field label="Instagram Username (optional)">
            <input className="input" placeholder="e.g. naume.official" value={f.ig_username} onChange={(e) => setF({ ...f, ig_username: e.target.value })} />
          </Field>
          <Field label="Linked Facebook Page ID (optional)">
            <input className="input" placeholder="Page ID if routing via Page token" value={f.page_id} onChange={(e) => setF({ ...f, page_id: e.target.value })} />
          </Field>
          <Field label="Access Token *">
            <PasswordInput placeholder="Paste Instagram / Page access token" value={f.access_token} onChange={(e) => setF({ ...f, access_token: e.target.value })} />
          </Field>
        </div>
        <button
          type="button"
          className="btn btn-brand mt-2"
          onClick={async () => {
            setErr("");
            try {
              const r = await api("/settings/instagram/connect", { method: "POST", body: f });
              setMsg(`Connected. Webhook: <API>/api/webhooks/instagram · Verify token: ${r.verify_token}`);
              setF({ ig_account_id: "", ig_username: "", page_id: "", access_token: "" });
              reload();
            } catch (e: any) {
              setErr(e.message);
            }
          }}
        >
          Connect Instagram
        </button>
      </div>
    </div>
  );
}

function LeadCategoriesSettings() {
  const { data, reload } = useApi<any[]>("/settings/lead-categories");
  const [f, setF] = useState({ category: "", sub_category: "", color: "#3b82f6" });
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">
        Group leads by sales department (Category) and sub-group (Sub-category) — visible under Leads → Categories view.
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
        <input
          className="input sm:col-span-4"
          placeholder="Department / Category (e.g. Global Visa)"
          value={f.category}
          onChange={(e) => setF({ ...f, category: e.target.value })}
        />
        <input
          className="input sm:col-span-4"
          placeholder="Sub-category (e.g. Tourist Visa)"
          value={f.sub_category}
          onChange={(e) => setF({ ...f, sub_category: e.target.value })}
        />
        <input
          type="color"
          className="h-10 w-full cursor-pointer rounded-xl border border-border bg-card p-1 sm:col-span-2"
          value={f.color}
          onChange={(e) => setF({ ...f, color: e.target.value })}
        />
        <button
          type="button"
          className="btn btn-brand justify-center sm:col-span-2"
          disabled={!f.category.trim()}
          onClick={async () => {
            await api("/settings/lead-categories", { method: "POST", body: f });
            setF({ category: "", sub_category: "", color: "#3b82f6" });
            reload();
          }}
        >
          Add
        </button>
      </div>
      <Table
        cols={["Department", "Sub-category", "Color", ""]}
        empty="No department categories added yet."
        rows={(data || []).map((c: any) => [
          <b key="cat">{c.category}</b>,
          <span key="sub">{c.sub_category || "—"}</span>,
          <span key="col" className="inline-block h-4 w-4 rounded-full border border-border" style={{ backgroundColor: c.color || "#6366f1" }} />,
          <button
            key="del"
            type="button"
            className="text-xs text-red-600 hover:underline"
            onClick={async () => {
              await api("/settings/lead-categories/" + c.id, { method: "DELETE" });
              reload();
            }}
          >
            Delete
          </button>,
        ])}
      />
    </div>
  );
}

function General() {
  const { data } = useApi<any>("/settings/general");
  const [f, setF] = useState<any>({});
  useEffect(() => {
    if (data) setF(data);
  }, [data]);
  const [pw, setPw] = useState<any>({ current: "", next: "" });
  if (!data) return <Loading />;
  return (
    <>
      <p className="mb-3 text-sm text-muted">
        Workspace: {data.workspace} · Plan: {data.plan}
      </p>
      <Field label="Company name">
        <input className="input" placeholder="e.g. Naume Academy" value={f.company_name || ""} onChange={(e) => setF({ ...f, company_name: e.target.value })} />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Timezone">
          <select className="input" value={f.timezone || "Asia/Kolkata"} onChange={(e) => setF({ ...f, timezone: e.target.value })}>
            <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
            <option value="Asia/Dubai">Asia/Dubai (GST)</option>
            <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
            <option value="UTC">UTC</option>
          </select>
        </Field>
        <Field label="Currency">
          <select className="input" value={f.currency || "INR"} onChange={(e) => setF({ ...f, currency: e.target.value })}>
            <option value="INR">INR (₹)</option>
            <option value="USD">USD ($)</option>
            <option value="AED">AED</option>
          </select>
        </Field>
        <Field label="Date Format">
          <select className="input" value={f.date_format || "DD/MM/YYYY"} onChange={(e) => setF({ ...f, date_format: e.target.value })}>
            <option value="DD/MM/YYYY">DD/MM/YYYY</option>
            <option value="MM/DD/YYYY">MM/DD/YYYY</option>
            <option value="YYYY-MM-DD">YYYY-MM-DD</option>
          </select>
        </Field>
      </div>
      <Save onSave={() => api("/settings/general", { method: "PUT", body: f })} />
      <div className="mt-5">
        <ChannelVisibilityCard />
      </div>
      <h4 className="mt-6 mb-2 text-sm font-semibold">Change my password</h4>
      <div className="flex flex-wrap gap-2">
        <PasswordInput
          wrapperClassName="w-full sm:max-w-48"
          placeholder="Current"
          value={pw.current}
          onChange={(e) => setPw({ ...pw, current: e.target.value })}
        />
        <PasswordInput
          wrapperClassName="w-full sm:max-w-48"
          placeholder="New (10+)"
          value={pw.next}
          onChange={(e) => setPw({ ...pw, next: e.target.value })}
        />
        <Save label="Update" onSave={() => api("/me/password", { method: "POST", body: pw })} />
      </div>
    </>
  );
}

function Panel({ p }: { p: string }) {
  if (p === "General") return <General />;
  if (p === "Automations") return <AutomationsPanel />;
  if (p === "AI Usage & Retention") return <UsageRetentionPanel />;
  if (p === "Pipeline Stages") return <Stages />;
  if (p === "Lead Categories") return <LeadCategoriesSettings />;
  if (p === "Lead Routing") return <LeadRoutingPanel />;
  if (p === "Knowledge Base (RAG)") return <KnowledgeBasePanel />;
  if (p === "WhatsApp Flows") return <WhatsAppFlowsPanel />;
  if (p === "Instagram DM") return <InstagramSettings />;
  if (p === "Facebook / Meta") return <Meta />;
  if (p === "WhatsApp Connections" || p === "Auto-Reply & AI") return <WA />;
  if (p === "Lead Sources") return <List path="sources" cols={["Slug", "Label"]} fields={[["slug", "slug (e.g. referral)"], ["label", "Label"]]} />;
  if (p === "Tags") return <List path="tags" cols={["Name", "Color"]} fields={[["name", "Tag name"], ["color", "#hex"]]} />;
  if (p === "Campaign Categories") return <List path="campaign-categories" cols={["Name"]} fields={[["name", "Category name"]]} />;
  if (p === "Exotel")
    return (
      <Integration
        provider="exotel"
        note="From Exotel dashboard → API settings. Set the call StatusCallback to <API>/api/webhooks/exotel/<your tenant id>."
        fields={[
          ["sid", "Account SID"],
          ["subdomain", "Subdomain (api.in.exotel.com)"],
          ["api_key", "API key"],
          ["api_token", "API token"],
          ["exophone", "ExoPhone (caller ID)"],
        ]}
      />
    );
  if (p === "Browser WebRTC") return <WebRtcSettings />;
  if (p === "Android Call Sync") return <AndroidSyncPanel />;
  if (p === "Meta CAPI")
    return (
      <Integration
        provider="meta_capi"
        note="Sends conversion events (e.g. Closed → Purchase) back to Meta. Map stages to events via /settings/capi."
        fields={[
          ["pixel_id", "Pixel / Dataset ID"],
          ["access_token", "Conversions API access token"],
        ]}
      />
    );
  if (p === "AI keys")
    return (
      <Integration
        provider="ai"
        note="Optional per-workspace override. Supports Groq (gsk_...), OpenRouter (sk-or-...), Gemini, and xAI Grok (xai-...)."
        fields={[
          ["openrouter_key", "OpenRouter API key (sk-or-v1-...)"],
          ["openrouter_model", "OpenRouter model (e.g. openai/gpt-4o)"],
          ["groq_key", "Groq API key (gsk_...)"],
          ["groq_model", "Groq model (auto or llama-3.3-70b-versatile)"],
          ["gemini_key", "Gemini API key"],
        ]}
      />
    );
  if (p === "Google Sheets") return <GoogleSyncPanel mode="sheets" />;
  if (p === "Google Calendar") return <GoogleSyncPanel mode="calendar" />;
  if (p === "Team Members") return <Link href="/team" className="btn btn-brand">Open Team</Link>;
  if (p === "Activity Log") return <LogPanel />;
  if (p === "Web Forms") return <Forms />;
  if (p === "Work activity") return <WorkAct />;
  if (p === "Lead Columns") return <Cols />;
  return <p className="text-sm text-muted">Region rules: {p}</p>;
}

function LogPanel() {
  const { data } = useApi<any[]>("/settings/activity-log");
  return (
    <Table
      cols={["When", "User", "Action", "Entity"]}
      empty="No activity."
      rows={(data || []).map((a) => [fdate(a.created_at), a.user_name || "system", a.action, a.entity || "—"])}
    />
  );
}

function WebRtcSettings() {
  const { data } = useApi<any>("/settings/integrations/webrtc");
  const [f, setF] = useState<any>({ provider: "sip_wss", enabled: false });
  useEffect(() => {
    if (data) setF({ provider: "sip_wss", enabled: false, ...data });
  }, [data]);
  if (!data) return <Loading />;
  return (
    <div className="space-y-3">
      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-subtle/40 px-3 py-2.5 text-sm font-medium">
        <input
          type="checkbox"
          checked={Boolean(f.enabled)}
          onChange={(e) => setF({ ...f, enabled: e.target.checked })}
        />
        <span>Enable Browser WebRTC Softphone for team counselors</span>
      </label>

      <Field label="WebRTC Provider">
        <select
          className="input"
          value={f.provider || "sip_wss"}
          onChange={(e) => setF({ ...f, provider: e.target.value })}
        >
          <option value="sip_wss">SIP over WebSocket (WSS / Asterisk / FreeSWITCH)</option>
          <option value="exotel_webrtc">Exotel AgentStream WebRTC</option>
          <option value="twilio_voice">Twilio Voice JS SDK</option>
        </select>
      </Field>

      {[
        ["wss_url", "WebSocket Signaling URL (e.g. wss://sip.yourdomain.com:8089/ws)"],
        ["sip_domain", "SIP Domain / Realm"],
        ["caller_id", "Outbound Caller ID / ExoPhone"],
        ["app_sid", "Application / TwiML / ExoML App SID (optional)"],
        ["api_key", "WebRTC API Key / Account SID"],
        ["api_secret", "WebRTC API Secret / Auth Token"],
        ["stun_url", "ICE STUN/TURN URL (default: stun:stun.l.google.com:19302)"],
      ].map(([k, l]) => (
        <Field key={k} label={l}>
          {/secret|token/i.test(k) ? (
            <PasswordInput value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          ) : (
            <input className="input" type="text" value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          )}
        </Field>
      ))}
      <Save onSave={() => api("/settings/integrations/webrtc", { method: "PUT", body: f })} />
    </div>
  );
}

function AndroidSyncPanel() {
  const { data } = useApi<any>("/calls/methods");
  const pol = useApi<any>("/settings/dial-policy");
  const devs = useApi<any[]>("/devices");
  const [f, setF] = useState<any>(null);
  const [devName, setDevName] = useState("");
  const [devSim, setDevSim] = useState("");
  const [pairedToken, setPairedToken] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (pol.data) setF(pol.data);
  }, [pol.data]);

  if (!data || !f) return <Loading />;

  const readyCount = (devs.data || []).filter((d) => d.dialCapable && d.hasPushToken).length;

  return (
    <div className="space-y-5 text-xs">
      {/* Click-to-Call Policy Card */}
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-bold text-foreground">Click-to-Call (PC → Android Phone)</div>
            <p className="text-muted">Push dial commands to registered Android phones via high-priority FCM.</p>
          </div>
          <span className="rounded-full border border-border bg-subtle px-2.5 py-0.5 font-semibold text-foreground">
            {readyCount} phone(s) ready
          </span>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-subtle/40 px-3 py-2 font-semibold text-foreground">
          <input
            type="checkbox"
            checked={Boolean(f.enabled)}
            onChange={(e) => setF({ ...f, enabled: e.target.checked })}
          />
          <span>Enable Click-to-Call for workspace</span>
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Phone Dial Mode">
            <select
              className="input text-xs"
              value={f.mode || "ask"}
              onChange={(e) => setF({ ...f, mode: e.target.value })}
            >
              <option value="ask">Ask first (1-tap notification — recommended)</option>
              <option value="auto">Auto-dial immediately on phone</option>
            </select>
          </Field>

          <Field label="Default Country (ISO2)">
            <input
              className="input text-xs uppercase"
              maxLength={2}
              value={f.default_country || "IN"}
              onChange={(e) => setF({ ...f, default_country: e.target.value.toUpperCase() })}
            />
          </Field>

          <Field label="Allowed Countries (comma-separated ISO2, blank = all)">
            <input
              className="input text-xs"
              placeholder="IN,AE,SG"
              value={(f.allowed_countries || []).join(",")}
              onChange={(e) =>
                setF({
                  ...f,
                  allowed_countries: e.target.value
                    .split(",")
                    .map((x) => x.trim().toUpperCase())
                    .filter(Boolean),
                })
              }
            />
          </Field>

          <Field label="Blocked Prefixes (comma-separated)">
            <input
              className="input text-xs"
              placeholder="+1900,+449"
              value={(f.blocked_prefixes || []).join(",")}
              onChange={(e) =>
                setF({
                  ...f,
                  blocked_prefixes: e.target.value
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                })
              }
            />
          </Field>

          <Field label="Max Calls / Day per User">
            <input
              type="number"
              className="input text-xs"
              placeholder="50"
              value={f.max_per_day_user ?? 50}
              onChange={(e) => setF({ ...f, max_per_day_user: Number(e.target.value) || 50 })}
            />
          </Field>

          <Field label="Max Calls / Day per Device">
            <input
              type="number"
              className="input text-xs"
              placeholder="100"
              value={f.max_per_day_device ?? 100}
              onChange={(e) => setF({ ...f, max_per_day_device: Number(e.target.value) || 100 })}
            />
          </Field>

          <Field label="Min Gap Between Calls (seconds)">
            <input
              type="number"
              className="input text-xs"
              placeholder="10"
              value={f.min_gap_seconds ?? 10}
              onChange={(e) => setF({ ...f, min_gap_seconds: Number(e.target.value) || 0 })}
            />
          </Field>

          <Field label="Recording Match Window (minutes)">
            <input
              type="number"
              className="input text-xs"
              placeholder="30"
              value={f.recording_match_window_min ?? 30}
              onChange={(e) => setF({ ...f, recording_match_window_min: Number(e.target.value) || 30 })}
            />
          </Field>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
          <input
            type="checkbox"
            checked={Boolean(f.require_known_number)}
            onChange={(e) => setF({ ...f, require_known_number: e.target.checked })}
          />
          <span>Always confirm before dialing from web UI</span>
        </label>

        <div className="rounded-xl border border-amber-300/70 bg-amber-50/50 p-3 text-[11px] text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
          <b>Toll-Fraud & Recording Consent Notice:</b> Emergency and USSD codes are always blocked. Keep daily caps and &quot;Ask first&quot; enabled to prevent accidental dials. Calls placed from your paired Android phone may be recorded — ensure legal recording consent under local regulations.
        </div>

        <Save
          label="Save Click-to-Call Policy"
          onSave={async () => {
            await api("/settings/dial-policy", { method: "PUT", body: f });
            pol.reload();
          }}
        />
      </div>

      {/* Pair & Manage Registered Android Phones */}
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <div className="text-sm font-bold text-foreground">Registered Android Phones</div>
        <div className="flex flex-wrap gap-2">
          <input
            className="input h-8 flex-1 min-w-40 text-xs"
            placeholder="Phone label (e.g. Admissions Desk Redmi)"
            value={devName}
            onChange={(e) => setDevName(e.target.value)}
          />
          <input
            className="input h-8 w-40 text-xs font-mono"
            placeholder="SIM no. (optional)"
            value={devSim}
            onChange={(e) => setDevSim(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-brand text-xs"
            onClick={async () => {
              setMsg("");
              try {
                const res = await api<any>("/devices", {
                  method: "POST",
                  body: { name: devName.trim(), ...(devSim.trim() ? { simNumber: devSim.trim() } : {}) },
                });
                playSound("save");
                setPairedToken(res.deviceToken);
                setDevName("");
                setDevSim("");
                devs.reload();
              } catch (e: any) {
                setMsg("⚠ " + e.message);
              }
            }}
          >
            Pair Phone
          </button>
        </div>

        {msg && <p className="text-red-600">{msg}</p>}

        {pairedToken && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50/60 p-3 dark:border-emerald-800 dark:bg-emerald-950/30">
            <div className="font-semibold text-emerald-800 dark:text-emerald-200">
              Device Token Created (copy now — shown once):
            </div>
            <code className="mt-1 block break-all rounded bg-card p-2 font-mono text-[11px] text-foreground">
              {pairedToken}
            </code>
          </div>
        )}

        <div className="divide-y divide-border/70">
          {(devs.data || []).length ? (
            (devs.data || []).map((d: any) => (
              <div key={d.id} className="flex items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-semibold text-foreground">
                    {d.name}
                    {d.simNumber ? <span className="ml-2 font-mono text-[11px] text-muted">{d.simNumber}</span> : null}
                  </div>
                  <div className="text-[11px] text-muted">
                    {d.user_name} · {d.dialCapable && d.hasPushToken ? "FCM ready" : "Waiting for Android app FCM registration"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => api("/devices/" + d.id, { method: "DELETE" }).then(() => devs.reload())}
                  className="rounded-lg border border-border px-2.5 py-1 text-[11px] text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  Revoke
                </button>
              </div>
            ))
          ) : (
            <p className="py-3 text-muted">No Android phones paired yet. Pair a device above or sign in from your Android app.</p>
          )}
        </div>
      </div>

      {/* Cloudflare R2 & Android Sync Contract */}
      <div className="rounded-2xl border border-border bg-subtle/40 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-foreground">Cloudflare R2 Audio Storage</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              data.android_sim?.r2_ready
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
            }`}
          >
            {data.android_sim?.r2_ready ? "R2 Connected" : "Set R2_ENDPOINT / keys in API .env"}
          </span>
        </div>
        <p className="mt-1.5 text-muted">
          Your internal Android recorder app uploads compressed call audio (.m4a/.mp3) directly to Cloudflare R2 using a short-lived presigned URL, then ingests call metadata and triggers or receives AI transcripts/translations.
        </p>
      </div>

      <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <div className="font-bold text-foreground">Android App API Contract</div>
        <code className="block overflow-x-auto rounded-lg bg-subtle p-2 font-mono text-[11px]">
          PUT /api/mobile/fcm-token · GET /api/mobile/commands/pending · GET /api/mobile/commands/:id · POST /api/mobile/commands/:id/ack · POST /api/mobile/upload-url · POST /api/mobile/sync/init
        </code>
        <code className="block overflow-x-auto rounded-lg bg-subtle p-2 font-mono text-[11px]">
          POST /api/v1/crm/calls/upload-url · POST /api/v1/crm/calls/mobile-ingest · POST /api/v1/crm/calls/:id/analyze
        </code>
      </div>
    </div>
  );
}

function Forms() {
  const { data, reload } = useApi<any[]>("/settings/web-forms");
  const [n, setN] = useState("");
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <input className="input w-full sm:max-w-xs" placeholder="Form name" value={n} onChange={(e) => setN(e.target.value)} />
        <button
          className="btn btn-brand"
          onClick={() =>
            api("/settings/web-forms", { method: "POST", body: { name: n } }).then(() => {
              playSound("save");
              setN("");
              reload();
            })
          }
        >
          Create
        </button>
      </div>
      {data?.map((f) => (
        <div key={f.id} className="mb-2 rounded-xl border border-border p-3 text-sm">
          <b>{f.name}</b>
          <p className="break-all font-mono text-xs text-muted">
            POST {"<API>"}/api/public/forms/{f.public_key} — JSON {"{ name, phone, email, … }"}
          </p>
        </div>
      ))}
    </>
  );
}

function WorkAct() {
  const { data } = useApi<any>("/settings/work-activity");
  const [f, setF] = useState<any>({});
  useEffect(() => {
    if (data) setF(data);
  }, [data]);
  return (
    <>
      {[
        ["idle_after_sec", "Mark idle after (seconds)"],
        ["away_after_sec", "Mark away after (seconds)"],
      ].map(([k, l]) => (
        <Field key={k} label={l}>
          <input type="number" className="input max-w-48" placeholder={k === "idle_after_sec" ? "120" : "600"} value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: +e.target.value })} />
        </Field>
      ))}
      <Save onSave={() => api("/settings/work-activity", { method: "PUT", body: f })} />
    </>
  );
}

function Cols() {
  const { data } = useApi<any[]>("/settings/lead-columns");
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => {
    if (data) setSel(data.filter((d) => d.shown).map((d) => d.key));
  }, [data]);
  return (
    <>
      <p className="mb-3 text-sm text-muted">
        Custom fields found on your leads (e.g. from Meta forms). Tick the ones to show in the Leads detail.
      </p>
      {data?.length ? (
        data.map((c) => (
          <label key={c.key} className="mb-1 flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={sel.includes(c.key)}
              onChange={(e) => setSel(e.target.checked ? [...sel, c.key] : sel.filter((k) => k !== c.key))}
            />
            {c.key} <span className="text-muted">({c.leads} leads)</span>
          </label>
        ))
      ) : (
        <p className="text-sm text-muted">No custom fields yet.</p>
      )}
      <Save onSave={() => api("/settings/lead-columns", { method: "PUT", body: { keys: sel } })} />
    </>
  );
}

function S() {
  const sp = useSearchParams();
  const [p, setP] = useState(sp.get("p") || "General");
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const filteredGroups = Object.entries(GROUPS)
    .map(([g, items]) => {
      const matched = search.trim()
        ? items.filter((i) => i.toLowerCase().includes(search.toLowerCase()) || g.toLowerCase().includes(search.toLowerCase()))
        : items;
      return [g, matched] as [string, string[]];
    })
    .filter(([, items]) => items.length > 0);

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Settings"
        sub="Everything you can configure in one place — workspace, leads, WhatsApp, calls, and integrations."
      />
      <div className="grid gap-4 md:grid-cols-[240px_1fr]">
        <aside className="bento self-start p-3 text-xs">
          <div className="relative mb-3">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              className="input h-8 w-full pl-8 text-xs"
              placeholder="Search settings..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <nav className="flex gap-3 overflow-x-auto md:block md:space-y-2">
            {filteredGroups.map(([g, items]) => {
              const isOpen = search.trim() ? true : !collapsed[g];
              return (
                <div key={g} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [g]: !c[g] }))}
                    className="flex w-full cursor-pointer items-center justify-between px-1.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted hover:text-foreground"
                  >
                    <span className="flex items-center gap-1">
                      {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                      <span>{g}</span>
                    </span>
                    <span className="font-mono text-[10px] opacity-70">{items.length}</span>
                  </button>
                  {isOpen && (
                    <div className="mt-0.5 flex gap-1 md:block md:space-y-0.5">
                      {items.map((i) => {
                        const active = p === i;
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              playSound("tab");
                              setP(i);
                            }}
                            className={`block cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors md:w-full ${
                              active
                                ? "bg-subtle font-semibold text-foreground"
                                : "text-muted hover:bg-subtle/60 hover:text-foreground"
                            }`}
                          >
                            {i}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>

        <Card title={p}>
          {STAGE_SUBTITLES[p] && <p className="-mt-2 mb-3 text-xs text-muted">{STAGE_SUBTITLES[p]}</p>}
          <Panel p={p} />
        </Card>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <S />
    </Suspense>
  );
}
