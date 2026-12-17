import { NextResponse } from "next/server";
import { limitGeminiRequests, readJsonObject, requestGeminiKey } from "@/lib/api-request";
import { DEFAULT_GEMINI_MODELS, listLiveGeminiModels } from "@/lib/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJsonObject(request, 4_096, true);
  if (body instanceof NextResponse) return body;
  const apiKey = requestGeminiKey(body.geminiApiKey);
  if (apiKey instanceof NextResponse) return apiKey;

  const fallback = () => NextResponse.json({ models: DEFAULT_GEMINI_MODELS, live: false });
  if (!apiKey) return fallback();

  const limited = limitGeminiRequests(request, "models");
  if (limited) return limited;

  try {
    const models = await listLiveGeminiModels(apiKey);
    return NextResponse.json({ models, live: true });
  } catch {
    return fallback();
  }
}
