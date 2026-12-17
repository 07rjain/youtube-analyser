import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { limitGeminiRequests, missingGeminiKey, readJsonObject, requestGeminiKey } from "@/lib/api-request";
import { getCachedTranscript, setCachedTranscript } from "@/lib/cache";
import { getDemoTranscript } from "@/lib/demo";
import { geminiErrorResponse, transcribeYouTubeWithGemini } from "@/lib/gemini";
import { DEFAULT_MODEL_ID, isValidGeminiModelId } from "@/lib/models";
import { extractVideoId } from "@/lib/youtube";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  const body = await readJsonObject(request, 8_192);
  if (body instanceof NextResponse) return body;

  if (body.demo === true) return NextResponse.json(getDemoTranscript());

  const videoId = typeof body.url === "string" ? extractVideoId(body.url) : null;
  if (!videoId) {
    return NextResponse.json({ error: "Enter a valid public YouTube link or video ID." }, { status: 400 });
  }

  const model = isValidGeminiModelId(body.model) ? body.model.trim() : DEFAULT_MODEL_ID;
  const apiKey = requestGeminiKey(body.geminiApiKey);
  if (apiKey instanceof NextResponse) return apiKey;
  if (!apiKey) return missingGeminiKey();

  if (body.forceRefresh !== true) {
    const cached = getCachedTranscript(videoId, model);
    if (cached) return NextResponse.json(cached);
  }
  const limited = limitGeminiRequests(request, "transcript");
  if (limited) return limited;

  const requestId = randomUUID().slice(0, 8);
  try {
    const transcript = await transcribeYouTubeWithGemini(videoId, model, apiKey);
    setCachedTranscript(videoId, model, transcript);
    return NextResponse.json(transcript);
  } catch (error) {
    const { message, code, status } = geminiErrorResponse(error, "Could not transcribe this video.");
    console.error(`[transcript][${requestId}] ${code}`);
    return NextResponse.json({ error: message, code, requestId }, { status });
  }
}
