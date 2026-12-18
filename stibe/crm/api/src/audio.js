import { execFile } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import { parseBuffer, parseFile } from "music-metadata";

const execFileAsync = promisify(execFile);

export const CONTAINER_MIMES = {
  wav: "audio/wav",
  aiff: "audio/aiff",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  "3gp": "audio/3gpp",
  m4a: "audio/mp4",
  webm: "audio/webm",
  amr: "audio/amr",
  caf: "audio/x-caf",
  au: "audio/basic",
  wv: "audio/wavpack",
  ape: "audio/ape",
  wma: "audio/x-ms-wma",
  mpeg: "audio/mpeg",
  ac3: "audio/ac3",
  aac: "audio/aac",
  mp3: "audio/mpeg",
};

/** Documented provider audio container & upload limits used for validation and chunking decisions. */
export const PROVIDER_AUDIO_LIMITS = {
  groq: {
    formats: new Set(["flac", "mp3", "mp4", "mpeg", "mpga", "m4a", "ogg", "wav", "webm"]),
    maxBytes: 24 * 1024 * 1024, // 25 MB hard Groq Whisper API cap minus 1 MB multipart overhead
    chunkDurationSec: 600,
    overlapSec: 5,
  },
  openai: {
    formats: new Set(["flac", "mp3", "mp4", "mpeg", "mpga", "m4a", "ogg", "wav", "webm"]),
    maxBytes: 24 * 1024 * 1024,
    chunkDurationSec: 600,
    overlapSec: 5,
  },
  gemini: {
    formats: new Set(["wav", "mp3", "aiff", "aac", "ogg", "flac", "m4a", "mp4", "webm"]),
    maxBytes: 95 * 1024 * 1024,
    chunkDurationSec: 1800,
    overlapSec: 5,
  },
  openrouter: {
    formats: new Set(["flac", "wav", "mp3", "mpeg", "ogg", "m4a", "mp4"]),
    maxBytes: 18 * 1024 * 1024,
    chunkDurationSec: 600,
    overlapSec: 5,
  },
  self_hosted: {
    formats: new Set(["wav", "flac", "mp3", "m4a", "mp4", "ogg", "webm", "aac", "3gp", "amr"]),
    maxBytes: 95 * 1024 * 1024,
    chunkDurationSec: 1200,
    overlapSec: 5,
  },
};

const WMA_GUID = Buffer.from([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c]);

let ffmpegAvailablePromise = null;

/** Check once per process whether ffmpeg is installed on PATH. */
export async function hasFfmpeg() {
  if (!ffmpegAvailablePromise) {
    ffmpegAvailablePromise = execFileAsync("ffmpeg", ["-version"], { timeout: 3000 })
      .then(() => true)
      .catch(() => false);
  }
  return ffmpegAvailablePromise;
}

/**
 * Identify real audio container via magic bytes across the first 65,536 bytes.
 * Never trusts file extensions or client Content-Type headers.
 */
