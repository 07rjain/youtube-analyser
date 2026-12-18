import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

type JsonObject = Record<string, unknown>;
type ApiOperation = "transcript" | "chat" | "models" | "download";

const REQUEST_LIMITS = {
  transcript: { count: 8, windowMs: 10 * 60_000 },
  chat: { count: 40, windowMs: 5 * 60_000 },
  models: { count: 20, windowMs: 5 * 60_000 },
  download: { count: 12, windowMs: 5 * 60_000 },
} satisfies Record<ApiOperation, { count: number; windowMs: number }>;

const rateWindows = new Map<string, { count: number; expiresAt: number }>();
const MAX_RATE_WINDOWS = 2_048;

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readJsonObject(
  request: Request,
  maxBytes: number,
  allowEmpty = false
): Promise<JsonObject | NextResponse> {
  const declaredBytes = request.headers.get("content-length");
  const tooLarge = () => NextResponse.json({ error: "This request is too large." }, { status: 413 });

  if (declaredBytes && Number(declaredBytes) > maxBytes) return tooLarge();
  if (allowEmpty && !request.body) return {};

  const reader = request.body?.getReader();
  if (reader) {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0;
    let json = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          void reader.cancel().catch(() => undefined);
          return tooLarge();
        }
        json += decoder.decode(value, { stream: true });
      }
      json += decoder.decode();
      if (allowEmpty && !json.trim()) return {};
      const parsed: unknown = JSON.parse(json);
      if (isJsonObject(parsed)) return parsed;
    } catch {
      void reader.cancel().catch(() => undefined);
    } finally {
      reader.releaseLock();
    }
  }

  return NextResponse.json({ error: "Expected a JSON object." }, { status: 400 });
}

export function localGeminiKey(): string {
  if (process.env.VERCEL === "1") return "";
  return process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || "";
}

export function requestGeminiKey(value: unknown): string | NextResponse {
  if (value !== undefined && (typeof value !== "string" || value.length > 512)) {
    return NextResponse.json({ error: "Invalid API key format." }, { status: 400 });
  }
  return (typeof value === "string" ? value.trim() : "") || localGeminiKey();
}

export function missingGeminiKey() {
  return NextResponse.json(
    { error: "Add your Gemini API key in Settings to use this feature.", code: "MISSING_API_KEY" },
    { status: 400 }
  );
}

export function limitRequests(request: Request, operation: ApiOperation): NextResponse | null {
  const now = Date.now();
  const { count, windowMs } = REQUEST_LIMITS[operation];

  // Vercel supplies this network identifier. Use one local bucket for self-hosted runtimes.
  const source = process.env.VERCEL === "1"
    ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
    : null;
  const bucket = createHash("sha256").update(source || "local").digest("hex");
  const key = `${operation}:${bucket}`;
  const current = rateWindows.get(key);

  if (current && current.expiresAt > now) {
    if (current.count < count) {
      current.count++;
      return null;
    }
    return limited(Math.ceil((current.expiresAt - now) / 1000));
  }

  for (const [id, entry] of rateWindows) {
    if (entry.expiresAt <= now) rateWindows.delete(id);
  }
  if (rateWindows.size >= MAX_RATE_WINDOWS) return limited(60);

  rateWindows.set(key, { count: 1, expiresAt: now + windowMs });
  return null;
}

function limited(seconds: number) {
  return NextResponse.json(
    { error: "Too many requests. Wait a moment and try again.", code: "RATE_LIMITED" },
    { status: 429, headers: { "Retry-After": String(seconds) } }
  );
}
