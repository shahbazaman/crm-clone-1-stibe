import { execFile } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import crypto from "crypto";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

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

function extFromMeta(filename = "", mimeType = "") {
  const ext = path.extname(String(filename || "")).toLowerCase();
  if (ext && /^\.[a-z0-9]{2,5}$/.test(ext)) return ext;
  const m = String(mimeType || "").toLowerCase();
  if (m.includes("wav")) return ".wav";
  if (m.includes("ogg") || m.includes("opus")) return ".ogg";
  if (m.includes("mpeg") || m.includes("mp3")) return ".mp3";
  if (m.includes("aac")) return ".aac";
  return ".m4a";
}

/**
 * Clean call audio before speech-to-text:
 * - Bandpass telephone speech range (85 Hz - 7.6 kHz) to remove fan/road rumble and hiss
 * - Adaptive FFT denoising (afftdn) for steady background noise
 * - Dynamic frame normalization (dynaudnorm) to boost quiet remote speakers on speakerphone/earpiece
 * - Broadcast loudness normalization (loudnorm -16 LUFS)
 * - Resample to 16 kHz mono WAV (falls back to 64k MP3 if WAV > 20 MB, or raw buffer if ffmpeg unavailable)
 */
export async function enhanceCallAudio(buffer, { filename = "call.m4a", mimeType = "audio/mp4" } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 256) {
    return { buffer, filename, mimeType, enhanced: false };
  }
  if (!(await hasFfmpeg())) {
    return { buffer, filename, mimeType, enhanced: false };
  }

  const token = crypto.randomBytes(8).toString("hex");
  const dir = os.tmpdir();
  const inFile = path.join(dir, `naume-stt-in-${token}${extFromMeta(filename, mimeType)}`);
  const wavFile = path.join(dir, `naume-stt-out-${token}.wav`);
  const mp3File = path.join(dir, `naume-stt-out-${token}.mp3`);

  // Keep timestamps intact (no silence removal) so transcript turns stay synchronized with AudioPlayer.
  const filterChain =
    "highpass=f=85,lowpass=f=7600,afftdn=nr=14:nf=-25:tn=1,dynaudnorm=f=150:g=15:p=0.92:m=16,loudnorm=I=-16:TP=-1.5:LRA=11";

  try {
    await fs.writeFile(inFile, buffer);
    await execFileAsync(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-i", inFile, "-vn", "-ac", "1", "-ar", "16000", "-af", filterChain, "-c:a", "pcm_s16le", "-f", "wav", wavFile],
      { timeout: 45_000, maxBuffer: 1024 * 1024 }
    );
    const wavBuf = await fs.readFile(wavFile);
    if (wavBuf.length > 1024 && wavBuf.length <= 20 * 1024 * 1024) {
      return {
        buffer: wavBuf,
        filename: `${path.parse(filename).name || "call"}.wav`,
        mimeType: "audio/wav",
        enhanced: true,
      };
    }
    if (wavBuf.length > 20 * 1024 * 1024) {
      await execFileAsync(
        "ffmpeg",
        ["-y", "-loglevel", "error", "-i", wavFile, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "64k", mp3File],
        { timeout: 45_000, maxBuffer: 1024 * 1024 }
      );
      const mp3Buf = await fs.readFile(mp3File);
      if (mp3Buf.length > 512) {
        return {
          buffer: mp3Buf,
          filename: `${path.parse(filename).name || "call"}.mp3`,
          mimeType: "audio/mpeg",
          enhanced: true,
        };
      }
    }
  } catch {
    // Fall back safely to original audio if ffmpeg cannot decode an exotic container.
  } finally {
    await Promise.all([
      fs.unlink(inFile).catch(() => {}),
      fs.unlink(wavFile).catch(() => {}),
      fs.unlink(mp3File).catch(() => {}),
    ]);
  }
  return { buffer, filename, mimeType, enhanced: false };
}
