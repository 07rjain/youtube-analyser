import { NextResponse } from "next/server";
import { DEFAULT_MODEL_ID } from "@/lib/models";
import type { ApiStatusResponse } from "@/types/transcript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const status: ApiStatusResponse = {
    hasEnvGeminiKey: Boolean(
      process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim()
    ),
    defaultModel: DEFAULT_MODEL_ID,
  };
  return NextResponse.json(status);
}
