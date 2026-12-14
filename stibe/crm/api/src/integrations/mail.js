import net from "net";
import tls from "tls";
import { platform } from "../util.js";

// SMTP client supporting both implicit TLS (port 465) and STARTTLS (port 587)
export async function sendMail(to, subject, text) {
  const s = await platform("smtp");
  if (!s.enabled || !s.host) throw new Error("SMTP not configured (Admin → Settings → Email / SMTP)");
  return sendWithSmtpConfig(s, to, subject, text);
}

export async function sendWithSmtpConfig(s, to, subject, text) {
  const port = Number(s.port || 465);
  const implicitTls = s.secure === true || port === 465;

  return new Promise((resolve, reject) => {
    let sock = implicitTls
      ? tls.connect(port, s.host, { servername: s.host })
      : net.connect(port, s.host);
    let buf = "";
    let stage = "greeting";

    const send = (line) => sock.write(line + "\r\n");
    const mailBody = [
      `From: ${s.from_name || "Stibe"} <${s.from_address || s.username}>`,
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
