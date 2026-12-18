"use client";
import { useEffect, useState } from "react";
import { PageHeader, Card, Field, Tabs, Loading, PasswordInput } from "@/components/ui";
import AudioPolicyPanel from "@/components/AudioPolicyPanel";
import { useApi, api } from "@/lib/api";

const G: Record<string, { title: string; note: string; fields: [string, string][] }> = {
  integrations: {
    title: "Integrations",
    note: "Platform-level app credentials.",
    fields: [
      ["meta_app_id", "Meta App ID"],
      ["meta_app_secret", "Meta App Secret"],
      ["bsp_token", "Meta BSP system-user token (WhatsApp / ads fallback)"],
      ["cloudflare_token", "Cloudflare API token"],
      ["cloudflare_zone", "Cloudflare zone ID"],
      ["google_client_id", "Google OAuth client ID"],
      ["google_client_secret", "Google OAuth client secret"],
    ],
  },
  razorpay: {
    title: "Billing — Razorpay",
    note: "Used for payment links on Accounts invoices.",
    fields: [
      ["key_id", "Key ID"],
      ["key_secret", "Key secret"],
      ["webhook_secret", "Webhook secret"],
    ],
  },
  smtp: {
    title: "Email / SMTP",
    note: "Used for password-reset emails (requires recipient to exist as a CRM user on /forgot-password). On Render/Vercel free hosting, use Resend API Key (HTTPS port 443) with From address onboarding@resend.dev (or your verified domain).",
    fields: [
      ["resend_api_key", "Resend API Key (re_... — HTTPS, works on Render/Vercel)"],
      ["host", "SMTP Host (VPS only, e.g. smtp.gmail.com)"],
      ["port", "Port (587 / 465)"],
      ["username", "Username"],
      ["password", "Password"],
      ["from_address", "From address (e.g. onboarding@resend.dev)"],
      ["from_name", "From name"],
    ],
  },
  ai: {
    title: "AI",
    note: "Supports Groq, OpenRouter (e.g. openai/gpt-4o), and Google Gemini with automatic fallback. Per-tenant keys override these.",
    fields: [
      ["provider", "Default provider (groq | openrouter | gemini)"],
      ["openrouter_key", "OpenRouter API key (sk-or-v1-...)"],
      ["openrouter_model", "OpenRouter model (openai/gpt-4o or openai/gpt-4o-mini)"],
      ["groq_key", "Groq API key"],
      ["groq_model", "Groq model (llama-3.3-70b-versatile)"],
      ["gemini_key", "Gemini API key"],
      ["gemini_model", "Gemini model (gemini-2.0-flash)"],
    ],
  },
};

export default function S() {
  const [g, setG] = useState("integrations");
  const { data } = useApi<any>("/settings/" + g);
  const [f, setF] = useState<any>({});
  const [m, setM] = useState("");
  const [testTo, setTestTo] = useState("");
  const [testMsg, setTestMsg] = useState("");

  useEffect(() => {
    setF(data || {});
    setM("");
    setTestMsg("");
  }, [data]);

  const c = G[g];
  return (
    <>
      <PageHeader title="Settings" sub="Platform configuration (secrets are encrypted at rest)" />
      <Tabs
        value={g}
        onChange={setG}
        tabs={[
          ...Object.entries(G).map(([id, x]) => ({ id, label: x.title })),
          { id: "audio_policy", label: "Audio & AI Routing" },
        ]}
      />
      {g === "audio_policy" ? (
        <AudioPolicyPanel />
      ) : !data ? (
        <Loading />
      ) : (
        <Card title={c.title}>
          <p className="mb-3 text-sm text-muted">{c.note}</p>
          {c.fields.map(([k, l]) => (
            <Field key={k} label={l}>
              {/password|secret|key|token/i.test(k) ? (
                <PasswordInput placeholder={`Enter ${l}`} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
              ) : (
                <input
                  className="input"
                  type="text"
                  placeholder={`Enter ${l}`}
                  value={f[k] ?? ""}
                  onChange={(e) => setF({ ...f, [k]: e.target.value })}
                />
              )}
            </Field>
          ))}
          {g === "smtp" && (
            <label className="mb-3 block text-sm">
              <input
                type="checkbox"
                checked={!!f.enabled}
                onChange={(e) => setF({ ...f, enabled: e.target.checked })}
              />{" "}
              Enable email sending
            </label>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              className="btn btn-brand"
              onClick={async () => {
                try {
                  await api("/settings/" + g, { method: "PUT", body: f });
                  setM("Saved ✓");
                } catch (e: any) {
                  setM("⚠ " + e.message);
                }
              }}
            >
              Save
            </button>
            <span className="text-sm">{m}</span>
          </div>

          {g === "smtp" && (
            <div className="mt-5 border-t border-border pt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                Verify SMTP Delivery
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="input max-w-xs"
                  type="email"
                  placeholder="Recipient email (e.g. shahbazaman2003@gmail.com)"
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={async () => {
                    setTestMsg("Sending…");
                    try {
                      await api("/settings/smtp/test", { method: "POST", body: { to: testTo } });
                      setTestMsg("Test email sent ✓ Check your inbox.");
                    } catch (e: any) {
                      setTestMsg("⚠ " + e.message);
                    }
                  }}
                >
                  Send Test Email
                </button>
              </div>
              {testMsg && <p className="mt-2 text-xs text-muted">{testMsg}</p>}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
