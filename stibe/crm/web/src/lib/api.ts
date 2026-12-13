"use client";
import { useCallback, useEffect, useState } from "react";
import { playSound } from "./sound";

export const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000") + "/api/v1/crm";
export const token = () => (typeof window === "undefined" ? "" : localStorage.getItem("stibe_token") || "");

const CACHE = new Map<string, any>();

export async function api<T = any>(path: string, opts: { method?: string; body?: any; raw?: boolean } = {}): Promise<T> {
  const m = (opts.method || "GET").toUpperCase();
  const r = await fetch(API + path, {
    method: m,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token() },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401 && !path.startsWith("/auth")) {
    localStorage.removeItem("stibe_token");
    location.href = "/login";
    throw new Error("Session expired");
  }
  if (opts.raw) return (await r.blob()) as any;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || "Request failed"), { status: r.status });
  if (m === "GET") {
    CACHE.set(path, j);
  } else {
    CACHE.clear();
    if (m === "DELETE" || path.includes("purge") || path.includes("cancel")) playSound("delete");
    else if (!path.includes("heartbeat") && !path.startsWith("/auth")) playSound("save");
  }
  return j;
}

export function useApi<T = any>(path: string | null) {
  const cached = path ? (CACHE.get(path) as T | undefined) ?? null : null;
  const [data, setData] = useState<T | null>(cached);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!path && !cached);

  const load = useCallback(async () => {
    if (!path) {
      setData(null);
      setLoading(false);
      return;
    }
    const hit = CACHE.get(path) as T | undefined;
    if (hit !== undefined) {
      setData(hit);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const fresh = await api<T>(path);
      setData(fresh);
      setError("");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, loading, reload: load };
}

export async function download(path: string, name: string) {
  const b = await api<Blob>(path, { raw: true });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b);
  a.download = name;
  a.click();
}
export const inr = (n: number | string | null | undefined) =>
  "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
export const dur = (s: number) => {
  s = Math.round(s || 0);
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
};
export const fdate = (d?: string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" }) : "—";
export const ago = (d?: string | null) => {
  if (!d) return "—";
  const m = Math.round((Date.now() - +new Date(d)) / 60000);
  return m < 1 ? "now" : m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago";
};
export const SOURCE_LABEL: Record<string, string> = {
  facebook: "Meta",
  meta: "Meta",
  whatsapp: "WhatsApp",
  manual: "Manual",
  csv: "CSV",
  inbound_call: "Inbound Calls",
  web_form: "Web Form",
};
