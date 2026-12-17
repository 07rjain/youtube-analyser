import type { GeminiModelId, TranscriptResponse } from "@/types/transcript";

const TTL_MS = 60 * 60_000;
const MAX_ENTRIES = 24;
const MAX_BYTES = 16 * 1024 * 1024;

const cache = new Map<string, { data: TranscriptResponse; bytes: number; expiresAt: number }>();
let bytesInCache = 0;

function cacheKey(videoId: string, model: GeminiModelId): string {
  return JSON.stringify([videoId, model]);
}

function removeEntry(key: string) {
  const entry = cache.get(key);
  if (!entry) return;
  bytesInCache -= entry.bytes;
  cache.delete(key);
}

export function getCachedTranscript(
  videoId: string,
  model: GeminiModelId
): TranscriptResponse | null {
  const key = cacheKey(videoId, model);
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    removeEntry(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return { ...entry.data, cached: true };
}

export function setCachedTranscript(
  videoId: string,
  model: GeminiModelId,
  data: TranscriptResponse
): void {
  const key = cacheKey(videoId, model);
  const now = Date.now();
  const bytes = Buffer.byteLength(JSON.stringify(data));

  removeEntry(key);
  if (bytes > MAX_BYTES) return;
  for (const [id, entry] of cache) {
    if (entry.expiresAt <= now) removeEntry(id);
  }
  while (cache.size >= MAX_ENTRIES || bytesInCache + bytes > MAX_BYTES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    removeEntry(oldest);
  }

  cache.set(key, { data, bytes, expiresAt: now + TTL_MS });
  bytesInCache += bytes;
}
