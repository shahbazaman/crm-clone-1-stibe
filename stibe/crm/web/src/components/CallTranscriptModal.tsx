"use client";
import { useEffect, useMemo, useState } from "react";
import { Copy, Check, RefreshCw, Download, FileText, Languages, Sparkles, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui";
import AudioPlayer from "@/components/AudioPlayer";
import { api, fdate, dur } from "@/lib/api";
import { playSound } from "@/lib/sound";

export interface TranscriptTurn {
  speaker: string;
  role?: string;
  text: string;
  translated?: string;
  start_sec?: number;
  end_sec?: number;
}

const SPOKEN_OPTIONS = [
  { value: "auto", label: "Auto-detect" },
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
  { value: "hinglish", label: "Hinglish (Mixed)" },
  { value: "ml", label: "Malayalam" },
  { value: "ta", label: "Tamil" },
  { value: "te", label: "Telugu" },
  { value: "kn", label: "Kannada" },
  { value: "mr", label: "Marathi" },
  { value: "bn", label: "Bengali" },
  { value: "ur", label: "Urdu" },
  { value: "ar", label: "Arabic" },
];

const TRANSLATE_OPTIONS = ["English", "Hindi", "Hinglish", "Malayalam", "Tamil", "Telugu", "Kannada", "Marathi", "Arabic"];

function normalizeTurns(call: any): TranscriptTurn[] {
  if (Array.isArray(call?.transcript_turns) && call.transcript_turns.length) {
    return call.transcript_turns.filter((t: any) => t?.text);
  }
  const raw = String(call?.transcript || "").trim();
  if (!raw) return [];
  const trLines = String(call?.translated_text || "")
    .split(/\n+/)
    .map((l) => l.replace(/^Speaker\s*[12]\s*:\s*/i, "").trim())
    .filter(Boolean);
  return raw
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, i) => {
      const m = line.match(/^(Speaker\s*[12])\s*:\s*(.*)$/i);
      return {
        speaker: m ? m[1] : i % 2 === 0 ? "Speaker 1" : "Speaker 2",
        text: m ? m[2] : line,
        translated: trLines[i] || undefined,
      };
    });
}

