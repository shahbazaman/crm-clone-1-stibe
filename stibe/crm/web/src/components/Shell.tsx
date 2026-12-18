"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  House, LayoutDashboard, Target, TrendingUp, Users, MessageSquare,
  Kanban, CalendarDays, SquareCheckBig, BarChart3, IndianRupee, Trash2, Check, CheckCheck,
  Search, Crown, Coffee, RefreshCw, Settings, Moon, Sun, Bell, LogOut,
  Utensils, Pause, ChevronLeft, Menu, X, Megaphone, MessageCircle, Volume2, VolumeX, Plus
} from "lucide-react";
import dynamic from "next/dynamic";
import Logo from "./Logo";
import InstallAppButton from "./InstallAppButton";
import { api, useApi } from "@/lib/api";
import { inferSoundForElement, isSoundOn, playSound, setSoundOn } from "@/lib/sound";
import {
  applyThemeTokens,
  hydratePreferencesFromServer,
  readStoredAppearance,
  toggleAppearanceWithWipe,
} from "@/lib/themeManager";

const Enceladus = dynamic(() => import("./Enceladus"), { ssr: false });
const QuickActionsModal = dynamic(() => import("./QuickActionsModal"), { ssr: false });

const NAV = [
  ["/overview", "Dashboard", House, null, null],
  ["/dashboard", "Marketing", LayoutDashboard, ["admin", "sub_admin", "manager"], null],
  ["/ads", "Ads Manager", Target, ["admin", "sub_admin", "manager"], "ads_manager"],
  ["/sales-dashboard", "Sales", TrendingUp, ["admin", "sub_admin", "manager"], null],
  ["/leads", "Leads", Users, null, "leads"],
  ["/messages", "Messages", MessageSquare, null, "whatsapp"],
  ["/pipeline", "Pipeline", Kanban, null, "pipeline"],
  ["/calendar", "Calendar", CalendarDays, null, "calendar"],
  ["/reminders", "Tasks", SquareCheckBig, null, "reminders"],
  ["/reports", "Reports", BarChart3, ["admin", "sub_admin", "manager"], "reports"],
  ["/forecast", "Forecast", TrendingUp, ["admin", "sub_admin", "manager"], "forecasting"],
  ["/fee-payments", "Payments", IndianRupee, null, "fee_payment"],
] as const;

