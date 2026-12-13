"use client";
import { Suspense, useEffect } from "react"; import { useSearchParams, useRouter } from "next/navigation";
function I() { const sp = useSearchParams(); const r = useRouter(); useEffect(() => { const t = sp.get("token"); if (t) { localStorage.setItem("stibe_token", t); r.replace("/overview"); } }, [sp, r]); return <p className="p-10 text-sm text-muted">Signing in as impersonated user…</p>; }
export default function P() { return <Suspense><I /></Suspense>; }
