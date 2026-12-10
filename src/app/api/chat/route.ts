import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { DEFAULT_MODEL_ID, isValidGeminiModelId } from "@/lib/models";
import { runVideoChatWithGemini } from "@/lib/video-chat";
import type { ChatRequestBody } from "@/types/transcript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function POST(request: Request) {
  const requestId = crypto.randomUUID().slice(0, 8);

  let body: ChatRequestBody;
  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  if (!body.message?.trim()) {
    return NextResponse.json(
      { error: "Please enter a question to ask." },
      { status: 400 }
    );
  }

  if (!body.videoId || !Array.isArray(body.turns)) {
    return NextResponse.json(
      { error: "Video context and transcript are required." },
      { status: 400 }
    );
  }

  const apiKey =
    body.geminiApiKey?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim();

  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Add your Gemini API key in Settings (or set GEMINI_API_KEY in .env.local) to chat with this video.",
        code: "MISSING_API_KEY",
      },
      { status: 400 }
    );
  }

  const model = isValidGeminiModelId(body.model)
    ? body.model.trim()
    : DEFAULT_MODEL_ID;

  try {
    const result = await runVideoChatWithGemini(body, model, apiKey);
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to answer question.";
    console.error(
      `[chat][${requestId}] model=${model} videoId=${body.videoId} error=${message}`
    );
    return NextResponse.json(
      { error: message, requestId },
      { status: 500 }
    );
  }
}
