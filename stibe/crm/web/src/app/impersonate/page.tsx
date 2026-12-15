"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";

function ImpersonateInner() {
  const sp = useSearchParams();
  const r = useRouter();
  const [err, setErr] = useState("");

  useEffect(() => {
    const t = sp.get("token");
    if (!t) {
      setErr("Missing impersonation token.");
      return;
    }
    api("/auth/impersonate", {
      method: "POST",
      body: { token: t },
    })
      .then(() => {
        localStorage.removeItem("stibe_token");
        r.replace("/overview");
      })
      .catch((e: any) => {
        setErr(e?.message || "Impersonation link is invalid or expired.");
      });
  }, [sp, r]);

  if (err) {
    return (
      <div className="p-10 text-sm">
        <p className="font-semibold text-red-600">{err}</p>
        <button className="btn btn-ghost mt-3" onClick={() => r.replace("/login")}>
          Go to login
        </button>
      </div>
    );
  }
  return <p className="p-10 text-sm text-muted">Signing in as impersonated user…</p>;
}

export default function ImpersonatePage() {
  return (
    <Suspense>
      <ImpersonateInner />
    </Suspense>
  );
}