export function sniffAudioContainer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;
  const head = buffer.subarray(0, 65_536);

  if (head.length >= 12 && head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WAVE") {
    return { ext: "wav", mimeType: CONTAINER_MIMES.wav };
  }
  if (
    head.length >= 12 &&
    head.toString("ascii", 0, 4) === "FORM" &&
    (head.toString("ascii", 8, 12) === "AIFF" || head.toString("ascii", 8, 12) === "AIFC")
  ) {
    return { ext: "aiff", mimeType: CONTAINER_MIMES.aiff };
  }
  if (head.toString("ascii", 0, 4) === "OggS") return { ext: "ogg", mimeType: CONTAINER_MIMES.ogg };
  if (head.toString("ascii", 0, 4) === "fLaC") return { ext: "flac", mimeType: CONTAINER_MIMES.flac };
  if (head.length >= 12 && head.toString("ascii", 4, 8) === "ftyp") {
    const brand = head.toString("ascii", 8, 12).toLowerCase();
    const ext = brand.startsWith("3g") ? "3gp" : "m4a";
    return { ext, mimeType: CONTAINER_MIMES[ext] };
  }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return { ext: "webm", mimeType: CONTAINER_MIMES.webm };
  }
  if (head.length >= 5 && head.toString("ascii", 0, 5) === "#!AMR") {
    return { ext: "amr", mimeType: CONTAINER_MIMES.amr };
  }
  if (head.toString("ascii", 0, 4) === "caff") return { ext: "caf", mimeType: CONTAINER_MIMES.caf };
  if (head.toString("ascii", 0, 4) === ".snd") return { ext: "au", mimeType: CONTAINER_MIMES.au };
  if (head.toString("ascii", 0, 4) === "wvpk") return { ext: "wv", mimeType: CONTAINER_MIMES.wv };
  if (head.toString("ascii", 0, 4) === "MAC ") return { ext: "ape", mimeType: CONTAINER_MIMES.ape };
  if (head.length >= 16 && head.subarray(0, 16).equals(WMA_GUID)) {
    return { ext: "wma", mimeType: CONTAINER_MIMES.wma };
  }
  if (head[0] === 0x00 && head[1] === 0x00 && head[2] === 0x01 && (head[3] === 0xba || head[3] === 0xb3)) {
    return { ext: "mpeg", mimeType: CONTAINER_MIMES.mpeg };
  }
  if (head[0] === 0x0b && head[1] === 0x77) return { ext: "ac3", mimeType: CONTAINER_MIMES.ac3 };

  let off = 0;
  while (off < head.length && head[off] === 0x00) off++;
  if (off + 3 <= head.length && head.toString("ascii", off, off + 3) === "ID3") {
    return { ext: "mp3", mimeType: CONTAINER_MIMES.mp3 };
  }
  if (off + 2 <= head.length && head[off] === 0xff && (head[off + 1] & 0xe0) === 0xe0) {
    const ext = (head[off + 1] & 0x06) === 0 ? "aac" : "mp3";
    return { ext, mimeType: CONTAINER_MIMES[ext] };
  }
  return null;
}

/** Verify decodable stream when duration metadata is absent and ffmpeg is installed. */
async function probeStreamWithFfmpeg(filePath) {
  if (!(await hasFfmpeg())) return true;
  try {
    await execFileAsync("ffmpeg", ["-v", "error", "-i", filePath, "-t", "5", "-f", "null", "-"], {
      timeout: 12_000,
      maxBuffer: 512 * 1024,
    });
    return true;
  } catch {
    return false;
  }
}

