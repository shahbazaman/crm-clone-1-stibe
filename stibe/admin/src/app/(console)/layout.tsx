"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard, Building2, Cloud, Users, CreditCard, IndianRupee,
  Inbox, Shield, Database, Settings, Server, ChevronLeft,
  Menu, X, Moon, Sun, LogOut, Volume2, VolumeX
} from "lucide-react";
import Logo from "@/components/Logo";
import InstallAppButton from "@/components/InstallAppButton";
import { isSoundOn, playSound, setSoundOn } from "@/lib/sound";
import { api } from "@/lib/api";

const N: [string, string, any][] = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["tenants", "Tenants", Building2],
  ["platform-tenants", "Platform Tenants", Cloud],
  ["users", "Users", Users],
  ["billing", "Billing (Legacy)", CreditCard],
  ["accounts", "Accounts", IndianRupee],
  ["enquiries", "Enquiries", Inbox],
  ["audit", "Audit Log", Shield],
  ["database", "Database", Database],
  ["settings", "Settings", Settings],
  ["system", "System", Server],
];

export default function C({ children }: { children: React.ReactNode }) {
  const p = usePathname();
  const r = useRouter();
  const [ok, setOk] = useState(false);
  const [dark, setDark] = useState(false);
  const [sound, setSound] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => {
    localStorage.removeItem("stibe_admin");
    api("/auth/me")
      .then(() => setOk(true))
      .catch(() => r.replace("/login"));
    setDark(localStorage.getItem("theme") === "dark");
    setCollapsed(localStorage.getItem("stibe_admin_sidebar_collapsed") === "1");
    setSound(isSoundOn());
  }, [r]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    setMobileNav(false);
  }, [p]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el) return;
      if (el.closest(".crm-nav-link")) return playSound("tab");
      if (el.closest(".btn, .bento-interactive")) return playSound("click");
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

  if (!ok) return null;

  const toggleSidebar = () => {
    playSound("toggle");
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("stibe_admin_sidebar_collapsed", next ? "1" : "0");
  };

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    setSoundOn(next);
    if (next) playSound("toggle");
  };

  const logout = async () => {
    playSound("toggle");
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    localStorage.removeItem("stibe_admin");
    r.push("/login");
  };

  const renderLinks = (isCollapsed: boolean) =>
    N.map(([h, l, Icon]) => {
      const on = p.startsWith("/" + h);
      return (
        <Link
          key={h}
          href={"/" + h}
          prefetch={true}
          title={l}
          className={`crm-nav-link group flex items-center gap-3 rounded-2xl py-1.5 min-h-[42px] text-sm ${
            isCollapsed ? "justify-center px-0" : "px-2.5"
          } ${on ? "is-active" : "font-medium text-muted hover:bg-subtle/70 hover:text-foreground"}`}
        >
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all duration-150 ${
              on
                ? "bg-zinc-950 text-white shadow-xs dark:bg-white dark:text-zinc-950"
                : "text-muted group-hover:scale-105 group-hover:text-foreground"
            }`}
          >
            <Icon size={17} />
          </span>
          {!isCollapsed && <span className="truncate">{l}</span>}
        </Link>
      );
    });

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden md:flex-row">
      {/* Mobile top bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card/95 px-3 py-2.5 backdrop-blur-md md:hidden">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              playSound("toggle");
              setMobileNav(true);
            }}
            aria-label="Open menu"
            className="grid h-9 w-9 place-items-center rounded-xl bg-subtle text-foreground active:scale-95"
          >
            <Menu size={18} />
          </button>
          <Logo />
        </div>
        <div className="flex items-center gap-1.5">
          <InstallAppButton appName="Naume Admin" compact />
          <button
            type="button"
            onClick={toggleSound}
            aria-label="UI Sounds"
            className="grid h-9 w-9 place-items-center rounded-xl text-muted hover:bg-subtle hover:text-foreground"
          >
            {sound ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>
          <button
            type="button"
            onClick={() => {
              playSound("toggle");
              setDark(!dark);
            }}
            aria-label="Toggle theme"
            className="grid h-9 w-9 place-items-center rounded-xl text-muted hover:bg-subtle hover:text-foreground"
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </header>

      {/* Desktop fixed collapsible sidebar */}
      <aside
        className={`hidden h-full min-h-0 shrink-0 py-3 pl-3 pr-2 transition-[width] duration-200 ease-[var(--ease-out)] md:block ${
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
                <Link href="/dashboard" className="min-w-0 truncate">
                  <Logo />
                </Link>
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label="Close sidebar"
                  title="Close sidebar"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-muted transition-all hover:bg-subtle hover:text-foreground active:scale-95"
                >
                  <ChevronLeft size={17} />
                </button>
              </>
            )}
          </div>

          <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2">{renderLinks(collapsed)}</nav>

          <div className="shrink-0 space-y-1 border-t border-border/70 px-2.5 py-2.5">
            {!collapsed && <InstallAppButton appName="Naume Admin" />}
            <button
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-muted transition-colors hover:bg-subtle hover:text-foreground ${
                collapsed ? "justify-center px-0" : ""
              }`}
              onClick={toggleSound}
              title={sound ? "Mute UI sounds" : "Enable UI sounds"}
            >
              {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
              {!collapsed && <span>{sound ? "Sound On" : "Sound Muted"}</span>}
            </button>
            <button
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-muted transition-colors hover:bg-subtle hover:text-foreground ${
                collapsed ? "justify-center px-0" : ""
              }`}
              onClick={() => {
                playSound("toggle");
                setDark(!dark);
              }}
              title={dark ? "Light mode" : "Dark mode"}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
              {!collapsed && <span>{dark ? "Light mode" : "Dark mode"}</span>}
            </button>
            <button
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-muted transition-colors hover:bg-subtle hover:text-red-600 ${
                collapsed ? "justify-center px-0" : ""
              }`}
              onClick={logout}
              title="Logout"
            >
              <LogOut size={16} />
              {!collapsed && <span>Logout</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileNav && (
        <div
          className="fixed inset-0 z-50 flex bg-black/50 backdrop-blur-xs md:hidden"
          onClick={() => setMobileNav(false)}
        >
          <aside
            className="animate-drawer flex h-full w-72 max-w-[85vw] flex-col bg-card p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-border pb-3 pt-1">
              <Logo />
              <button
                type="button"
                onClick={() => setMobileNav(false)}
                aria-label="Close sidebar"
                className="grid h-9 w-9 place-items-center rounded-xl bg-subtle text-foreground active:scale-95"
              >
                <X size={18} />
              </button>
            </div>
            <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5">{renderLinks(false)}</nav>
            <div className="mt-2 space-y-1.5 border-t border-border pt-3">
              <InstallAppButton appName="Naume Admin" />
              <button
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted hover:bg-subtle hover:text-foreground"
                onClick={logout}
              >
                <LogOut size={16} />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3 sm:p-4">{children}</main>
    </div>
  );
}
