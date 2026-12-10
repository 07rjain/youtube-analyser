import fs from "node:fs/promises";
import path from "node:path";
import type { GeminiModelId, TranscriptResponse } from "@/types/transcript";

const CACHE_DIR = path.join(process.cwd(), ".cache", "transcripts");
const memoryCache = new Map<string, TranscriptResponse>();

function cacheKey(videoId: string, model: GeminiModelId): string {
  return `v2_${videoId}_${model.replace(/[^a-zA-Z0-9._-]/g, "")}`;
}

export async function getCachedTranscript(
  videoId: string,
  model: GeminiModelId
): Promise<TranscriptResponse | null> {
  const key = cacheKey(videoId, model);
  const inMem = memoryCache.get(key);
  if (inMem) {
    return { ...inMem, cached: true };
  }

  try {
    const raw = await fs.readFile(path.join(CACHE_DIR, `${key}.json`), "utf8");
    const parsed = JSON.parse(raw) as TranscriptResponse;
    memoryCache.set(key, parsed);
    return { ...parsed, cached: true };
  } catch {
    return null;
  }
}

export async function setCachedTranscript(
  videoId: string,
  model: GeminiModelId,
  data: TranscriptResponse
): Promise<void> {
  const key = cacheKey(videoId, model);
  const toStore: TranscriptResponse = { ...data, cached: false };
  memoryCache.set(key, toStore);

  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(
      path.join(CACHE_DIR, `${key}.json`),
      JSON.stringify(toStore),
      "utf8"
    );
  } catch {
    // Non-fatal if filesystem is read-only
  }
}