/** Stage 0: Size limit, magic-byte sniffing, corruption check, metadata duration parse, and max duration guard. */
export async function validateIngestAudio(buffer, { maxUploadMb, maxDurationMin, hintedDurationSec = 0 } = {}) {
  const maxMb = Number(maxUploadMb ?? process.env.MAX_UPLOAD_MB ?? 500);
  const maxMin = Number(maxDurationMin ?? process.env.MAX_DURATION_MIN ?? 240);

  if (!Buffer.isBuffer(buffer) || buffer.length < 32) {
    throw Object.assign(new Error("Audio recording is empty or corrupted"), {
      status: 400,
      nonRetryable: true,
      code: "bad_audio",
    });
  }
  if (buffer.length > maxMb * 1024 * 1024) {
    throw Object.assign(new Error(`Audio exceeds MAX_UPLOAD_MB (${maxMb} MB)`), {
      status: 400,
      nonRetryable: true,
      code: "bad_audio",
    });
  }

  let sniffed = sniffAudioContainer(buffer);
  let parsedMeta = null;
  if (!sniffed) {
    parsedMeta = await parseBuffer(buffer).catch(() => null);
    const container = String(parsedMeta?.format?.container || "").toLowerCase();
    if (!container) {
      throw Object.assign(new Error("Unsupported or corrupted audio file format"), {
        status: 400,
        nonRetryable: true,
        code: "bad_audio",
      });
    }
    const mappedExt =
      Object.keys(CONTAINER_MIMES).find((k) => container.includes(k)) ||
      (container.includes("mpeg") ? "mp3" : container.includes("mp4") || container.includes("isom") ? "m4a" : "audio");
    sniffed = { ext: mappedExt, mimeType: CONTAINER_MIMES[mappedExt] || "audio/octet-stream" };
  }

  let durationSec = Number(parsedMeta?.format?.duration || 0);
  if (!durationSec) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "naume-meta-"));
    try {
      const f = path.join(dir, `probe.${sniffed.ext}`);
      await fs.writeFile(f, buffer);
      const m = await parseFile(f, { duration: true }).catch(() => null);
      durationSec = Number(m?.format?.duration || 0);
      if (!durationSec) {
        const decodable = await probeStreamWithFfmpeg(f);
        if (!decodable) {
          throw Object.assign(new Error("Audio file is corrupted or has no decodable audio stream"), {
            status: 400,
            nonRetryable: true,
            code: "bad_audio",
          });
        }
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
  if (!durationSec && Number(hintedDurationSec) > 0) {
    durationSec = Number(hintedDurationSec);
  }

  if (durationSec > maxMin * 60) {
    throw Object.assign(
      new Error(`Recording duration (${Math.round(durationSec / 60)} min) exceeds MAX_DURATION_MIN (${maxMin} min)`),
      { status: 400, nonRetryable: true, code: "bad_audio" }
    );
  }

  return {
    ext: sniffed.ext === "opus" ? "ogg" : sniffed.ext,
    mimeType: sniffed.mimeType,
    durationSec: durationSec > 0 ? Math.round(durationSec * 100) / 100 : 0,
    bytes: buffer.length,
  };
}

/**
 * Normalize upload filename so Whisper HTTP endpoints accept valid OGG/Opus or container extensions.
 * Original R2/Neon Storage files remain untouched for playback.
 */
export function normalizeAudioFilename(filename = "call.m4a", ext = "m4a") {
  const stem = path.parse(String(filename || "call")).name || "call";
  const cleanExt = ext === "opus" ? "ogg" : ext || "m4a";
  return `${stem}.${cleanExt}`;
}

/**
 * Stage 1: Zero-cost local single-threaded FFmpeg DSP normalization into 16 kHz mono FLAC,
 * with automatic overlap splitting when size exceeds provider upload limits (e.g. Groq 25 MB).
 */
export async function prepareAudioForTranscription(
  buffer,
  {
    filename = "call.m4a",
    mimeType = "audio/mp4",
    ext = "m4a",
    durationSec = 0,
    maxProviderBytes = 24 * 1024 * 1024,
    chunkDurationSec = 600,
    overlapSec = 5,
  } = {}
) {
  const denoiseEnabled = process.env.AUDIO_DENOISE_ENABLED !== "false";
  const trimSilence = process.env.AUDIO_TRIM_SILENCE !== "false";
  const safeRawName = normalizeAudioFilename(filename, ext);

  const rawFallback = () => ({
    chunks: [
      {
        index: 0,
        offsetSec: 0,
        durationSec: durationSec || 0,
        buffer,
        filename: safeRawName,
        mimeType,
        ext,
      },
    ],
    enhanced: false,
    chunked: false,
    ext,
    preparedDurationSec: durationSec || 0,
  });

  if (!denoiseEnabled || !Buffer.isBuffer(buffer) || buffer.length < 256) {
    return rawFallback();
  }
  if (!(await hasFfmpeg())) {
    return rawFallback();
  }

  const filterChain = trimSilence
    ? "highpass=f=85,lowpass=f=7600,afftdn=nr=12:nf=-25:tn=1,silenceremove=stop_periods=-1:stop_duration=1.5:stop_threshold=-42dB,dynaudnorm=f=150:g=15:p=0.9"
    : "highpass=f=85,lowpass=f=7600,afftdn=nr=12:nf=-25:tn=1,dynaudnorm=f=150:g=15:p=0.9";

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "naume-audio-"));
  const safeExt = ext || path.extname(filename).replace(".", "") || "m4a";
  const inFile = path.join(dir, `raw.${safeExt}`);
  const outFlac = path.join(dir, "enhanced.flac");

  try {
    await fs.writeFile(inFile, buffer);
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-threads",
        "1",
        "-i",
        inFile,
        "-vn",
        "-sn",
        "-dn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-af",
        filterChain,
        "-c:a",
        "flac",
        "-compression_level",
        "5",
        outFlac,
      ],
      { timeout: 60_000, maxBuffer: 1024 * 1024 }
    );

    const flacBuf = await fs.readFile(outFlac);
    if (flacBuf.length < 256) return rawFallback();

    const meta = await parseFile(outFlac, { duration: true }).catch(() => null);
    const flacDurSec = Number(meta?.format?.duration || durationSec || 0);
    const stem = path.parse(safeRawName).name || "call";

    if (flacBuf.length <= maxProviderBytes) {
      return {
        chunks: [
          {
            index: 0,
            offsetSec: 0,
            durationSec: flacDurSec,
            buffer: flacBuf,
            filename: `${stem}.flac`,
            mimeType: "audio/flac",
            ext: "flac",
          },
        ],
        enhanced: true,
        chunked: false,
        ext: "flac",
        preparedDurationSec: flacDurSec,
      };
    }

    // Long recording exceeding provider max upload size -> split into overlapping mono 16kHz FLAC segments
    const effectiveDur = flacDurSec > 0 ? flacDurSec : Math.ceil(flacBuf.length / 22_000);
    let stepSpan = Math.max(60, Math.min(chunkDurationSec, Math.floor((effectiveDur * maxProviderBytes * 0.8) / flacBuf.length)));
    const safeOverlap = Math.min(overlapSec, Math.floor(stepSpan / 4));
    const stepAdvance = Math.max(30, stepSpan - safeOverlap);

    const chunks = [];
    let offset = 0;
    let idx = 0;
    while (offset < effectiveDur) {
      const segDur = Math.min(stepSpan, effectiveDur - offset);
      if (segDur < 0.5 && idx > 0) break;
      const chunkPath = path.join(dir, `chunk-${idx}.flac`);
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-threads",
          "1",
          "-ss",
          offset.toFixed(2),
          "-t",
          segDur.toFixed(2),
          "-i",
          outFlac,
          "-c:a",
          "flac",
          "-compression_level",
          "5",
          chunkPath,
        ],
        { timeout: 30_000, maxBuffer: 512 * 1024 }
      );
      const cBuf = await fs.readFile(chunkPath);
      if (cBuf.length >= 256) {
        chunks.push({
          index: idx,
          offsetSec: Math.round(offset * 100) / 100,
          durationSec: Math.round(segDur * 100) / 100,
          buffer: cBuf,
          filename: `${stem}-part${idx + 1}.flac`,
          mimeType: "audio/flac",
          ext: "flac",
        });
      }
      if (offset + segDur >= effectiveDur) break;
      offset += stepAdvance;
      idx++;
    }

    if (chunks.length) {
      return {
        chunks,
        enhanced: true,
        chunked: chunks.length > 1,
        ext: "flac",
        preparedDurationSec: effectiveDur,
      };
    }
  } catch {
    // Safe fallback to original raw audio when ffmpeg preprocessing fails.
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }

  return rawFallback();
}

