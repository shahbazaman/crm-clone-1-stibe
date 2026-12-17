"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Lock, Mail, ArrowRight } from "lucide-react";
import InstallAppButton from "@/components/InstallAppButton";
import { api } from "@/lib/api";

const REMEMBER_KEY = "naume_remember_email";

interface LoginFormProps {
  onForgot?: () => void;
}

export default function LoginForm({ onForgot }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(REMEMBER_KEY);
      if (saved) {
        setEmail(saved);
        setRemember(true);
      }
    } catch {
      // ignore storage unavailable
    }
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErr("Please enter a valid work email address.");
      return;
    }
    if (!pw) {
      setErr("Please enter your password.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await api("/auth/login", { method: "POST", body: { email: cleanEmail, password: pw } });
      try {
        localStorage.removeItem("stibe_token");
        if (remember) localStorage.setItem(REMEMBER_KEY, cleanEmail);
        else localStorage.removeItem(REMEMBER_KEY);
      } catch {
        // ignore
      }
      router.push("/overview");
    } catch (x: any) {
      setErr(x?.message || "Invalid email or password");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-[360px]" noValidate>
      <div className="mb-6">
        <h1 className="text-[28px] font-extrabold tracking-tight text-zinc-900">Sign in</h1>
        <p className="mt-1 text-sm text-zinc-500">Use your work email to get back to your board.</p>
      </div>

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {err}
        </div>
      )}

      <div className="space-y-3.5">
        <div className="relative">
          <Mail
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
            aria-hidden="true"
          />
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            placeholder="Your work email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-label="Your work email"
            className="w-full rounded-xl border border-zinc-200 bg-[#f4f4f6] py-3 pl-10 pr-4 text-sm text-zinc-900 placeholder:text-zinc-400 transition-all focus:border-[#7B392D] focus:bg-white focus:outline-none focus:ring-3 focus:ring-[#7B392D]/15"
          />
        </div>

        <div className="relative">
          <Lock
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
            aria-hidden="true"
          />
          <input
            id="login-password"
            type={showPw ? "text" : "password"}
            autoComplete="current-password"
            required
            placeholder="Password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            aria-label="Password"
            className="w-full rounded-xl border border-zinc-200 bg-[#f4f4f6] py-3 pl-10 pr-16 text-sm text-zinc-900 placeholder:text-zinc-400 transition-all focus:border-[#7B392D] focus:bg-white focus:outline-none focus:ring-3 focus:ring-[#7B392D]/15"
          />
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? "Hide password" : "Show password"}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-[11px] font-bold tracking-wider text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-[#7B392D]"
          >
            {showPw ? "HIDE" : "SHOW"}
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between text-xs">
        <label className="inline-flex cursor-pointer select-none items-center gap-2 text-zinc-600">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 accent-[#7B392D]"
          />
          <span>Remember me</span>
        </label>

        {onForgot ? (
          <Link
            href="/forgot-password"
            onClick={(e) => {
              e.preventDefault();
              onForgot();
            }}
            className="font-semibold text-[#7B392D] transition-colors hover:text-[#A5513F] hover:underline"
          >
            Forgot password?
          </Link>
        ) : (
          <Link
            href="/forgot-password"
            className="font-semibold text-[#7B392D] transition-colors hover:text-[#A5513F] hover:underline"
          >
            Forgot password?
          </Link>
        )}
      </div>

      <button
        type="submit"
        disabled={busy}
        className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7B392D] to-[#A5513F] px-5 py-3 text-sm font-semibold text-white shadow-[0_10px_24px_-6px_rgba(123,57,45,0.55)] transition-all hover:brightness-110 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-60"
      >
        <span>{busy ? "Signing in…" : "Sign in"}</span>
        {!busy && <ArrowRight size={15} />}
      </button>

      <div className="mt-6 border-t border-zinc-100 pt-5 text-center text-xs text-zinc-500">
        New to Naume CRM?{" "}
        <Link href="/pricing" className="font-semibold text-[#7B392D] hover:text-[#A5513F] hover:underline">
          View pricing plans →
        </Link>
      </div>

      <div className="mt-4 md:hidden">
        <InstallAppButton appName="Naume CRM" />
      </div>
    </form>
  );
}
