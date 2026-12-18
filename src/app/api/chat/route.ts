import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isJsonObject, limitRequests, missingGeminiKey, readJsonObject, requestGeminiKey } from "@/lib/api-request";
import { geminiErrorResponse, isGeminiFileName } from "@/lib/gemini";
import { DEFAULT_MODEL_ID, isValidGeminiModelId } from "@/lib/models";
import { runVideoChatWithGemini } from "@/lib/video-chat";
import type { ChatRequestBody } from "@/types/transcript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isTimedText(value: unknown, textField: "text" | "summary"): boolean {
  return isJsonObject(value) &&
    isTime(value.start) &&
    isTime(value.end) &&
    value.end >= value.start &&
    typeof value[textField] === "string";
}

function isChatRequest(body: unknown): body is ChatRequestBody {
  if (!isJsonObject(body)) return false;
  return typeof body.message === "string" && body.message.trim().length > 0 && body.message.length <= 8_000 &&
    typeof body.videoId === "string" &&
    (body.geminiFileName === undefined
      ? /^[a-zA-Z0-9_-]{11}$/.test(body.videoId) || (body.isDemo === true && body.videoId === "demo-conversation")
      : isGeminiFileName(body.geminiFileName) && body.videoId === body.geminiFileName && body.isDemo !== true) &&
    typeof body.title === "string" && typeof body.channel === "string" &&
    isTime(body.duration) && isTime(body.currentTime) && typeof body.isPlaying === "boolean" &&
    Array.isArray(body.turns) && body.turns.length <= 24_000 &&
    body.turns.every((turn) => isTimedText(turn, "text") && typeof turn.speaker === "string") &&
    Array.isArray(body.history) && body.history.length <= 16 &&
    body.history.every((item) =>
      isJsonObject(item) && typeof item.content === "string" && (item.role === "user" || item.role === "assistant")
    ) &&
    (body.sponsoredSegments === undefined || (
      Array.isArray(body.sponsoredSegments) && body.sponsoredSegments.length <= 500 &&
      body.sponsoredSegments.every((segment) => isTimedText(segment, "summary") &&
        typeof segment.category === "string" && (segment.brand === undefined || typeof segment.brand === "string"))
    ));
}

export async function POST(request: Request) {
  const body = await readJsonObject(request, 2 * 1024 * 1024);
  if (body instanceof NextResponse) return body;

  if (!isChatRequest(body)) {
    return NextResponse.json(
      { error: "Send a question up to 8,000 characters with valid video and transcript context." },
      { status: 400 }
    );
  }

  const apiKey = requestGeminiKey(body.geminiApiKey);
  if (apiKey instanceof NextResponse) return apiKey;
  if (!apiKey) return missingGeminiKey();

  const limited = limitRequests(request, "chat");
  if (limited) return limited;

  const model = isValidGeminiModelId(body.model) ? body.model.trim() : DEFAULT_MODEL_ID;
  const requestId = randomUUID().slice(0, 8);
  try {
    const answer = await runVideoChatWithGemini(body, model, apiKey);
    return NextResponse.json(answer);
  } catch (error) {
    const { message, code, status } = geminiErrorResponse(error, "Could not answer this question.");
    console.error(`[chat][${requestId}] ${code}`);
    return NextResponse.json({ error: message, code, requestId }, { status });
  }
}
