import type { GeminiModelOption } from "@/types/transcript";

export const DEFAULT_MODEL_ID = "gemini-4-hydrogen";
export const GEMINI_HELIUM_MODEL_ID = "gemini-helium";

export const DEFAULT_GEMINI_MODELS: GeminiModelOption[] = [
  {
    id: GEMINI_HELIUM_MODEL_ID,
    label: "Gemini Helium",
    shortLabel: "Helium",
  },
  {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
    shortLabel: "4 Hydrogen",
    description: "Fast, cost-efficient Gemini 4 multimodal model",
  },
  {
    id: "gemini-4-neon",
    label: "Gemini 4 Neon",
    shortLabel: "4 Neon",
    description: "Frontier intelligence with fast execution",
  },
  {
    id: "gemini-4-carbon",
    label: "Gemini 4 Carbon",
    shortLabel: "4 Carbon",
    description: "Heavy-duty frontier reasoning for complex conversations",
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    shortLabel: "3.8 Flash",
    description: "High-speed multimodal Flash model",
  },
];

const MODEL_ID_REGEX = /^gemini-[a-zA-Z0-9._-]{1,72}$/;

export function isValidGeminiModelId(id: unknown): id is string {
  return typeof id === "string" && MODEL_ID_REGEX.test(id.trim());
}
