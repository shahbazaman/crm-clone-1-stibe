"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Logo from "@/components/Logo";
import InstallAppButton from "@/components/InstallAppButton";
import { api } from "@/lib/api";
import { ErrorBox, PasswordInput } from "@/components/ui";

export default function L() {
  const r = useRouter();
  const [e, setE] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <div className="grid min-h-[100dvh] place-items-center p-4 sm:p-6">
      <form
        onSubmit={async (x) => {
          x.preventDefault();
          setBusy(true);
          setErr("");
          try {
            const j = await api("/auth/login", { method: "POST", body: { email: e, password: p } });
            localStorage.setItem("stibe_admin", j.token);
            r.push("/dashboard");
          } catch (z: any) {
            setErr(z.message);
          }
          setBusy(false);
        }}
        className="bento animate-auth-card w-full max-w-sm p-6 sm:p-8"
      >
        <Logo />
        <h1 className="mt-6 text-xl font-extrabold tracking-tight">Platform Admin</h1>
        <p className="mb-4 text-sm text-muted">Super-admin sign in</p>
        <ErrorBox msg={err} />
        <input className="input mb-3" type="email" required placeholder="Email" value={e} onChange={(x) => setE(x.target.value)} />
        <PasswordInput wrapperClassName="mb-4" required placeholder="Password" value={p} onChange={(x) => setP(x.target.value)} />
        <button disabled={busy} className="btn btn-brand w-full justify-center py-2.5">
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <div className="mt-4">
          <InstallAppButton appName="Stibe Admin" />
        </div>
      </form>
    </div>
  );
}
