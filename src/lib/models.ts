import { GoogleGenAI } from "@google/genai";
import type { GeminiModelOption } from "@/types/transcript";
import {
  DEFAULT_GEMINI_MODELS,
  DEFAULT_MODEL_ID,
  GEMINI_HELIUM_MODEL_ID,
  isValidGeminiModelId,
} from "./model-presets";

export { DEFAULT_GEMINI_MODELS, DEFAULT_MODEL_ID, isValidGeminiModelId };

const EXCLUDED_MODEL_PATTERNS = [
  /image/i,
  /tts/i,
  /embedding/i,
  /native-audio/i,
  /live/i,
  /robotics/i,
  /computer-use/i,
  /deep-research/i,
  /aqa/i,
  /bisociat/i,
  /gemini-1\./i,
  /gemini-2\.0/i,
  /gemini-pro-vision/i,
  /-001$/i,
  /-002$/i,
];

function extractModelVersionScore(id: string): number {
  // Helium is the successor to Gemini 4 Hydrogen and has an unversioned API ID.
  if (id === GEMINI_HELIUM_MODEL_ID) return 400.06;
  const match = id.match(/^gemini-(\d+)(?:\.(\d+))?/i);
  if (!match) return 0;
  const major = Number(match[1]) || 0;
  const minor = Number(match[2]) || 0;
  let tierBoost = 0;
  if (/hydrogen/i.test(id)) tierBoost = 0.05;
  else if (/neon/i.test(id)) tierBoost = 0.04;
  else if (/carbon/i.test(id)) tierBoost = 0.03;
  else if (/\bflash\b/i.test(id) && !/lite/i.test(id)) tierBoost = 0.03;
  else if (/\bpro\b/i.test(id)) tierBoost = 0.02;
  else if (/lite/i.test(id)) tierBoost = 0.01;
  return major * 100 + minor + tierBoost;
}

function makeShortLabel(id: string, displayName?: string): string {
  const cleaned = (displayName || id)
    .replace(/\s*Preview\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || id;
}

/**
 * Fetches live generateContent-capable Gemini models available for the given API key,
 * sorted newest generation first so the UI always surfaces the latest models.
 */
export async function listLiveGeminiModels(
  apiKey: string
): Promise<GeminiModelOption[]> {
  const ai = new GoogleGenAI({ apiKey });
  const pager = await ai.models.list({ config: { pageSize: 100 } });

  const discovered: GeminiModelOption[] = [];
  const seen = new Set<string>();

  for await (const model of pager) {
    const rawName = model.name || "";
    const id = rawName.replace(/^models\//, "").trim();
    if (!id || seen.has(id) || !isValidGeminiModelId(id)) continue;

    const actions = model.supportedActions || [];
    if (actions.length > 0 && !actions.includes("generateContent")) continue;
    if (EXCLUDED_MODEL_PATTERNS.some((re) => re.test(id))) continue;

    seen.add(id);
    discovered.push({
      id,
      label: model.displayName?.trim() || id,
      shortLabel: makeShortLabel(id, model.displayName),
      description: model.description?.trim(),
    });
  }

  if (discovered.length === 0) {
    return DEFAULT_GEMINI_MODELS;
  }

  discovered.sort((a, b) => {
    const diff = extractModelVersionScore(b.id) - extractModelVersionScore(a.id);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });

  // Prefer keeping top newest models (up to 10) for a clean selector
  return discovered.slice(0, 10);
}
