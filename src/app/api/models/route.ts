import { NextResponse } from "next/server";
import { DEFAULT_GEMINI_MODELS, listLiveGeminiModels } from "@/lib/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let bodyKey = "";
  try {
    const body = (await request.json()) as { geminiApiKey?: string };
    bodyKey = body.geminiApiKey?.trim() || "";
  } catch {
    // Allow empty body
  }

  const apiKey =
    bodyKey ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim();

  if (!apiKey) {
    return NextResponse.json({
      models: DEFAULT_GEMINI_MODELS,
      live: false,
    });
  }

  try {
    const models = await listLiveGeminiModels(apiKey);
    return NextResponse.json({ models, live: true });
  } catch {
    return NextResponse.json({
      models: DEFAULT_GEMINI_MODELS,
      live: false,
    });
  }
}
