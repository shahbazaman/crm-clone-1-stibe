"use client";
import Link from "next/link";
import { useState } from "react";
import { Mail, ArrowLeft, CheckCircle2, Send } from "lucide-react";
import { api } from "@/lib/api";

interface ForgotFormProps {
  onBackToLogin?: () => void;
}

export default function ForgotForm({ onBackToLogin }: ForgotFormProps) {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErr("Please enter a valid work email address.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await api("/auth/forgot", { method: "POST", body: { email: cleanEmail } }).catch(() => {});
      setDone(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-[360px]" noValidate>
      <div className="mb-6">
        <h1 className="text-[28px] font-extrabold tracking-tight text-zinc-900">Reset password</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {done
            ? "Check your inbox for a one-hour recovery link."
            : "Enter your work email and we'll send you a reset link."}
        </p>
      </div>

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {err}
        </div>
      )}

      {done ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 text-sm text-emerald-900">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">Reset instructions sent</p>
              <p className="mt-1 text-xs text-emerald-800/80">
                If <span className="font-semibold">{email.trim()}</span> belongs to an active CRM account, a reset link is on its way.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setDone(false);
              setErr("");
            }}
            className="mt-3 text-xs font-semibold text-[#7B392D] hover:underline"
          >
            Try a different email address
          </button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Mail
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              id="forgot-email"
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

          <button
            type="submit"
            disabled={busy}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7B392D] to-[#A5513F] px-5 py-3 text-sm font-semibold text-white shadow-[0_10px_24px_-6px_rgba(123,57,45,0.55)] transition-all hover:brightness-110 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-60"
          >
            <Send size={14} />
            <span>{busy ? "Sending link…" : "Send reset link"}</span>
          </button>
        </>
      )}

      <div className="mt-6 border-t border-zinc-100 pt-5 text-center text-xs text-zinc-500">
        Remembered your password?{" "}
        {onBackToLogin ? (
          <Link
            href="/login"
            onClick={(e) => {
              e.preventDefault();
              onBackToLogin();
            }}
            className="inline-flex items-center gap-1 font-semibold text-[#7B392D] hover:text-[#A5513F] hover:underline"
          >
            <ArrowLeft size={12} /> Sign in
          </Link>
        ) : (
          <Link href="/login" className="inline-flex items-center gap-1 font-semibold text-[#7B392D] hover:text-[#A5513F] hover:underline">
            <ArrowLeft size={12} /> Sign in
          </Link>
        )}
      </div>
    </form>
  );
}
