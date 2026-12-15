"use client";
import { useCallback, useEffect, useState } from "react";
import { playSound } from "./sound";

const CACHE = new Map<string, any>();

export async function api<T = any>(path: string, o: { method?: string; body?: any } = {}): Promise<T> {
  const m = (o.method || "GET").toUpperCase();
  const r = await fetch("/api/admin" + path, {
    method: m,
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
  });
  if (r.status === 401 && !path.startsWith("/auth")) {
    CACHE.clear();
    if (typeof localStorage !== "undefined") localStorage.removeItem("stibe_admin");
    location.href = "/login";
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Request failed");
  if (m === "GET") {
    CACHE.set(path, j);
  } else {
    CACHE.clear();
    if (m === "DELETE") playSound("delete");
    else if (!path.startsWith("/auth")) playSound("save");
  }
  return j;
}

export function useApi<T = any>(path: string | null) {
  const cached = path ? (CACHE.get(path) as T | undefined) ?? null : null;
  const [data, setData] = useState<T | null>(cached);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!path) return;
    const hit = CACHE.get(path) as T | undefined;
    if (hit !== undefined) setData(hit);
    try {
      setData(await api<T>(path));
      setError("");
    } catch (e: any) {
      setError(e.message);
    }
  }, [path]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, reload: load };
}

export const fdate = (d?: string | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
export const inr = (n: any) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