/** Backwards-compatible single-buffer helper preserved for existing imports. */
export async function enhanceCallAudio(buffer, opts = {}) {
  const prep = await prepareAudioForTranscription(buffer, opts);
  const first = prep.chunks[0];
  return {
    buffer: first.buffer,
    filename: first.filename,
    mimeType: first.mimeType,
    enhanced: prep.enhanced,
  };
}

function normWord(w) {
  return String(w || "")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, "")
    .trim();
}

/**
 * Trim overlapping boundary words between two consecutive audio chunk transcripts
 * using longest suffix-prefix token match over up to 12 tokens.
 */
function dedupeOverlapPrefix(prevText, nextText) {
  const aWords = String(prevText || "").trim().split(/\s+/).filter(Boolean);
  const bWords = String(nextText || "").trim().split(/\s+/).filter(Boolean);
  if (!aWords.length || !bWords.length) return String(nextText || "").trim();

  const maxCheck = Math.min(12, aWords.length, bWords.length);
  for (let len = maxCheck; len >= 2; len--) {
    let matches = 0;
    for (let i = 0; i < len; i++) {
      const aw = normWord(aWords[aWords.length - len + i]);
      const bw = normWord(bWords[i]);
      if (aw && aw === bw) matches++;
    }
    if (matches === len) {
      return bWords.slice(len).join(" ").trim();
    }
  }
  return bWords.join(" ").trim();
}

