import crypto from "crypto";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const detectRegion = (endpoint, explicit) => {
  const m = String(endpoint || "").match(/\.([a-z]{2}-[a-z]+-\d+)\.aws\.neon\.tech/i);
  if (m && (!explicit || explicit === "auto")) return m[1].toLowerCase();
  return explicit || "auto";
};

const cfg = () => {
  const endpoint = process.env.R2_ENDPOINT || process.env.AWS_ENDPOINT_URL_S3 || "";
  const explicitRegion = process.env.R2_REGION || process.env.AWS_REGION || "";
  return {
    endpoint,
    accessKeyId: process.env.R2_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "",
    bucket:
      process.env.R2_BUCKET ||
      process.env.NEON_STORAGE_BUCKET ||
      (process.env.AWS_ENDPOINT_URL_S3 && !process.env.R2_ENDPOINT ? "uploads" : "stibe-recordings"),
    region: detectRegion(endpoint, explicitRegion),
    publicUrl: (process.env.R2_PUBLIC_URL || "").replace(/\/$/, ""),
  };
};

let s3 = null;
let s3Key = "";

export function isR2Configured() {
  const c = cfg();
  return Boolean(c.endpoint && c.accessKeyId && c.secretAccessKey && c.bucket);
}

export function getS3Client() {
  const c = cfg();
  if (!isR2Configured()) return null;
  const cacheKey = `${c.endpoint}|${c.region}|${c.accessKeyId}|${c.bucket}`;
  if (!s3 || s3Key !== cacheKey) {
    s3Key = cacheKey;
    s3 = new S3Client({
      region: c.region,
      endpoint: c.endpoint,
      forcePathStyle: true, // required by Neon Object Storage; also works with Cloudflare R2
      // Disable AWS SDK v3 default flexible CRC32 checksums on presigned PUT URLs,
      // which otherwise append x-amz-checksum-crc32=AAAAAA== and reject real browser/Android PUT uploads.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: {
        accessKeyId: c.accessKeyId,
        secretAccessKey: c.secretAccessKey,
      },
    });
  }
  return s3;
}

export function buildRecordingKey(tenantId, filename = "call.m4a") {
  const safeExt = String(filename).replace(/[^a-zA-Z0-9._-]/g, "_").slice(-32) || "call.m4a";
  const datePart = new Date().toISOString().slice(0, 10);
  return `tenants/${tenantId}/calls/${datePart}/${crypto.randomUUID()}-${safeExt}`;
}

export function buildMediaKey(tenantId, folder = "media", filename = "file.bin") {
  const safeExt = String(filename).replace(/[^a-zA-Z0-9._-]/g, "_").slice(-48) || "file.bin";
  const datePart = new Date().toISOString().slice(0, 10);
  return `tenants/${tenantId}/${folder}/${datePart}/${crypto.randomUUID()}-${safeExt}`;
}

export async function createDownloadPresignedUrl({ key, expiresIn = 604800 }) {
  const client = getS3Client();
  const c = cfg();
  if (!client || !key) return null;
  if (c.publicUrl) return `${c.publicUrl}/${key}`;
  const cmd = new GetObjectCommand({ Bucket: c.bucket, Key: key });
  return await getSignedUrl(client, cmd, { expiresIn: Math.min(604800, Math.max(60, Number(expiresIn) || 604800)) });
}

export async function uploadObjectBuffer({ tenantId, folder = "media", filename = "file.bin", contentType = "application/octet-stream", buffer }) {
  const client = getS3Client();
  const c = cfg();
  if (!client) return null;
  const key = buildMediaKey(tenantId, folder, filename);
  await client.send(
    new PutObjectCommand({
      Bucket: c.bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    })
  );
  const url = await createDownloadPresignedUrl({ key, expiresIn: 604800 });
  return { key, recording_key: key, url, content_type: contentType, size: buffer.length };
}

export async function createUploadPresignedUrl({ tenantId, filename, contentType = "audio/mp4", expiresIn = 900 }) {
  const client = getS3Client();
  const c = cfg();
  if (!client) return null;
  const recording_key = buildRecordingKey(tenantId, filename);
  const cmd = new PutObjectCommand({
    Bucket: c.bucket,
    Key: recording_key,
    ContentType: contentType,
  });
  const upload_url = await getSignedUrl(client, cmd, { expiresIn });
  const recording_url = c.publicUrl ? `${c.publicUrl}/${recording_key}` : null;
  return { recording_key, upload_url, recording_url, expires_in: expiresIn, content_type: contentType };
}

export async function getR2ObjectStream(recordingKey) {
  const client = getS3Client();
  const c = cfg();
  if (!client || !recordingKey) return null;
  const out = await client.send(new GetObjectCommand({ Bucket: c.bucket, Key: recordingKey }));
  return {
    stream: out.Body,
    contentType: out.ContentType || "audio/mpeg",
    contentLength: out.ContentLength,
  };
}

export async function deleteR2Object(recordingKey) {
  const client = getS3Client();
  const c = cfg();
  if (!client || !recordingKey) return false;
  await client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: recordingKey }));
  return true;
}
