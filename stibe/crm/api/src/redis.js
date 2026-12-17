import Redis from "ioredis";
import { Queue } from "bullmq";

const REDIS_URL = process.env.REDIS_URL || "";
const localVersions = new Map();
const localCache = new Map();
const MAX_LOCAL_CACHE = 400;
const queues = new Map();

let client = null;
let ready = false;

export function getRedis() {
  if (!REDIS_URL) return null;
  if (!client) {
    client = new Redis(REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy: (times) => Math.min(times * 500, 10_000),
    });
    client.on("ready", () => {
      ready = true;
    });
    client.on("close", () => {
      ready = false;
    });
    client.on("error", () => {
      ready = false;
    });
    client.connect().catch(() => {
      ready = false;
    });
  }
  return client;
}

export function isRedisReady() {
  return Boolean(REDIS_URL && ready && client);
}

async function getTenantCacheVersion(tid) {
  const mem = localVersions.get(tid) || 1;
  const r = getRedis();
  if (!r || !ready) return mem;
  try {
    const v = await r.get(`stibe:tver:${tid}`);
    return v ? Number(v) : mem;
  } catch {
    return mem;
  }
}

function setLocalCache(key, val, ttlSec) {
  if (localCache.size >= MAX_LOCAL_CACHE) {
    const oldest = localCache.keys().next().value;
    if (oldest !== undefined) localCache.delete(oldest);
  }
  localCache.set(key, { value: val, expiresAt: Date.now() + ttlSec * 1000 });
}

export async function invalidateTenantCache(tid) {
  if (!tid) return;
  localVersions.set(tid, (localVersions.get(tid) || 1) + 1);
  const prefix = `${tid}:`;
  for (const k of localCache.keys()) {
    if (k.startsWith(prefix)) localCache.delete(k);
  }
  const r = getRedis();
  if (!r || !ready) return;
  try {
    await r.incr(`stibe:tver:${tid}`);
  } catch {
    // ignore transient Redis failure
  }
}

export async function cacheWrap(tid, suffix, ttlSec, loader, bypass = false) {
  if (bypass || !tid) return loader();
  const ver = await getTenantCacheVersion(tid);
  const memKey = `${tid}:v${ver}:${suffix}`;
  const r = getRedis();
  if (!r || !ready) {
    const hit = localCache.get(memKey);
    if (hit && hit.expiresAt > Date.now()) {
      localCache.delete(memKey);
      localCache.set(memKey, hit);
      return hit.value;
    }
    if (hit) localCache.delete(memKey);
    const val = await loader();
    setLocalCache(memKey, val, ttlSec);
    return val;
  }
  try {
    const key = `stibe:cache:${memKey}`;
    const hit = await r.get(key);
    if (hit !== null) return JSON.parse(hit);
    const val = await loader();
    await r.set(key, JSON.stringify(val), "EX", ttlSec);
    return val;
  } catch {
    return loader();
  }
}

export function getQueue(name) {
  if (!REDIS_URL) return null;
  if (!queues.has(name)) {
    queues.set(name, new Queue(name, { connection: { url: REDIS_URL } }));
  }
  return queues.get(name);
}

export async function enqueueJob(queueName, jobName, data, opts = {}) {
  const r = getRedis();
  if (!r || !ready) return false;
  try {
    const q = getQueue(queueName);
    await q.add(jobName, data, { removeOnComplete: 500, removeOnFail: 200, ...opts });
    return true;
  } catch {
    return false;
  }
}