/** Merge ordered chunk transcription outputs: offset timestamps and deduplicate overlap windows. */
export function mergeChunkTranscripts(chunkResults = []) {
  if (!Array.isArray(chunkResults) || !chunkResults.length) {
    return {
      text: "",
      segments: [],
      turns: [],
      isoLanguage: "",
      tokens: { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 },
    };
  }
  if (chunkResults.length === 1) {
    const r = chunkResults[0];
    return {
      text: String(r.text || "").trim(),
      segments: r.segments || [],
      turns: r.turns || [],
      isoLanguage: r.isoLanguage || "",
      tokens: r.tokens || { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 },
    };
  }

  let mergedText = "";
  const allSegments = [];
  const allTurns = [];
  const langWeights = new Map();
  const tokens = { promptTokens: 0, outputTokens: 0, thoughtsTokens: 0, totalTokens: 0 };

  for (const item of chunkResults) {
    const offset = Number(item.offsetSec || 0);
    const trimmed = mergedText ? dedupeOverlapPrefix(mergedText, item.text || "") : String(item.text || "").trim();
    if (trimmed) mergedText = mergedText ? `${mergedText} ${trimmed}` : trimmed;

    if (item.isoLanguage && item.isoLanguage !== "unknown") {
      langWeights.set(item.isoLanguage, (langWeights.get(item.isoLanguage) || 0) + (item.text?.length || 1));
    }

    for (const seg of item.segments || []) {
      const start_sec = Math.round((Number(seg.start_sec || 0) + offset) * 100) / 100;
      const end_sec = Math.round((Number(seg.end_sec || 0) + offset) * 100) / 100;
      if (allSegments.length && start_sec < allSegments[allSegments.length - 1].end_sec - 0.5) continue;
      allSegments.push({ ...seg, start_sec, end_sec });
    }
    for (const turn of item.turns || []) {
      allTurns.push({
        ...turn,
        start_sec: turn.start_sec != null ? Math.round((Number(turn.start_sec) + offset) * 100) / 100 : undefined,
        end_sec: turn.end_sec != null ? Math.round((Number(turn.end_sec) + offset) * 100) / 100 : undefined,
      });
    }

    if (item.tokens) {
      tokens.promptTokens += Number(item.tokens.promptTokens || 0);
      tokens.outputTokens += Number(item.tokens.outputTokens || 0);
      tokens.thoughtsTokens += Number(item.tokens.thoughtsTokens || 0);
      tokens.totalTokens += Number(item.tokens.totalTokens || 0);
    }
  }

  let bestLang = "";
  let bestWeight = -1;
  for (const [k, w] of langWeights.entries()) {
    if (w > bestWeight) {
      bestLang = k;
      bestWeight = w;
    }
  }

  return {
    text: mergedText.trim(),
    segments: allSegments,
    turns: allTurns,
    isoLanguage: bestLang,
    tokens,
  };
}
