"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Logo from "@/components/Logo";
import InstallAppButton from "@/components/InstallAppButton";
import { api } from "@/lib/api";
import { ErrorBox, PasswordInput } from "@/components/ui";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api("/auth/login", { method: "POST", body: { email, password: pw } });
      localStorage.removeItem("stibe_token");
      router.push("/overview");
    } catch (x: any) {
      setErr(x.message);
    }
    setBusy(false);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col items-stretch justify-center p-0 md:items-center md:p-6 lg:p-8">
      <div className="animate-auth-card relative flex w-full flex-1 flex-col overflow-hidden bg-card md:max-w-[1040px] md:flex-none md:flex-row md:rounded-[34px] md:border md:border-border md:p-4 md:shadow-[0_24px_70px_rgba(0,0,0,0.08)]">
        {/* Mobile dark header banner matching reference HTML */}
        <div className="relative flex min-h-[180px] flex-col justify-between overflow-hidden bg-[#09090b] p-6 text-white md:hidden">
          <svg aria-hidden="true" viewBox="0 0 400 220" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.26]" fill="none">
            <circle cx="330" cy="45" r="110" stroke="white" strokeWidth="1.2" />
            <circle cx="330" cy="45" r="72" stroke="white" strokeWidth="1.1" strokeDasharray="4 4" />
            <path d="M-20 185 C 85 125, 195 215, 310 145 C 355 118, 390 135, 420 120" stroke="white" strokeWidth="1.3" />
          </svg>
          <div className="relative z-10 flex items-center gap-2.5">
            <img src="/icon.png" width={34} height={34} className="rounded-[28%]" alt="Naume" />
            <span className="text-base font-bold">Naume <span className="text-cream">CRM</span></span>
          </div>
          <div className="relative z-10">
            <p className="text-[11px] uppercase tracking-widest text-white/60">CRM Workspace</p>
            <h2 className="text-2xl font-bold leading-tight">Close every lead with precision.</h2>
          </div>
        </div>

        {/* Desktop noir animated panel */}
        <div className="relative hidden min-h-[540px] flex-col justify-between overflow-hidden rounded-[26px] border border-white/10 bg-gradient-to-br from-[#070708] via-[#111114] to-[#1c1c21] p-9 text-white shadow-xl md:flex md:w-[48%]">
          <div className="pointer-events-none absolute -left-16 -top-16 h-64 w-64 rounded-full bg-brand/35 blur-3xl" style={{ animation: "auth-float-a 14s ease-in-out infinite" }} />
          <div className="pointer-events-none absolute -bottom-20 right-0 h-72 w-72 rounded-full bg-brand2/25 blur-3xl" style={{ animation: "auth-float-b 16s ease-in-out infinite" }} />
          <svg aria-hidden="true" viewBox="0 0 460 640" className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" fill="none">
            <defs>
              <pattern id="auth-noir-dots" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1" fill="white" fillOpacity="0.12" />
              </pattern>
            </defs>
            <rect width="460" height="640" fill="url(#auth-noir-dots)" />
            <circle cx="370" cy="140" r="185" stroke="white" strokeOpacity="0.14" strokeWidth="1.2" />
            <circle cx="370" cy="140" r="130" stroke="white" strokeOpacity="0.18" strokeWidth="1.2" strokeDasharray="5 5" />
            <circle cx="370" cy="140" r="76" stroke="white" strokeOpacity="0.2" strokeWidth="1.2" />
          </svg>
          <div className="relative z-10 flex items-center gap-3">
            <img src="/icon.png" width={42} height={42} className="rounded-[28%] ring-1 ring-white/20" alt="Naume" />
            <span className="text-xl font-bold tracking-tight">Naume <span className="text-cream">CRM</span></span>
          </div>
          <div className="relative z-10">
            <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-cream">
              CRM Workspace
            </span>
            <h2 className="text-4xl font-extrabold leading-tight tracking-tight lg:text-5xl">
              Close every lead<br />with precision.
            </h2>
            <p className="mt-4 max-w-md text-sm text-white/75">
              Real-Time Analytics — funnel velocity, counselor scorecards, and revenue visibility built for fast decisions.
            </p>
          </div>
          <p className="relative z-10 text-xs text-white/50">© Naume CRM</p>
        </div>

        {/* Form column */}
        <div className="flex flex-1 flex-col justify-center p-6 sm:p-10">
          <form onSubmit={submit} className="mx-auto w-full max-w-sm">
            <div className="mb-6 hidden md:block">
              <Logo />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight">Welcome back</h1>
            <p className="mb-6 text-sm text-muted">Sign in to your CRM workspace to continue</p>
            <ErrorBox msg={err} />
            <label className="mb-3 block text-xs font-semibold text-muted">
              Email address
              <input className="input mt-1" type="email" required placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="mb-2 block text-xs font-semibold text-muted">
              Password
              <PasswordInput wrapperClassName="mt-1" required placeholder="••••••••" value={pw} onChange={(e) => setPw(e.target.value)} />
            </label>
            <Link href="/forgot-password" className="mb-5 block text-right text-xs font-semibold text-brand hover:underline">
              Forgot password?
            </Link>
            <button disabled={busy} className="btn btn-primary w-full justify-center py-2.5 text-sm">
              {busy ? "Signing in…" : "Sign In"}
            </button>
            <div className="mt-4 text-center text-xs text-muted">
              New to Naume CRM?{" "}
              <Link href="/pricing" className="font-semibold text-brand hover:underline">
                View pricing plans →
              </Link>
            </div>
            <div className="mt-5 md:hidden">
              <InstallAppButton appName="Naume CRM" />
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