const EXTRA_ROUTES: [string, string][] = [
  ["/settings", "Settings"],
  ["/team", "Team"],
  ["/calls", "Call Analytics"],
  ["/promotions", "Promotions"],
  ["/trash", "Trash"],
  ["/ads/create", "Post an Ad"],
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [dark, setDark] = useState(false);
  const [sound, setSound] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [dockMore, setDockMore] = useState(false);
  const [menu, setMenu] = useState<"" | "break" | "notif">("");
  const [notifTab, setNotifTab] = useState<"all" | "unread" | "messages">("all");
  const [cmd, setCmd] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [selIdx, setSelIdx] = useState(0);
  const [brk, setBrk] = useState<string | null>(null);
  const [brkStartedAt, setBrkStartedAt] = useState<string | null>(null);
  const [brkSecs, setBrkSecs] = useState(0);
  const [brkAlertDismissed, setBrkAlertDismissed] = useState(false);
  const [brkAlertedSound, setBrkAlertedSound] = useState(false);

  const me = useApi<any>("/me");
  const unread = useApi<any>("/whatsapp/unread");
  const igUnread = useApi<any>(ready && me.data?.show_instagram !== false ? "/instagram/unread" : null);
  const rem = useApi<any>("/reminders/summary");
  const notifSum = useApi<any>(ready ? "/notifications/summary" : null);
  const notifs = useApi<any[]>(ready && menu === "notif" ? "/notifications" : null);
  const prefsHydrated = useRef(false);

  useEffect(() => {
    setReady(true);
    const { theme, mode } = readStoredAppearance();
    applyThemeTokens(theme, mode);
    setDark(mode === "dark");
    setCollapsed(localStorage.getItem("stibe_sidebar_collapsed") === "1");
    setSound(isSoundOn());
    const onThemeChange = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d?.mode) setDark(d.mode === "dark");
    };
    const onCh = () => me.reload();
    window.addEventListener("naume-theme-change", onThemeChange);
    window.addEventListener("naume:channels-changed", onCh);
    return () => {
      window.removeEventListener("naume-theme-change", onThemeChange);
      window.removeEventListener("naume:channels-changed", onCh);
    };
  }, []);

  useEffect(() => {
    if (!prefsHydrated.current && me.data?.ui_prefs) {
      prefsHydrated.current = true;
      hydratePreferencesFromServer(me.data.ui_prefs);
      if (me.data.ui_prefs.mode === "dark" || me.data.ui_prefs.mode === "light") {
        setDark(me.data.ui_prefs.mode === "dark");
      }
    }
  }, [me.data?.ui_prefs]);

  useEffect(() => {
    setMobileNav(false);
    setDockMore(false);
    setMenu("");
  }, [path]);

  // Global contextual micro-sound delegation for interactive UI controls
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el) return;
      const kind = inferSoundForElement(el);
      if (kind) playSound(kind);
    };
    document.addEventListener("click", onClick);
    const onWheel = () => {
      const a = document.activeElement as HTMLInputElement | null;
      if (a && a.tagName === "INPUT" && a.type === "number") a.blur();
    };
    document.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("wheel", onWheel);
    };
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        playSound("toggle");
        setCmd(true);
      }
      if (e.key === "Escape") {
        setCmd(false);
        setMobileNav(false);
        setDockMore(false);
        setMenu("");
      }
    };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, []);

  useEffect(() => {
    const s = q.trim();
    if (!s) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      api("/search?q=" + encodeURIComponent(s))
        .then((res) => {
          setHits(Array.isArray(res) ? res : []);
          setSelIdx(0);
        })
        .catch(() => setHits([]))
        .finally(() => setSearching(false));
    }, 150);
    return () => clearTimeout(t);
  }, [q]);

  const pageHits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const all: [string, string][] = [...NAV.map(([h, l]) => [h, l] as [string, string]), ...EXTRA_ROUTES];
    return all.filter(([h, l]) => l.toLowerCase().includes(s) || h.toLowerCase().includes(s)).slice(0, 4);
  }, [q]);

  const combinedResults = useMemo(() => {
    return [
      ...hits.map((h) => ({ kind: "lead" as const, key: h.id, label: h.name || h.phone || "Lead", sub: h.phone || h.email || h.stage, href: "/leads?lead=" + h.id })),
      ...pageHits.map(([h, l]) => ({ kind: "page" as const, key: h, label: `Go to ${l}`, sub: h, href: h })),
    ];
  }, [hits, pageHits]);

  useEffect(() => {
    if (!ready) return;
    let tabs = 0;
    const sw = () => { if (document.hidden) tabs++; };
    document.addEventListener("visibilitychange", sw);
    let last = Date.now();
    const act = () => (last = Date.now());
    ["mousemove", "keydown", "click"].forEach((e) => addEventListener(e, act));
    const beat = () => {
      const idle = Date.now() - last;
      api<any>("/work/heartbeat", {
        method: "POST",
        body: {
          state: brk ? "on_break" : document.hidden || idle > 600000 ? "away" : idle > 120000 ? "idle" : "active",
          tab_switches: tabs,
        },
      })
        .then((res) => {
          if (res?.onBreak && res.breakStartedAt) {
            setBrkStartedAt(res.breakStartedAt);
          }
          if (res?.breakOverLimit) {
            notifs.reload();
          }
        })
        .catch(() => {});
      tabs = 0;
    };
    beat();
    const iv = setInterval(beat, 90000);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", sw);
      ["mousemove", "keydown", "click"].forEach((e) => removeEventListener(e, act));
    };
  }, [ready, brk]);

  useEffect(() => {
    if (ready) {
      api<any>("/work/break")
        .then((b) => {
          setBrk(b.kind || null);
          setBrkStartedAt(b.started_at || null);
          setBrkSecs(Number(b.elapsed_sec || 0));
        })
        .catch(() => {});
    }
  }, [ready]);

  useEffect(() => {
    if (!brk || !brkStartedAt) {
      setBrkSecs(0);
      setBrkAlertDismissed(false);
      setBrkAlertedSound(false);
      return;
    }
    const tick = () => {
      const sec = Math.max(0, Math.floor((Date.now() - new Date(brkStartedAt).getTime()) / 1000));
      setBrkSecs(sec);
    };
    tick();
    const id = setInterval(tick, 15_000);
    return () => clearInterval(id);
  }, [brk, brkStartedAt]);

  useEffect(() => {
    if (brk && brkSecs >= 3600 && !brkAlertedSound) {
      setBrkAlertedSound(true);
      playSound("toggle");
      notifs.reload();
    }
  }, [brk, brkSecs, brkAlertedSound, notifs.reload]);

  const setBreak = async (kind: string | null) => {
    const res = await api<any>("/work/break", { method: "POST", body: { kind } });
    setBrk(kind);
    setBrkStartedAt(kind ? res?.started_at || new Date().toISOString() : null);
    setBrkSecs(0);
    setBrkAlertDismissed(false);
    setBrkAlertedSound(false);
    setMenu("");
  };

  const toggleSidebar = () => {
    playSound("toggle");
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("stibe_sidebar_collapsed", next ? "1" : "0");
  };

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    setSoundOn(next);
    if (next) playSound("toggle");
  };

  if (me.error && !me.data) {
    return (
      <div className="p-8 text-sm">
        <p className="font-semibold text-red-600">{me.error}</p>
        <button className="btn btn-ghost mt-3" onClick={() => router.replace("/login")}>
          Go to login
        </button>
      </div>
    );
  }
  const u = me.data;
  const features: string[] | null = Array.isArray(u?.features) ? u.features : null;
  const iconBtn =
    "relative grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted transition-all duration-150 hover:bg-subtle hover:text-foreground active:scale-95";
  const initials = (u?.name || "")
    .split(" ")
    .map((x: string) => x[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase() || "·";
  const logout = async () => {
    playSound("toggle");
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    localStorage.removeItem("stibe_token");
    router.push("/login");
  };

  const totalChatUnread = (unread.data?.messages || 0) + (me.data?.show_instagram !== false ? igUnread.data?.messages || 0 : 0);

  const allowNav = (roles: readonly string[] | null, feat: string | null) => {
    if (roles && u?.role && !roles.includes(u.role)) return false;
    if (feat && Array.isArray(u?.features) && u.features.length > 0 && !u.features.includes(feat)) return false;
    return true;
  };

  const renderNavLink = (h: string, l: string, IconComp: any, isCollapsed: boolean) => {
    const on = path === h || path.startsWith(h + "/") || (h === "/messages" && path.startsWith("/instagram"));
    return (
      <Link
        key={h}
        href={h}
        prefetch={true}
        title={l}
        className={`crm-nav-link group flex items-center gap-3 rounded-2xl py-1.5 min-h-[44px] text-[13.5px] transition-colors ${
          isCollapsed ? "justify-center px-0" : "px-2.5"
        } ${on ? "is-active" : "font-medium text-muted hover:bg-subtle/70 hover:text-foreground"}`}
      >
        <span
          className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-150 ${
            on
              ? "bg-primary text-primary-fg shadow-xs"
              : "text-muted group-hover:scale-105 group-hover:text-foreground"
          }`}
        >
          <IconComp size={19} strokeWidth={1.85} />
          {isCollapsed && h === "/reminders" && rem.data?.pending > 0 && (
            <span className="absolute -right-1.5 -top-1 rounded-full bg-rose-600 px-1.5 py-0.5 text-[9px] font-extrabold leading-none text-white shadow-xs">
              {rem.data.pending > 99 ? "99+" : rem.data.pending}
            </span>
          )}
          {isCollapsed && h === "/messages" && totalChatUnread > 0 && (
            <span className="absolute -right-1.5 -top-1 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-extrabold leading-none text-white shadow-xs">
              {totalChatUnread > 99 ? "99+" : totalChatUnread}
            </span>
          )}
        </span>
        {!isCollapsed && (
          <span className="flex min-w-0 flex-1 items-center justify-between">
            <span className="truncate">{l}</span>
            {h === "/reminders" && rem.data?.pending > 0 && (
              <span className="ml-2 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                {rem.data.pending > 99 ? "99+" : rem.data.pending}
              </span>
            )}
            {h === "/messages" && totalChatUnread > 0 && (
              <span className="ml-2 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                {totalChatUnread > 99 ? "99+" : totalChatUnread}
              </span>
            )}
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] overflow-hidden">
      {/* Desktop fixed collapsible sidebar */}
      <aside
        className={`hidden h-full min-h-0 shrink-0 flex-col py-3 pl-3 pr-2 transition-[width] duration-200 ease-[var(--ease-out)] md:flex ${
          collapsed ? "w-[84px]" : "w-[248px]"
        }`}
      >
        <div className="bento flex h-full min-h-0 flex-col overflow-hidden">
          <div
            className={`flex shrink-0 items-center border-b border-border/70 px-3 py-3 ${
              collapsed ? "justify-center" : "justify-between"
            }`}
          >
            {collapsed ? (
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="group flex h-11 w-11 items-center justify-center rounded-full bg-subtle ring-1 ring-border transition-all hover:scale-105 hover:ring-brand/40 active:scale-95"
              >
                <img src="/icon.png" alt="Naume" width={26} height={26} className="rounded-lg object-contain" />
              </button>
            ) : (
              <>
                <Link href="/overview" className="min-w-0 truncate transition-opacity hover:opacity-85">
                  <Logo size={30} />
                </Link>
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label="Close sidebar"
                  title="Close sidebar"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-muted transition-all hover:bg-subtle hover:text-foreground active:scale-95"
                >
                  <ChevronLeft size={16} />
                </button>
              </>
            )}
          </div>

          {!collapsed && (
            <p className="px-4 pt-2.5 pb-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Menu</p>
          )}

          <nav aria-label="Workspace navigation" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2">
            {NAV.filter(([, , , roles, feat]) => allowNav(roles, feat)).map(([h, l, I]) => renderNavLink(h, l, I, collapsed))}
          </nav>

          <div className="shrink-0 space-y-1.5 border-t border-border/70 px-2.5 py-2.5">
            {renderNavLink("/trash", "Trash", Trash2, collapsed)}
            {!collapsed && <InstallAppButton appName="Naume CRM" />}
            <div className="flex justify-center pt-0.5">
              <span className="rounded-full bg-subtle px-2.5 py-0.5 text-[10px] font-semibold text-muted">
                {collapsed ? "v0.1" : "Powered by Naume v0.1"}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile slide-over navigation drawer */}
      {mobileNav && (
        <div
          className="fixed inset-0 z-50 flex bg-black/50 backdrop-blur-xs md:hidden"
          onClick={() => setMobileNav(false)}
        >
          <aside
            className="animate-drawer flex h-full w-72 max-w-[85vw] flex-col bg-card p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between border-b border-border pb-3 pt-1">
              <Link href="/overview" onClick={() => setMobileNav(false)}>
                <Logo size={32} />
              </Link>
              <button
                type="button"
                onClick={() => setMobileNav(false)}
                aria-label="Close sidebar"
                title="Close sidebar"
                className="grid h-9 w-9 place-items-center rounded-xl bg-subtle text-foreground transition-colors hover:bg-border active:scale-95"
              >
                <X size={18} />
              </button>
            </div>
            <nav aria-label="Mobile workspace navigation" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 py-1">
              {NAV.filter(([, , , roles, feat]) => allowNav(roles, feat)).map(([h, l, I]) => renderNavLink(h, l, I, false))}
              {renderNavLink("/trash", "Trash", Trash2, false)}
            </nav>
            <div className="mt-2 space-y-2 border-t border-border pt-3">
              <InstallAppButton appName="Naume CRM" />
              <div className="flex items-center justify-between px-1 pt-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-xs font-bold text-cream">
                    {initials}
                  </span>
                  <div className="min-w-0 leading-tight">
                    <p className="truncate text-sm font-bold">{u?.name}</p>
                    <p className="truncate text-xs capitalize text-muted">{u?.role?.replace("_", " ")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  aria-label="Logout"
                  className="grid h-9 w-9 place-items-center rounded-xl text-muted hover:bg-subtle hover:text-red-600"
                >
                  <LogOut size={17} />
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Fixed header + independently scrollable main workspace */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col p-2.5 sm:p-3 md:pl-1">
        <header className="bento relative mb-3 flex shrink-0 flex-wrap items-center gap-1.5 px-2.5 py-2 sm:px-3">
          <button
            type="button"
            onClick={() => {
              playSound("toggle");
              setMobileNav(true);
            }}
            aria-label="Open menu"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-subtle text-foreground transition-colors hover:bg-border active:scale-95 md:hidden"
          >
            <Menu size={18} />
          </button>

          <button
            type="button"
            onClick={() => {
              playSound("toggle");
              setCmd(true);
            }}
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-subtle px-3 text-xs text-muted transition-colors hover:border-brand/40 hover:text-foreground sm:h-10 sm:text-sm md:max-w-sm"
          >
            <Search size={15} className="shrink-0" />
            <span className="truncate">Search leads…</span>
            <kbd className="ml-auto hidden rounded-md border border-border bg-card px-1.5 text-[11px] sm:inline">⌘K</kbd>
          </button>

          <div className="md:hidden">
            <InstallAppButton appName="Naume CRM" compact />
          </div>

          {u?.plan === "premium" && (
            <span className="chip hidden !bg-primary !text-primary-fg lg:inline-flex">
              <Crown size={12} className="mr-1 text-amber-400" />
              Premium
            </span>
          )}
          {u?.trial_ends_at && (
            <span className="chip hidden lg:inline-flex">
              {Math.max(0, Math.ceil((+new Date(u.trial_ends_at) - Date.now()) / 864e5))}d left
            </span>
          )}

          <div className="relative">
            <button
              className={iconBtn + (brk ? (brkSecs >= 3600 ? " !bg-red-600 !text-white live-pulse" : " !bg-brand !text-white live-pulse") : "")}
              onClick={() => {
                playSound("click");
                setMenu(menu === "break" ? "" : "break");
              }}
              aria-label="Break"
              title={brk ? `${brk} break (${Math.floor(brkSecs / 60)}m)` : "Break status"}
            >
              <Coffee size={17} />
              {brk && (
                <span className="ml-1 hidden font-mono text-[10px] font-bold sm:inline">
                  {Math.floor(brkSecs / 60)}m
                </span>
              )}
            </button>
            {menu === "break" && (
              <div className="bento animate-dropdown absolute left-0 top-11 z-30 w-52 p-2 text-sm">
                {brk ? (
                  <button
                    onClick={() => setBreak(null)}
                    className="w-full rounded-lg px-3 py-2 text-left font-semibold hover:bg-subtle"
                  >
                    End {brk} break
                  </button>
                ) : (
                  <>
                    <p className="px-3 py-1 text-xs text-muted">Start break</p>
                    {([
                      ["food", "Food", Utensils],
                      ["break", "Break", Coffee],
                      ["other", "Other", Pause],
                    ] as const).map(([k, l, I]) => {
                      const I2: any = I;
                      return (
                        <button
                          key={k}
                          onClick={() => setBreak(k)}
                          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-subtle"
                        >
                          <I2 size={16} />
                          {l}
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </div>

          <button className="btn btn-ghost hidden sm:inline-flex" onClick={() => location.reload()}>
            <RefreshCw size={14} />
            Sync
          </button>

          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              data-sound="modalOpen"
              className="grid h-9 w-9 place-items-center rounded-full border border-border bg-white text-zinc-900 shadow-sm transition-transform hover:scale-105 hover:bg-zinc-100 active:scale-95 dark:border-white/20 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
              onClick={() => {
                setQuickOpen(true);
              }}
              aria-label="Quick Actions"
              title="Quick Actions & Themes"
            >
              <Plus size={17} strokeWidth={2.25} />
            </button>
            <Link href="/promotions" className={`${iconBtn} hidden sm:grid`} aria-label="Promotions" title="Promotions">
              <Megaphone size={17} />
            </Link>
            <Link href="/messages" className={iconBtn} aria-label="Messages" title="Messages">
              <MessageCircle size={17} />
              {totalChatUnread > 0 && (
                <span className="live-pulse absolute -right-0.5 -top-0.5 rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white">
                  {totalChatUnread}
                </span>
              )}
            </Link>
            <Link href="/settings" className={`${iconBtn} hidden sm:grid`} aria-label="Settings" title="Settings">
              <Settings size={17} />
            </Link>
            <button
              type="button"
              className={iconBtn}
              onClick={toggleSound}
              aria-label="UI Sounds"
              title={sound ? "Mute UI sounds" : "Enable UI sounds"}
            >
              {sound ? <Volume2 size={17} /> : <VolumeX size={17} />}
            </button>
            <button
              type="button"
              className={iconBtn}
              onClick={(e) => {
                playSound("toggle");
                toggleAppearanceWithWipe(dark ? "light" : "dark", e.currentTarget);
              }}
              aria-label="Theme"
              title="Toggle light / dark mode"
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <div className="relative">
              <button
                className={`${iconBtn} relative`}
                onClick={() => {
                  playSound("click");
                  const next = menu === "notif" ? "" : "notif";
                  setMenu(next);
                  if (next === "notif") {
                    notifs.reload();
                    notifSum.reload();
                  }
                }}
                aria-label="Notifications"
                title="Notifications"
              >
                <Bell size={17} />
                {((notifSum.data?.unread_notifications || 0) + (notifSum.data?.total_unread_messages || 0)) > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand px-1 text-[9px] font-bold text-white shadow-xs">
                    {Math.min(99, (notifSum.data?.unread_notifications || 0) + (notifSum.data?.total_unread_messages || 0))}
                  </span>
                )}
              </button>
              {menu === "notif" && (
                <div className="bento animate-dropdown absolute right-0 top-11 z-30 flex max-h-[75vh] w-80 max-w-[92vw] flex-col overflow-hidden sm:w-96">
                  <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold">Notifications</p>
                      {(notifSum.data?.unread_notifications || 0) > 0 && (
                        <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-bold text-brand">
                          {notifSum.data.unread_notifications} new
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        playSound("save");
                        await api("/notifications/read", { method: "POST" }).catch(() => {});
                        notifs.reload();
                        notifSum.reload();
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-subtle px-2.5 py-1 text-[11px] font-semibold text-foreground transition hover:bg-hover-bg"
                      title="Mark all notifications as read"
                    >
                      <CheckCheck size={12} /> Mark all read
                    </button>
                  </div>

                  <div className="flex items-center gap-1 border-b border-border bg-subtle/40 px-3 py-2 text-[11px]">
                    {(
                      [
                        ["all", "All"],
                        ["unread", `Unread (${notifSum.data?.unread_notifications || 0})`],
                        ["messages", `Unread Msgs (${notifSum.data?.total_unread_messages || 0})`],
                      ] as const
                    ).map(([id, lbl]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          playSound("tab");
                          setNotifTab(id);
                        }}
                        className={`cursor-pointer rounded-full px-2.5 py-1 font-semibold transition ${
                          notifTab === id ? "bg-foreground text-card" : "text-muted hover:text-foreground"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  <div className="flex-1 overflow-y-auto">
                    {notifTab === "messages" ? (
                      <div className="space-y-2 p-3 text-xs">
                        <Link
                          href="/messages?channel=whatsapp"
                          onClick={() => setMenu("")}
                          className="flex items-center justify-between rounded-xl border border-border bg-card p-3 transition hover:bg-subtle"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="grid h-8 w-8 place-items-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              <MessageSquare size={14} />
                            </span>
                            <div>
                              <p className="font-semibold">WhatsApp Unread</p>
                              <p className="text-[11px] text-muted">
                                {notifSum.data?.unread_whatsapp_chats || 0} conversation(s) awaiting reply
                              </p>
                            </div>
                          </div>
                          <span className="rounded-full bg-emerald-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                            {notifSum.data?.unread_whatsapp || 0}
                          </span>
                        </Link>
                        {me.data?.show_instagram !== false && (
                          <Link
                            href="/messages?channel=instagram"
                            onClick={() => setMenu("")}
                            className="flex items-center justify-between rounded-xl border border-border bg-card p-3 transition hover:bg-subtle"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="grid h-8 w-8 place-items-center rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400">
                                <MessageCircle size={14} />
                              </span>
                              <div>
                                <p className="font-semibold">Instagram Unread</p>
                                <p className="text-[11px] text-muted">
                                  {notifSum.data?.unread_instagram_chats || 0} DM thread(s) unread
                                </p>
                              </div>
                            </div>
                            <span className="rounded-full bg-rose-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                              {notifSum.data?.unread_instagram || 0}
                            </span>
                          </Link>
                        )}
                        {(notifSum.data?.due_soon_tasks || 0) > 0 && (
                          <Link
                            href="/reminders"
                            onClick={() => setMenu("")}
                            className="flex items-center justify-between rounded-xl border border-amber-300 bg-amber-50/70 p-3 text-amber-900 transition hover:bg-amber-100/70 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
                          >
                            <div>
                              <p className="font-semibold">Tasks due soon / overdue</p>
                              <p className="text-[11px] opacity-80">Click to open Tasks &amp; Reminders</p>
                            </div>
                            <span className="rounded-full bg-amber-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                              {notifSum.data.due_soon_tasks}
                            </span>
                          </Link>
                        )}
                      </div>
                    ) : (() => {
                      const list = (notifs.data || []).filter((n) => (notifTab === "unread" ? !n.read_at : true));
                      if (!list.length) {
                        return (
                          <p className="p-8 text-center text-xs text-muted">
                            {notifTab === "unread" ? "All caught up — no unread notifications" : "No notifications"}
                          </p>
                        );
                      }
                      return list.map((n) => {
                        const isUnread = !n.read_at;
                        return (
                          <div
                            key={n.id}
                            className={`flex items-start justify-between gap-2 border-b border-border p-3 text-xs last:border-0 transition ${
                              isUnread ? "bg-brand/[0.04]" : "opacity-75"
                            }`}
                          >
                            <div
                              className="min-w-0 flex-1 cursor-pointer"
                              onClick={async () => {
                                if (isUnread) {
                                  await api(`/notifications/${n.id}/read`, { method: "PATCH" }).catch(() => {});
                                  notifs.reload();
                                  notifSum.reload();
                                }
                                if (n.link) {
                                  setMenu("");
                                  router.push(n.link);
                                }
                              }}
                            >
                              <div className="flex items-center gap-1.5">
                                {isUnread && <span className="h-2 w-2 shrink-0 rounded-full bg-brand" />}
                                <b className="truncate text-foreground">{n.title}</b>
                              </div>
                              {n.body && <p className="mt-0.5 text-[11px] leading-snug text-muted">{n.body}</p>}
                            </div>
                            {isUnread && (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  playSound("click");
                                  await api(`/notifications/${n.id}/read`, { method: "PATCH" }).catch(() => {});
                                  notifs.reload();
                                  notifSum.reload();
                                }}
                                title="Mark as read"
                                aria-label="Mark notification as read"
                                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-semibold text-foreground transition hover:bg-subtle"
                              >
                                <Check size={11} /> Read
                              </button>
                            )}
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              )}
            </div>
            <div className="ml-2 hidden items-center gap-2 sm:flex">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-brand text-xs font-bold text-cream">
                {initials}
              </span>
              <div className="hidden leading-tight lg:block">
                <p className="text-sm font-bold">{u?.name || "Workspace"}</p>
                <p className="text-xs capitalize text-muted">{u?.role ? u.role.replace("_", " ") : "Loading…"}</p>
              </div>
            </div>
            <button className={`${iconBtn} hidden sm:grid`} onClick={logout} aria-label="Logout" title="Logout">
              <LogOut size={17} />
            </button>
          </div>
        </header>

        <main id="main-content" className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-24 pr-0.5 md:pb-4">
          {brk && brkSecs >= 3600 && !brkAlertDismissed && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs text-red-900 shadow-xs dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              <div className="flex items-center gap-2 font-semibold">
                <Coffee size={15} className="shrink-0 text-red-600 dark:text-red-400" />
                <span>
                  Your <span className="capitalize">{brk}</span> break has exceeded 1 hour ({Math.floor(brkSecs / 60)} min). End break when you resume work.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBreak(null)}
                  className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700"
                >
                  End Break
                </button>
                <button
                  type="button"
                  onClick={() => setBrkAlertDismissed(true)}
                  className="rounded-lg border border-red-300 px-2 py-1 text-xs hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900/40"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Floating pill dock on mobile/tablet */}
      {dockMore && (
        <div
          className="fixed inset-0 z-45 bg-black/25 backdrop-blur-[1px] md:hidden"
          onClick={() => setDockMore(false)}
        />
      )}
      {dockMore && (
        <div
          role="dialog"
          aria-label="More workspace pages"
          className="bento animate-dropdown fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md p-3 shadow-2xl md:hidden"
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted">More Routes</span>
            <button
              type="button"
              onClick={() => {
                setDockMore(false);
                setMobileNav(true);
              }}
              className="text-xs font-semibold text-brand"
            >
              Full Sidebar →
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {NAV.filter(([h, , , roles, feat]) => {
              if (["/overview", "/leads", "/messages", "/pipeline"].includes(h)) return false;
              const roleOk = !roles || !u?.role || (roles as readonly string[]).includes(u.role);
              const featOk = !feat || !features || features.includes(feat);
              return roleOk && featOk;
            }).map(([h, l, IconComp]) => (
              <Link
                key={h}
                href={h}
                onClick={() => {
                  playSound("tab");
                  setDockMore(false);
                }}
                className={`flex flex-col items-center gap-1 rounded-xl border border-border/60 px-2 py-2 text-center text-[11px] font-semibold transition-colors ${
                  path === h ? "border-brand bg-brand/10 text-brand" : "bg-subtle/50 text-foreground hover:bg-hover-bg"
                }`}
              >
                <IconComp size={16} />
                <span className="truncate w-full">{l}</span>
              </Link>
            ))}
            <button
              type="button"
              onClick={() => {
                setDockMore(false);
                setQuickOpen(true);
              }}
              className="flex flex-col items-center gap-1 rounded-xl border border-border/60 bg-subtle/50 px-2 py-2 text-center text-[11px] font-semibold text-foreground hover:bg-hover-bg"
            >
              <Settings size={16} />
              <span className="truncate w-full">Themes</span>
            </button>
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-3 bottom-[max(0.65rem,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center justify-around rounded-full border border-border bg-card/90 px-2 py-1.5 shadow-xl backdrop-blur-md md:hidden"
      >
        {[
          ["/overview", "Home", House],
          ["/leads", "Leads", Users],
          ["/messages", "Chats", MessageSquare],
          ["/pipeline", "Pipeline", Kanban],
        ].map(([h, l, I]) => {
          const on = path === h || path.startsWith((h as string) + "/");
          const I2: any = I;
          return (
            <Link
              key={h as string}
              href={h as string}
              onClick={() => playSound("tab")}
              className={`flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                on ? "bg-primary text-primary-fg shadow-xs" : "text-muted hover:text-foreground"
              }`}
            >
              <I2 size={17} />
              <span>{l as string}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => {
            playSound("toggle");
            setDockMore((o) => !o);
          }}
          aria-expanded={dockMore}
          className={`flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
            dockMore ? "bg-primary text-primary-fg" : "text-muted hover:text-foreground"
          }`}
        >
          <Menu size={17} />
          <span>More</span>
        </button>
      </nav>

      {/* Command search modal with keyboard navigation */}
      {cmd && (
        <div className="fixed inset-0 z-50 bg-black/40 p-4 pt-20 backdrop-blur-xs" onClick={() => setCmd(false)}>
          <div className="bento animate-dialog mx-auto max-w-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 p-4 sm:p-5">
              <Search className="text-muted" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSelIdx((i) => Math.min(Math.max(0, combinedResults.length - 1), i + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSelIdx((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter" && combinedResults[selIdx]) {
                    e.preventDefault();
                    playSound("tab");
                    setCmd(false);
                    setQ("");
                    router.push(combinedResults[selIdx].href);
                  }
                }}
                placeholder="Search leads by name, email, phone, or jump to a page…"
                className="w-full bg-transparent text-base outline-none sm:text-lg"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  className="text-xs text-muted hover:text-foreground"
                >
                  Clear
                </button>
              )}
            </div>

            {q.trim() && (
              <div className="max-h-80 overflow-y-auto border-t border-border">
                {searching && <p className="px-5 py-3 text-xs text-muted">Searching…</p>}
                {!searching && !combinedResults.length && (
                  <p className="px-5 py-6 text-center text-sm text-muted">No leads or pages matching &ldquo;{q}&rdquo;</p>
                )}
                {combinedResults.map((item, idx) => (
                  <button
                    key={item.kind + ":" + item.key}
                    onMouseEnter={() => setSelIdx(idx)}
                    onClick={() => {
                      playSound("tab");
                      setCmd(false);
                      setQ("");
                      router.push(item.href);
                    }}
                    className={`flex w-full items-center justify-between border-b border-border/50 px-5 py-2.5 text-left text-sm transition-colors last:border-0 ${
                      selIdx === idx ? "bg-subtle font-semibold" : "hover:bg-subtle/60"
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="ml-3 shrink-0 font-mono text-xs text-muted">{item.sub}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex gap-4 border-t border-border px-5 py-3 text-xs text-muted sm:text-sm">
              <span>↑↓ Navigate</span>
              <span>↵ Open</span>
              <span>Esc Close</span>
            </div>
          </div>
        </div>
      )}

      <QuickActionsModal
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        user={u}
        features={features}
      />

      <Enceladus />
    </div>
  );
}