function escapeHtml(s: string) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Build a minimal valid uncompressed ZIP (.docx OOXML) with zero external packages. */
function buildDocxBlob(title: string, subtitle: string, turns: TranscriptTurn[], viewMode: "original" | "translated" | "both"): Blob {
  const enc = new TextEncoder();
  const paras: string[] = [
    `<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>${escapeHtml(title)}</w:t></w:r></w:p>`,
    `<w:p><w:r><w:rPr><w:color w:val="666666"/></w:rPr><w:t>${escapeHtml(subtitle)}</w:t></w:r></w:p>`,
  ];
  for (const t of turns) {
    const showOrig = viewMode === "original" || viewMode === "both" || !t.translated;
    const showTr = (viewMode === "translated" || viewMode === "both") && Boolean(t.translated);
    paras.push(`<w:p><w:r><w:rPr><w:b/><w:color w:val="7B392D"/></w:rPr><w:t>${escapeHtml(t.speaker)}:</w:t></w:r></w:p>`);
    if (showOrig) paras.push(`<w:p><w:r><w:t>${escapeHtml(t.text)}</w:t></w:r></w:p>`);
    if (showTr) paras.push(`<w:p><w:r><w:rPr><w:i/></w:rPr><w:t>${escapeHtml(t.translated || "")}</w:t></w:r></w:p>`);
  }
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.join("")}<w:sectPr/></w:body></w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

  const files = [
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rels) },
    { name: "word/document.xml", data: enc.encode(docXml) },
  ];

  // CRC32 table
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c;
  }
  const crc32 = (buf: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nb = enc.encode(f.name);
    const crc = crc32(f.data);
    const lh = new Uint8Array(30 + nb.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, nb.length, true);
    lh.set(nb, 30);
    parts.push(lh, f.data);

    const ch = new Uint8Array(46 + nb.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, nb.length, true);
    cv.setUint32(42, offset, true);
    ch.set(nb, 46);
    central.push(ch);

    offset += lh.length + f.data.length;
  }

  const centralSize = central.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const allChunks = [...parts, ...central, eocd];
  const totalLen = allChunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of allChunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return new Blob([out.buffer], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

export default function CallTranscriptModal({
  call,
  open,
  onClose,
  onUpdated,
}: {
  call: any;
  open: boolean;
  onClose: () => void;
  onUpdated?: (updated: any) => void;
}) {
  const [data, setData] = useState<any>(call);
  const [spokenLang, setSpokenLang] = useState("auto");
  const [targetLang, setTargetLang] = useState("English");
  const [viewMode, setViewMode] = useState<"original" | "translated" | "both">("original");
  const [syncPlay, setSyncPlay] = useState(true);
  const [playTime, setPlayTime] = useState(0);
  const [seekReq, setSeekReq] = useState<{ sec: number; seq: number } | null>(null);
  const [busyStt, setBusyStt] = useState(false);
  const [busyTr, setBusyTr] = useState(false);
  const [busyDel, setBusyDel] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setData(call);
    setErr("");
    setPlayTime(0);
    setSeekReq(null);
    if (call?.translated_language) setTargetLang(call.translated_language);
    if (call?.translated_text) setViewMode("both");
    else setViewMode("original");
    const rawTx = String(call?.transcript || "").toLowerCase();
    const isOldHallucination = rawTx.includes("calls are mainly malayalam");
    const langLower = isOldHallucination ? "" : String(call?.transcript_language || "").toLowerCase();
    const match = SPOKEN_OPTIONS.find((o) => o.label.toLowerCase() === langLower || o.value === langLower);
    setSpokenLang(match ? match.value : "auto");
  }, [call?.id, call?.transcript, call?.translated_text, call?.has_recording]);

  const turns = useMemo(() => normalizeTurns(data), [data]);
  const [showQa, setShowQa] = useState(false);
  const analysis = data?.analysis || {};
  const perfObj = data?.performance_json || analysis.performance || null;
  const insightsObj = data?.insights_json || analysis.insights || null;
  const summaryDetail = data?.summary_json || analysis.summary_detail || null;
  const hl = perfObj?.headline || {};
  const prof = hl.professional ?? analysis.professional ?? analysis.score;
  const happy = hl.happiness ?? analysis.happiness ?? analysis.score;
  const serv = hl.service ?? analysis.service ?? analysis.score;
  const detectedLabel = data?.transcript_language || "Auto";

  const hasRecording = Boolean(data?.has_recording || data?.recording_key || data?.recording_url);

  const runRetranscribe = async () => {
    if (!data?.id) return;
    setBusyStt(true);
    setErr("");
    try {
      const res = await api<any>(`/calls/${data.id}/transcribe`, {
        method: "POST",
        body: { force: true, score: true, language: spokenLang },
      });
      if (res?.skipped) {
        setErr(res.reason || "Skipped");
      } else {
        const next = {
          ...data,
          transcript: res.transcript,
          transcript_language: res.transcript_language,
          transcript_turns: res.transcript_turns,
          translated_text: res.translated_text ?? null,
          translated_language: res.translated_language ?? null,
          summary_json: res.summary_json ?? data.summary_json,
          insights_json: res.insights_json ?? data.insights_json,
          performance_json: res.performance_json ?? data.performance_json,
          pipeline_stage: res.pipeline_stage ?? "completed",
          last_stage: res.last_stage ?? "analysis",
          analysis: res.analysis || data.analysis,
          analysis_status: res.analysis ? "done" : "transcribed",
          status: res.analysis ? "done" : "transcribed",
          has_transcript: true,
        };
        setData(next);
        setViewMode(res.translated_text ? "both" : "original");
        onUpdated?.(next);
        playSound("save");
      }
    } catch (e: any) {
      setErr(e?.message || "Transcription failed");
    } finally {
      setBusyStt(false);
    }
  };

  const runTranslate = async () => {
    if (!data?.id) return;
    setBusyTr(true);
    setErr("");
    try {
      const res = await api<any>(`/calls/${data.id}/translate`, {
        method: "POST",
        body: { targetLanguage: targetLang },
      });
      const next = {
        ...data,
        translated_text: res.translated_text,
        translated_language: res.translated_language,
        transcript_turns: res.transcript_turns,
      };
      setData(next);
      setViewMode("both");
      onUpdated?.(next);
      playSound("save");
    } catch (e: any) {
      setErr(e?.message || "Translation failed");
    } finally {
      setBusyTr(false);
    }
  };

  const runDeleteAudio = async () => {
    if (!data?.id || !hasRecording) return;
    if (!confirm("Delete this call audio file permanently from storage? (Transcript & scores will be kept.)")) return;
    setBusyDel(true);
    setErr("");
    try {
      await api(`/calls/${data.id}/recording`, { method: "DELETE" });
      const next = { ...data, has_recording: false, recording_key: null, recording_url: null };
      setData(next);
      onUpdated?.(next);
      playSound("click");
    } catch (e: any) {
      setErr(e?.message || "Delete failed");
    } finally {
      setBusyDel(false);
    }
  };

  const buildPlainText = () =>
    turns
      .map((t) => {
        if (viewMode === "translated" && t.translated) return `${t.speaker}: ${t.translated}`;
        if (viewMode === "both" && t.translated) return `${t.speaker}: ${t.text}\n[${targetLang}]: ${t.translated}`;
        return `${t.speaker}: ${t.text}`;
      })
      .join("\n\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainText());
      setCopied(true);
      playSound("click");
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleExportPdf = () => {
    const win = window.open("", "_blank", "width=820,height=900");
    if (!win) return;
    const rowsHtml = turns
      .map((t) => {
        const isTwo = /2/.test(t.speaker);
        return `<div style="margin:10px 0;text-align:${isTwo ? "right" : "left"};">
          <div style="font-size:11px;color:#6e6e77;margin-bottom:3px;">${escapeHtml(t.speaker)}</div>
          <div style="display:inline-block;max-width:80%;padding:10px 14px;border-radius:14px;background:${isTwo ? "#6A281E" : "#926154"};color:#fff;font-size:13px;line-height:1.5;text-align:left;">
            ${viewMode !== "translated" || !t.translated ? `<div>${escapeHtml(t.text)}</div>` : ""}
            ${(viewMode === "translated" || viewMode === "both") && t.translated ? `<div style="margin-top:4px;opacity:0.92;font-style:italic;">${escapeHtml(t.translated)}</div>` : ""}
          </div>
        </div>`;
      })
      .join("");
    win.document.write(
      `<!doctype html><html><head><title>Call Transcript</title></head><body style="font-family:sans-serif;padding:24px;background:#FAF5ED;color:#1b1918;">
        <h2 style="margin:0 0 4px;">Call Transcript · ${escapeHtml(data?.lead_name || data?.phone || data?.to_number || "")}</h2>
        <p style="margin:0 0 14px;color:#6e6e77;font-size:12px;">Language: ${escapeHtml(detectedLabel)} · Duration: ${dur(data?.duration_sec || 0)} · ${prof ?? "—"} Professional · ${happy ?? "—"} Happiness · ${serv ?? "—"} Service</p>
        ${rowsHtml}
        <script>window.onload=()=>window.print();</script>
      </body></html>`
    );
    win.document.close();
  };

  return (
    <Modal
      open={open && Boolean(data)}
      onClose={onClose}
      title={`Call Analysis & Transcript · ${data?.lead_name || data?.phone || data?.to_number || "Call"}`}
      wide
    >
      {data && (
        <div className="space-y-4 text-sm">
          {/* Score Breakdown Cards (Professional / Happiness / Service) */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl border border-border bg-primary p-3 text-primary-fg">
              <div className="text-[11px] font-medium opacity-75">Overall Score</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums">{analysis.score ?? "—"}</div>
              <div className="mt-0.5 text-[11px] capitalize opacity-85">{analysis.sentiment || "pending"}</div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-3">
              <div className="text-2xl font-extrabold tabular-nums text-foreground">{prof ?? "—"}</div>
              <div className="mt-0.5 text-xs font-semibold text-muted">Professional</div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-3">
              <div className="text-2xl font-extrabold tabular-nums text-foreground">{happy ?? "—"}</div>
              <div className="mt-0.5 text-xs font-semibold text-muted">Happiness</div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-3">
              <div className="text-2xl font-extrabold tabular-nums text-foreground">{serv ?? "—"}</div>
              <div className="mt-0.5 text-xs font-semibold text-muted">Service</div>
            </div>
          </div>

          {(analysis.summary || summaryDetail?.overview || perfObj?.dimensions?.length > 0 || insightsObj) && (
            <div className="rounded-2xl border border-border bg-subtle/40 p-3 text-xs leading-relaxed text-foreground">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-muted">AI Coaching Summary &amp; Insights</span>
                {(perfObj?.dimensions?.length > 0 || summaryDetail) && (
                  <button
                    type="button"
                    onClick={() => setShowQa((v) => !v)}
                    className="cursor-pointer rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-semibold text-brand hover:bg-subtle"
                  >
                    {showQa ? "Hide 9-Dimension QA" : "View 9-Dimension Evidence QA"}
                  </button>
                )}
              </div>
              <p>{summaryDetail?.overview || analysis.summary}</p>
              {insightsObj && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  {insightsObj.customer_intent && <span className="chip">Intent: {insightsObj.customer_intent}</span>}
                  {insightsObj.urgency && <span className="chip capitalize">Urgency: {insightsObj.urgency}</span>}
                  {insightsObj.resolution_status && <span className="chip capitalize">{String(insightsObj.resolution_status).replace(/_/g, " ")}</span>}
                </div>
              )}
              {(analysis.strengths?.length > 0 || analysis.objections?.length > 0) && (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {analysis.strengths?.length > 0 && (
                    <div>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">Strengths: </span>
                      <span className="text-muted">{analysis.strengths.join("; ")}</span>
                    </div>
                  )}
                  {analysis.objections?.length > 0 && (
                    <div>
                      <span className="font-semibold text-amber-700 dark:text-amber-400">Objections: </span>
                      <span className="text-muted">{analysis.objections.join("; ")}</span>
                    </div>
                  )}
                </div>
              )}
              {showQa && (
                <div className="mt-3 space-y-2 border-t border-border pt-2.5">
                  {summaryDetail?.action_items?.length > 0 && (
                    <div className="text-[11px]">
                      <span className="font-semibold text-foreground">Action Items: </span>
                      <span className="text-muted">{summaryDetail.action_items.join(" · ")}</span>
                    </div>
                  )}
                  {perfObj?.dimensions?.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {perfObj.dimensions.map((dim: any) => (
                        <div key={dim.dimension} className="rounded-xl border border-border bg-card p-2 text-[11px]">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold capitalize">{String(dim.dimension).replace(/_/g, " ")}</span>
                            {!dim.insufficient_evidence && typeof dim.score === "number" ? (
                              <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                                {dim.score}
                              </span>
                            ) : (
                              <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                                Insufficient
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-muted">{dim.reason}</p>
                          {Array.isArray(dim.evidence) && dim.evidence[0]?.quote && (
                            <p className="mt-1 italic text-zinc-500 dark:text-zinc-400">
                              &ldquo;{dim.evidence[0].quote}&rdquo;
                              {typeof dim.evidence[0].at_seconds === "number" ? ` [${Math.round(dim.evidence[0].at_seconds)}s]` : ""}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {data?.last_stage === "skipped_short" && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Auto-transcription skipped because call duration was under minimum threshold (0 AI tokens spent). Click <b>Transcribe &amp; Score</b> below to force transcription.
            </div>
          )}

          {data?.pipeline_error && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              Pipeline notice: {data.pipeline_error}
            </div>
          )}

          {hasRecording && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3 py-2">
              <AudioPlayer id={data.id} onTime={setPlayTime} seekRequest={seekReq} />
              <button
                type="button"
                disabled={busyDel}
                onClick={runDeleteAudio}
                title="Delete recording audio from storage"
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-red-200 bg-red-50/70 px-2.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/60"
              >
                <Trash2 size={13} />
                <span>{busyDel ? "Deleting…" : "Delete Audio"}</span>
              </button>
            </div>
          )}

          {err && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {err}
            </div>
          )}

          {/* Cream / Maroon Transcript Card matching reference UI */}
          <div className="rounded-2xl border border-[#E5DACB] bg-[#FAF5ED] p-4 text-zinc-900 dark:border-zinc-800 dark:bg-[#191614] dark:text-zinc-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText size={16} className="text-brand" />
                <span className="text-base font-bold">Transcript</span>
                <span className="rounded-full border border-brand/25 bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand">
                  {detectedLabel}
                </span>
              </div>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={syncPlay}
                  onChange={(e) => setSyncPlay(e.target.checked)}
                  className="accent-brand"
                />
                <span>Sync</span>
              </label>
            </div>

            {/* Spoken Language + Copy + Re-transcribe + Exports */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                value={spokenLang}
                onChange={(e) => setSpokenLang(e.target.value)}
                aria-label="Spoken language"
                className="h-8 max-w-full rounded-full border border-[#DFC7B8] bg-white px-3 text-xs font-medium text-zinc-800 outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {SPOKEN_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.value === "auto"
                      ? `Spoken language (${detectedLabel})`
                      : `Spoken language (${o.label})`}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleCopy}
                disabled={!turns.length}
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DFC7B8] bg-white/80 px-3 text-xs font-semibold text-zinc-800 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>

              <button
                type="button"
                onClick={runRetranscribe}
                disabled={busyStt || !hasRecording}
                title={!hasRecording ? "No audio recording attached to this call" : "Clean audio & re-transcribe in selected spoken language"}
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DFC7B8] bg-white/80 px-3 text-xs font-semibold text-zinc-800 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                <RefreshCw size={13} className={busyStt ? "animate-spin" : ""} />
                <span>{busyStt ? "Transcribing…" : turns.length ? "Re-transcribe" : "Transcribe & Score"}</span>
              </button>

              <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                <button
                  type="button"
                  disabled={!turns.length}
                  onClick={() =>
                    downloadBlob(
                      new Blob([buildPlainText()], { type: "text/plain;charset=utf-8" }),
                      `transcript-${data.id.slice(0, 8)}.txt`
                    )
                  }
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#DFC7B8] bg-white px-2.5 text-[11px] font-bold text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <Download size={11} /> TXT
                </button>
                <button
                  type="button"
                  disabled={!turns.length}
                  onClick={handleExportPdf}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#DFC7B8] bg-white px-2.5 text-[11px] font-bold text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <Download size={11} /> PDF
                </button>
                <button
                  type="button"
                  disabled={!turns.length}
                  onClick={() =>
                    downloadBlob(
                      buildDocxBlob(
                        `Call Transcript · ${data?.lead_name || data?.phone || ""}`,
                        `${fdate(data.started_at)} · ${detectedLabel} · Professional ${prof ?? "—"} · Happiness ${happy ?? "—"} · Service ${serv ?? "—"}`,
                        turns,
                        viewMode
                      ),
                      `transcript-${data.id.slice(0, 8)}.docx`
                    )
                  }
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#DFC7B8] bg-white px-2.5 text-[11px] font-bold text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <Download size={11} /> DOCX
                </button>
              </div>
            </div>

            {/* Translate Bar */}
            <div className="mt-2.5 flex flex-wrap items-center gap-2 border-b border-[#E7DAC8] pb-3 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-1.5">
                <Languages size={13} className="text-brand" />
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  aria-label="Target translation language"
                  className="h-8 max-w-full rounded-full border border-[#DFC7B8] bg-white px-3 text-xs font-medium text-zinc-800 outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {TRANSLATE_OPTIONS.map((lang) => (
                    <option key={lang} value={lang}>
                      Translate to {lang}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busyTr || !turns.length}
                  onClick={runTranslate}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-brand px-3 text-xs font-semibold text-brand-fg hover:bg-brand2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles size={11} />
                  <span>{busyTr ? "Translating…" : "Translate"}</span>
                </button>
              </div>

              {turns.some((t) => t.translated) && (
                <div className="ml-auto inline-flex rounded-full border border-[#DFC7B8] bg-white/80 p-0.5 text-[11px] font-semibold dark:border-zinc-700 dark:bg-zinc-900">
                  {(["original", "translated", "both"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setViewMode(m)}
                      className={`cursor-pointer rounded-full px-2.5 py-0.5 capitalize ${
                        viewMode === m ? "bg-brand text-brand-fg" : "text-muted hover:text-foreground"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Dialogue Bubbles (Speaker 1 Left, Speaker 2 Right) */}
            <div className="mt-3 max-h-[45vh] space-y-3 overflow-y-auto pr-1.5">
              {turns.length ? (
                turns.map((t, i) => {
                  const isTwo = /(?:^s2$|2)/i.test(String(t.speaker || "")) || t.role === "customer";
                  const speakerDisplay =
                    t.role && t.role !== "unknown"
                      ? `${t.speaker} (${t.role.charAt(0).toUpperCase() + t.role.slice(1)})`
                      : t.speaker;
                  const active =
                    syncPlay &&
                    typeof t.start_sec === "number" &&
                    typeof t.end_sec === "number" &&
                    playTime >= t.start_sec &&
                    playTime <= t.end_sec + 0.4;
                  const showOrig = viewMode === "original" || viewMode === "both" || !t.translated;
                  const showTr = (viewMode === "translated" || viewMode === "both") && Boolean(t.translated);
                  return (
                    <div key={i} className={`flex flex-col ${isTwo ? "items-end" : "items-start"}`}>
                      <span className="mb-1 px-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        {speakerDisplay}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof t.start_sec === "number") {
                            setSeekReq({ sec: t.start_sec, seq: Date.now() });
                          }
                        }}
                        className={`max-w-[85%] cursor-pointer rounded-2xl px-4 py-2.5 text-left text-[13px] leading-relaxed text-white shadow-xs transition ${
                          isTwo ? "rounded-tr-sm bg-[#6A281E]" : "rounded-tl-sm bg-[#926154]"
                        } ${active ? "ring-2 ring-amber-400 ring-offset-2 ring-offset-[#FAF5ED] dark:ring-offset-[#191614]" : ""}`}
                      >
                        {showOrig && <p className="whitespace-pre-wrap">{t.text}</p>}
                        {showTr && (
                          <p
                            className={`whitespace-pre-wrap ${
                              showOrig ? "mt-1.5 border-t border-white/20 pt-1.5 text-[12px] text-[#EBDECD]" : ""
                            }`}
                          >
                            {t.translated}
                          </p>
                        )}
                      </button>
                    </div>
                  );
                })
              ) : (
                <p className="py-10 text-center text-xs text-zinc-500">
                  No transcript yet. Choose spoken language above and click <b>Transcribe &amp; Score</b>.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
