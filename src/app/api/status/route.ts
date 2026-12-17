import { NextResponse } from "next/server";
import { localGeminiKey } from "@/lib/api-request";
import { DEFAULT_MODEL_ID } from "@/lib/models";
import type { ApiStatusResponse } from "@/types/transcript";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const status: ApiStatusResponse = {
    hasEnvGeminiKey: Boolean(localGeminiKey()),
    defaultModel: DEFAULT_MODEL_ID,
  };
  return NextResponse.json(status);
}
