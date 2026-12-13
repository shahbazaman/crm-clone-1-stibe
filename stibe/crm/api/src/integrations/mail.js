import net from "net"; import tls from "tls"; import { platform } from "../util.js";
// Minimal SMTP client (AUTH LOGIN) driven by Admin → Settings → Email / SMTP.
export async function sendMail(to, subject, text) {
  const s = await platform("smtp"); if (!s.enabled || !s.host) throw new Error("SMTP not configured (Admin → Settings → Email / SMTP)");
  const port = Number(s.port || 587), secure = s.secure === true || port === 465;
  return new Promise((resolve, reject) => {
    let sock = secure ? tls.connect(port, s.host, { servername: s.host }) : net.connect(port, s.host); let buf = "", step = 0;
    const cmds = () => [`EHLO stibe`, ...(secure ? [] : [`STARTTLS`]), ];
    const send = (l) => sock.write(l + "\r\n");
    const flow = [`EHLO stibe.in`, `AUTH LOGIN`, Buffer.from(s.username || "").toString("base64"), Buffer.from(s.password || "").toString("base64"), `MAIL FROM:<${s.from_address || s.username}>`, `RCPT TO:<${to}>`, `DATA`,
      `From: ${s.from_name || "Stibe"} <${s.from_address || s.username}>\r\nTo: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n.`, `QUIT`];
    sock.on("data", (d) => { buf += d; if (!/\r\n$/.test(buf) || /^\d{3}-/m.test(buf.split("\r\n").filter(Boolean).pop() || "")) return; const code = Number(buf.slice(0, 3)); buf = "";
      if (code >= 400) { sock.destroy(); return reject(new Error("SMTP " + code)); } if (step < flow.length) send(flow[step++]); else { sock.end(); resolve(true); } });
    sock.on("error", reject); sock.setTimeout(15000, () => { sock.destroy(); reject(new Error("SMTP timeout")); });
  });
}
