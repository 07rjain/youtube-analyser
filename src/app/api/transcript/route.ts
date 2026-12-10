import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCachedTranscript, setCachedTranscript } from "@/lib/cache";
import { getDemoTranscript } from "@/lib/demo";
import { transcribeYouTubeWithGemini } from "@/lib/gemini";
import { DEFAULT_MODEL_ID, isValidGeminiModelId } from "@/lib/models";
import { extractVideoId } from "@/lib/youtube";
import type { TranscriptRequestBody } from "@/types/transcript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  const requestId = crypto.randomUUID().slice(0, 8);

  let body: TranscriptRequestBody;
  try {
    body = (await request.json()) as TranscriptRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  if (body.demo) {
    return NextResponse.json(getDemoTranscript());
  }

  const videoId = extractVideoId(body.url || "");
  if (!videoId) {
    return NextResponse.json(
      {
        error:
          "Please enter a valid YouTube URL (e.g. youtube.com/watch?v=... or youtu.be/...) or 11-character video ID.",
      },
      { status: 400 }
    );
  }

  const model = isValidGeminiModelId(body.model)
    ? body.model.trim()
    : DEFAULT_MODEL_ID;

  const apiKey =
    body.geminiApiKey?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim();

  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Add your Gemini API key in Settings (or set GEMINI_API_KEY in .env.local) to transcribe YouTube videos.",
        code: "MISSING_API_KEY",
      },
      { status: 400 }
    );
  }

  if (!body.forceRefresh) {
    const cached = await getCachedTranscript(videoId, model);
    if (cached) {
      return NextResponse.json(cached);
    }
  }

  try {
    const transcript = await transcribeYouTubeWithGemini(videoId, model, apiKey);
    await setCachedTranscript(videoId, model, transcript);
    return NextResponse.json(transcript);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to transcribe video.";
    console.error(
      `[transcript][${requestId}] model=${model} videoId=${videoId} error=${message}`
    );
    return NextResponse.json(
      { error: message, requestId },
      { status: 500 }
    );
  }
}
