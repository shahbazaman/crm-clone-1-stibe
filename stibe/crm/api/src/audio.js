import { execFile } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import { parseBuffer, parseFile } from "music-metadata";

const execFileAsync = promisify(execFile);

const CONTAINER_MIMES = {
  wav: "audio/wav",
  aiff: "audio/aiff",
  ogg: "audio/ogg",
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

  // RIFF....WAVE
  if (head.length >= 12 && head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WAVE") {
    return { ext: "wav", mimeType: CONTAINER_MIMES.wav };
  }
  // FORM....AIFF / FORM....AIFC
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

  // Skip leading 0x00 padding bytes, then check ID3 or MPEG/ADTS sync word.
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

/** Stage 0: Size limit, magic-byte sniffing, music-metadata duration parse, and max duration guard. */
export async function validateIngestAudio(buffer, { maxUploadMb, maxDurationMin, hintedDurationSec = 0 } = {}) {
  const maxMb = Number(maxUploadMb ?? process.env.MAX_UPLOAD_MB ?? 500);
  const maxMin = Number(maxDurationMin ?? process.env.MAX_DURATION_MIN ?? 240);

  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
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
      throw Object.assign(new Error("Unsupported or unrecognized audio file format"), {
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
    ext: sniffed.ext,
    mimeType: sniffed.mimeType,
    durationSec: durationSec > 0 ? Math.round(durationSec * 100) / 100 : 0,
    bytes: buffer.length,
  };
}

/**
 * Stage 1: Zero-cost local single-threaded FFmpeg preprocessing into normalized 16 kHz mono FLAC.
 * Safely falls back to raw buffer if disabled, missing, timed out (>45s), fails, or < 256 bytes.
 */
export async function enhanceCallAudio(buffer, { filename = "call.m4a", mimeType = "audio/mp4", ext = "m4a" } = {}) {
  const denoiseEnabled = process.env.AUDIO_DENOISE_ENABLED !== "false";
  const trimSilence = process.env.AUDIO_TRIM_SILENCE !== "false";

  if (!denoiseEnabled || !Buffer.isBuffer(buffer) || buffer.length < 256) {
    return { buffer, filename, mimeType, enhanced: false };
  }
  if (!(await hasFfmpeg())) {
    return { buffer, filename, mimeType, enhanced: false };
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
      { timeout: 45_000, maxBuffer: 1024 * 1024 }
    );
    const flacBuf = await fs.readFile(outFlac);
    if (flacBuf.length >= 256) {
      return {
        buffer: flacBuf,
        filename: `${path.parse(filename).name || "call"}.flac`,
        mimeType: "audio/flac",
        enhanced: true,
      };
    }
  } catch {
    // Safe fallback to original raw audio.
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }

  return { buffer, filename, mimeType, enhanced: false };
}
