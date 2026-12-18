import net from "net";
import tls from "tls";
import { platform } from "../util.js";

// Email client supporting Resend HTTPS API (port 443, Render/Vercel friendly), implicit TLS SMTP (465), and STARTTLS SMTP (587)
export async function sendMail(to, subject, text, opts = {}) {
  const s = await platform("smtp");
  if (!s.enabled || (!s.host && !s.resend_api_key)) throw new Error("Email/SMTP not configured (Admin → Settings → Email / SMTP)");
  return sendWithSmtpConfig(s, to, subject, text, opts);
}

export async function sendWithSmtpConfig(s, to, subject, text, opts = {}) {
  const attachments = Array.isArray(opts?.attachments) ? opts.attachments.filter((a) => a?.filename && a?.contentBase64) : [];
  const resendKey =
    s.resend_api_key ||
    ((s.host || "").toLowerCase().includes("resend") || String(s.password || "").startsWith("re_") ? s.password : "");
  if (resendKey) {
    const fromAddr = s.from_address || "onboarding@resend.dev";
    const from = `${s.from_name || "Naume CRM"} <${fromAddr}>`;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text,
        ...(attachments.length
          ? { attachments: attachments.map((a) => ({ filename: a.filename, content: a.contentBase64 })) }
          : {}),
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || j.error?.message || `Resend error (${r.status})`);
    return true;
  }

  const port = Number(s.port || 465);
  const implicitTls = s.secure === true || port === 465;

  return new Promise((resolve, reject) => {
    let sock = implicitTls
      ? tls.connect(port, s.host, { servername: s.host })
      : net.connect(port, s.host);
    let buf = "";
    let stage = "greeting";

    const send = (line) => sock.write(line + "\r\n");
    const boundary = "----NaumeMime_" + Date.now().toString(36);
    const mailBody = attachments.length
      ? [
          `From: ${s.from_name || "Naume CRM"} <${s.from_address || s.username}>`,
          `To: ${to}`,
          `Subject: ${subject}`,
          `MIME-Version: 1.0`,
          `Content-Type: multipart/mixed; boundary="${boundary}"`,
          ``,
          `--${boundary}`,
          `Content-Type: text/plain; charset=utf-8`,
          ``,
          `${text}`,
          ...attachments.flatMap((a) => [
            `--${boundary}`,
            `Content-Type: ${a.contentType || "application/octet-stream"}; name="${a.filename}"`,
            `Content-Disposition: attachment; filename="${a.filename}"`,
            `Content-Transfer-Encoding: base64`,
            ``,
            String(a.contentBase64).replace(/(.{76})/g, "$1\r\n"),
          ]),
          `--${boundary}--`,
          `.`,
        ].join("\r\n")
      : [
          `From: ${s.from_name || "Naume CRM"} <${s.from_address || s.username}>`,
          `To: ${to}`,
          `Subject: ${subject}`,
          `Content-Type: text/plain; charset=utf-8`,
          ``,
          `${text}`,
          `.`,
        ].join("\r\n");

    const authCmds = [
      `EHLO stibe.local`,
      `AUTH LOGIN`,
      Buffer.from(s.username || "").toString("base64"),
      Buffer.from(s.password || "").toString("base64"),
      `MAIL FROM:<${s.from_address || s.username}>`,
      `RCPT TO:<${to}>`,
      `DATA`,
      mailBody,
      `QUIT`,
    ];
    let step = 0;

    const attach = (socket) => {
      socket.on("data", (d) => {
        buf += d.toString();
        const lines = buf.split("\r\n");
        if (lines[lines.length - 1] !== "") return;
        const lastLine = lines.filter(Boolean).pop() || "";
        if (/^\d{3}-/.test(lastLine)) return;
        const code = Number(lastLine.slice(0, 3));
        const full = buf;
        buf = "";

        if (code >= 400) {
          socket.destroy();
          return reject(new Error(`SMTP ${code}: ${full.trim()}`));
        }

        if (!implicitTls && stage === "greeting") {
          stage = "ehlo_plain";
          return send("EHLO stibe.local");
        }
        if (!implicitTls && stage === "ehlo_plain") {
          stage = "starttls";
          return send("STARTTLS");
        }
        if (!implicitTls && stage === "starttls") {
          stage = "upgraded";
          const upgraded = tls.connect({ socket, servername: s.host }, () => {
            sock = upgraded;
            step = 0;
            send(authCmds[step++]);
          });
          upgraded.on("error", reject);
          attach(upgraded);
          return;
        }

        if (step < authCmds.length) {
          send(authCmds[step++]);
        } else {
          socket.end();
          resolve(true);
        }
      });
      socket.on("error", reject);
      socket.setTimeout(15_000, () => {
        socket.destroy();
        reject(new Error("SMTP timeout"));
      });
    };

    attach(sock);
  });
}
