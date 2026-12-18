import { setTimeout as delay } from "node:timers/promises";
import { GoogleGenAI, FileState, MediaResolution, Type, type FileData, type Schema } from "@google/genai";
import type {
  GeminiModelId,
  SponsoredCategory,
  SponsoredSegment,
  TranscriptMode,
  TranscriptResponse,
  TranscriptTurn,
  TranscriptWord,
} from "@/types/transcript";
import { GEMINI_HELIUM_MODEL_ID } from "./model-presets";
import { buildSpeakerSummaries, fetchVideoMetadata, type VideoMetadata } from "./youtube";
import { PLATFORM_NAMES, type SocialVideo } from "./social-video";
import type { SocialMediaFile } from "./social-download";

interface GeminiSpeakerRaw {
  id: string;
  name: string;
  role?: string;
}

interface GeminiSegmentRaw {
  speakerId: string;
  startTime: string;
  endTime: string;
  text: string;
}

interface GeminiSponsoredRaw {
  startTime: string;
  endTime: string;
  category?: string;
  brand?: string;
  summary?: string;
}

interface GeminiTranscriptPayload {
  language?: string;
  transcriptMode?: string;
  speakers?: GeminiSpeakerRaw[];
  segments?: GeminiSegmentRaw[];
  sponsoredSegments?: GeminiSponsoredRaw[];
}

const TRANSCRIPT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    language: {
      type: Type.STRING,
      description: "Primary spoken or on-screen ISO language code, e.g. 'en'.",
    },
    transcriptMode: {
      type: Type.STRING,
      description:
        "'dialogue' if the video has spoken voice, or 'visual' if the video has no voice / only music / pure visual screencast.",
    },
    speakers: {
      type: Type.ARRAY,
      description:
        "All distinct speakers heard in the video (real names if shown/mentioned, or 'Host'/'Guest'/'Speaker 1'). For silent/no-voice videos, use a single speaker { id: 'visual_scene', name: 'Visual Scene', role: 'On-Screen' }.",
      items: {
        type: Type.OBJECT,
        properties: {
          id: {
            type: Type.STRING,
            description: "Stable speaker ID such as 'speaker_1', 'speaker_2', or 'visual_scene'.",
          },
          name: {
            type: Type.STRING,
            description: "Speaker display name, e.g. 'Sarah' or 'Speaker 1'.",
          },
          role: {
            type: Type.STRING,
            description: "Short role if clear, e.g. 'Host', 'Guest', 'Narrator', 'On-Screen'.",
          },
        },
        required: ["id", "name"],
      },
    },
    segments: {
      type: Type.ARRAY,
      description:
        "Chronological transcript split into tight 2 to 5 second segments for accurate playback sync. For silent/no-voice videos, describe on-screen actions, slides, or code shown.",
      items: {
        type: Type.OBJECT,
        properties: {
          speakerId: {
            type: Type.STRING,
            description: "Matches one of the speaker IDs in speakers.",
          },
          startTime: {
            type: Type.STRING,
            description: "Segment start timestamp in MM:SS.s or HH:MM:SS.s format (e.g. '00:12.4').",
          },
          endTime: {
            type: Type.STRING,
            description: "Segment end timestamp in MM:SS.s or HH:MM:SS.s format (e.g. '00:15.8').",
          },
          text: {
            type: Type.STRING,
            description: "Exact verbatim words spoken (or concise visual description if silent video).",
          },
        },
        required: ["speakerId", "startTime", "endTime", "text"],
      },
    },
    sponsoredSegments: {
      type: Type.ARRAY,
      description:
        "Any embedded sponsor reads, paid promotions, product pitches, or self-promo ad segments inside the video so the user can skip them. Empty array if none.",
      items: {
        type: Type.OBJECT,
        properties: {
          startTime: {
            type: Type.STRING,
            description: "Exact start timestamp of the ad/sponsor segment (MM:SS.s).",
          },
          endTime: {
            type: Type.STRING,
            description: "Exact end timestamp when normal content resumes (MM:SS.s).",
          },
          category: {
            type: Type.STRING,
            description: "One of: 'sponsor', 'self-promo', 'intro-filler', 'outro-cta'.",
          },
          brand: {
            type: Type.STRING,
            description: "Sponsor or product name if mentioned (e.g. 'Brilliant', 'NordVPN', 'Creator Course').",
          },
          summary: {
            type: Type.STRING,
            description: "Short 4-10 word description of the ad/promo segment.",
          },
        },
        required: ["startTime", "endTime", "category", "summary"],
      },
    },
  },
  required: ["transcriptMode", "speakers", "segments", "sponsoredSegments"],
};

const TRANSCRIPTION_PROMPT = `Analyze this video from beginning to end and produce a complete, tightly timed transcript PLUS sponsor/ad segment markers.

Requirements:
1. SPOKEN vs SILENT VIDEOS:
   - If the video contains spoken dialogue/narration, set transcriptMode="dialogue" and transcribe EVERY spoken word verbatim from start to finish. Do not summarize or skip sections.
   - If the video has NO spoken voice (e.g., music-only tutorial, silent coding screencast, visual demo, whiteboard animation), set transcriptMode="visual", create speaker { id: "visual_scene", name: "Visual Scene", role: "On-Screen" }, and emit chronological 3–6 second visual event descriptions capturing what is shown, on-screen text, code, diagrams, or steps.
2. SPEAKERS:
   - Identify every distinct speaker accurately using both voice and visual cues (such as on-screen nameplates or camera cuts). Use real names if visible/mentioned; otherwise use clear labels like "Host", "Guest", or "Speaker 1", "Speaker 2".
3. TIGHT TIMESTAMPS:
   - Split segments into roughly 2 to 5 second phrases (about 6 to 14 words each), always starting a new segment immediately whenever the speaker changes.
   - Give accurate startTime and endTime in MM:SS.s (or HH:MM:SS.s for videos over 1 hour) aligned closely to when the words/events occur.
4. SPONSOR & AD DETECTION (sponsoredSegments):
   - Carefully mark every embedded paid sponsor read ("This video is sponsored by..."), product sales pitch, merch/course self-promotion, or long subscribe/outro CTA so viewers can auto-skip them.
   - Only mark genuine promotional/ad portions — never mark actual core educational/entertainment content as an ad. Return [] if there are none.`;

/**
 * Parses "MM:SS.s", "HH:MM:SS.s", "MM:SS", or numeric seconds string into seconds.
 */
export function parseTimeToSeconds(raw: string | number | undefined): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw !== "string") return null;

  const cleaned = raw.trim().replace(",", ".");
  if (!cleaned) return null;

  if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
    const val = Number(cleaned);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const parts = cleaned.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

function distributeWordsAcrossSegment(
  text: string,
  start: number,
  end: number,
  speakerId: string,
  startWordIndex: number
): TranscriptWord[] {
  const tokens = text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

  if (tokens.length === 0) return [];

  const duration = Math.max(0.25, end - start);
  const weights = tokens.map((token) => {
    const letters = token.replace(/[^a-zA-Z0-9]/g, "").length;
    const base = Math.max(letters, 2);
    const pauseBonus = /[.!?]["']?$/.test(token)
      ? 1.8
      : /[,;:]["']?$/.test(token)
        ? 0.9
        : 0;
    return base + pauseBonus;
  });
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  let cursor = start;
  return tokens.map((token, idx) => {
    const share = (weights[idx] / totalWeight) * duration;
    const wStart = cursor;
    const wEnd = idx === tokens.length - 1 ? end : cursor + share;
    cursor = wEnd;

    return {
      id: `w_${startWordIndex + idx}`,
      text: token,
      start: Math.round(wStart * 1000) / 1000,
      end: Math.round(Math.max(wEnd, wStart + 0.08) * 1000) / 1000,
      speakerId,
    };
  });
}

const VALID_AD_CATEGORIES = new Set<SponsoredCategory>([
  "sponsor",
  "self-promo",
  "intro-filler",
  "outro-cta",
]);

function normalizeSponsoredSegments(
  rawList: GeminiSponsoredRaw[] | undefined
): SponsoredSegment[] {
  if (!Array.isArray(rawList)) return [];

  const parsed: SponsoredSegment[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    const start = parseTimeToSeconds(item?.startTime);
    const end = parseTimeToSeconds(item?.endTime);
    if (start === null || end === null || end - start < 2) continue;

    const rawCat = (item.category || "sponsor").toLowerCase().trim() as SponsoredCategory;
    const category: SponsoredCategory = VALID_AD_CATEGORIES.has(rawCat)
      ? rawCat
      : "sponsor";

    parsed.push({
      id: `ad_${i}`,
      start: Math.round(start * 10) / 10,
      end: Math.round(end * 10) / 10,
      category,
      brand: item.brand?.trim() || undefined,
      summary: item.summary?.trim() || "Promotional segment",
    });
  }

  return parsed.sort((a, b) => a.start - b.start);
}

function buildTurnsFromGeminiPayload(payload: GeminiTranscriptPayload): {
  turns: TranscriptTurn[];
  speakerMeta: Record<string, { label: string; role?: string }>;
} {
  const speakerMeta: Record<string, { label: string; role?: string }> = {};
  for (const sp of payload.speakers || []) {
    if (!sp?.id) continue;
    speakerMeta[sp.id] = {
      label: sp.name?.trim() || sp.id,
      role: sp.role?.trim() || undefined,
    };
  }

  const rawSegments = (payload.segments || [])
    .map((seg) => {
      const start = parseTimeToSeconds(seg.startTime);
      const end = parseTimeToSeconds(seg.endTime);
      const text = (seg.text || "").replace(/\s+/g, " ").trim();
      if (start === null || !text) return null;
      return {
        speakerId: seg.speakerId?.trim() || "speaker_1",
        start,
        end: end !== null && end > start ? end : null,
        text,
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null)
    .sort((a, b) => a.start - b.start);

  const normalizedSegments = rawSegments.map((seg, idx) => {
    const nextStart =
      idx + 1 < rawSegments.length ? rawSegments[idx + 1].start : undefined;
    const wordCount = seg.text.split(" ").length;
    const fallbackDur = Math.max(0.8, Math.min(8, wordCount * 0.36));

    let end = seg.end ?? seg.start + fallbackDur;
    if (nextStart !== undefined && nextStart > seg.start && end > nextStart) {
      end = nextStart;
    }
    if (end <= seg.start) {
      end = seg.start + Math.max(0.4, wordCount * 0.25);
    }

    return {
      speakerId: seg.speakerId,
      start: Math.round(seg.start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      text: seg.text,
    };
  });

  const turns: TranscriptTurn[] = [];
  let currentSpeakerId = "";
  let currentWords: TranscriptWord[] = [];
  let wordCounter = 0;

  const flushTurn = () => {
    if (currentWords.length === 0) return;
    turns.push({
      id: `turn_${turns.length}`,
      speakerId: currentSpeakerId,
      start: currentWords[0].start,
      end: currentWords[currentWords.length - 1].end,
      words: currentWords,
    });
    currentWords = [];
  };

  for (const seg of normalizedSegments) {
    const prevWord = currentWords[currentWords.length - 1];
    const gap = prevWord ? seg.start - prevWord.end : 0;
    const endsSentence = prevWord ? /[.!?]["']?$/.test(prevWord.text) : false;

    const shouldStartNewTurn =
      currentWords.length > 0 &&
      (seg.speakerId !== currentSpeakerId ||
        gap >= 2.2 ||
        (currentWords.length >= 65 && endsSentence) ||
        currentWords.length >= 95);

    if (shouldStartNewTurn) {
      flushTurn();
    }

    currentSpeakerId = seg.speakerId;
    const segWords = distributeWordsAcrossSegment(
      seg.text,
      seg.start,
      seg.end,
      seg.speakerId,
      wordCounter
    );
    wordCounter += segWords.length;
    currentWords.push(...segWords);
  }

  flushTurn();

  return { turns, speakerMeta };
}

function extractRawApiError(err: unknown): {
  code?: number;
  status?: string;
  message: string;
} {
  const rawMsg = err instanceof Error ? err.message : String(err);

  // @google/genai errors often wrap JSON like '{"error":{"code":503,"message":"...","status":"UNAVAILABLE"}}'
  const jsonStart = rawMsg.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(rawMsg.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error?.message) {
        return {
          code: parsed.error.code,
          status: parsed.error.status,
          message: parsed.error.message,
        };
      }
    } catch {
      // fall through
    }
  }

  return { message: rawMsg };
}

function isTransientUnavailable(err: unknown): boolean {
  const info = extractRawApiError(err);
  return (
    info.code === 503 ||
    info.status === "UNAVAILABLE" ||
    /503|overloaded|high demand|temporarily unavailable|ECONNRESET|ETIMEDOUT/i.test(
      info.message
    )
  );
}

class GeminiRequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number
  ) {
    super(message);
  }
}

export function classifyGeminiError(err: unknown): GeminiRequestError {
  const { code, status, message } = extractRawApiError(err);

  if (code === 401 || /API_KEY_INVALID|API key not valid|invalid api key/i.test(message)) {
    return new GeminiRequestError("Check your Gemini API key in Settings and try again.", "GEMINI_KEY_INVALID", 400);
  }
  if (isTransientUnavailable(err)) {
    return new GeminiRequestError("Gemini is temporarily unavailable. Try again shortly or choose another model.", "GEMINI_UNAVAILABLE", 503);
  }
  if (code === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(message)) {
    return new GeminiRequestError("Your Gemini rate limit or quota was reached. Check your Google AI Studio usage and try again.", "GEMINI_QUOTA", 429);
  }
  if ((code === 404 || status === "NOT_FOUND") && /models?\//i.test(message)) {
    return new GeminiRequestError("This model is unavailable for your key. Choose another model in Settings.", "GEMINI_MODEL_UNAVAILABLE", 400);
  }
  if (/youtube|fileUri|file_uri|video.*(private|unavailable)|cannot access/i.test(message)) {
    return new GeminiRequestError("Gemini could not read this video. Check that the link is public and try another video if needed.", "GEMINI_VIDEO_UNAVAILABLE", 422);
  }
  if (code === 403 || status === "PERMISSION_DENIED") {
    return new GeminiRequestError("Check that your Google AI Studio key can access this model.", "GEMINI_ACCESS_DENIED", 403);
  }
  return new GeminiRequestError("Gemini could not complete this request. Try again or choose another model.", "GEMINI_ERROR", 502);
}

export function geminiErrorResponse(error: unknown, fallback: string) {
  if (error instanceof GeminiRequestError) {
    return { message: error.message, code: error.code, status: error.status };
  }
  return { message: fallback, code: "REQUEST_FAILED", status: 500 };
}

/**
 * Transcribes, diarizes, and detects sponsored segments in a public YouTube video directly via Gemini.
 */
export async function transcribeYouTubeWithGemini(
  videoId: string,
  model: GeminiModelId,
  apiKey: string
): Promise<TranscriptResponse> {
  return analyzeVideoWithGemini(
    new GoogleGenAI({ apiKey }),
    model,
    videoId,
    { fileUri: `https://www.youtube.com/watch?v=${videoId}`, mimeType: "video/*" },
    fetchVideoMetadata(videoId),
  );
}

export function isGeminiFileName(value: unknown): value is string {
  return typeof value === "string" && /^files\/[a-z0-9-]{1,63}$/.test(value);
}

export async function transcribeSocialVideoWithGemini(
  source: SocialVideo,
  media: SocialMediaFile,
  model: GeminiModelId,
  apiKey: string,
  requestSignal: AbortSignal,
): Promise<TranscriptResponse> {
  const ai = new GoogleGenAI({ apiKey });
  const readyDeadline = AbortSignal.timeout(85_000);
  const signal = AbortSignal.any([requestSignal, readyDeadline]);
  const platform = PLATFORM_NAMES[source.platform];
  let file;
  try {
    file = await ai.files.upload({
      file: media.path,
      config: { mimeType: "video/mp4", displayName: `${platform} video`, abortSignal: signal },
    });
    const name = file.name;
    if (isGeminiFileName(name)) {
      while (file.state === FileState.PROCESSING) {
        await delay(1500, undefined, { signal });
        file = await ai.files.get({ name, config: { abortSignal: signal } });
      }
    }
  } catch (error) {
    if (!readyDeadline.aborted) throw classifyGeminiError(error);
    throw new GeminiRequestError("Gemini took too long to prepare this video. Try a shorter clip.", "GEMINI_FILE_TIMEOUT", 504);
  }

  if (!isGeminiFileName(file.name) || !file.uri || file.state !== FileState.ACTIVE) {
    throw new GeminiRequestError("Gemini could not process this MP4. Try another public video.", "GEMINI_FILE_UNAVAILABLE", 422);
  }

  const transcript = await analyzeVideoWithGemini(ai, model, file.name, { fileUri: file.uri, mimeType: "video/mp4" }, {
    title: media.info.title?.trim() || `${platform} video`,
    channel: media.info.uploader?.trim() || platform,
    thumbnailUrl: "",
    duration: media.info.duration,
  }, AbortSignal.any([requestSignal, AbortSignal.timeout(145_000)]));
  return { ...transcript, socialSource: { url: source.url.href, platform: source.platform, geminiFileName: file.name } };
}

async function analyzeVideoWithGemini(
  ai: GoogleGenAI,
  model: GeminiModelId,
  videoId: string,
  fileData: FileData,
  metadata: (VideoMetadata & { duration?: number }) | Promise<VideoMetadata>,
  signal?: AbortSignal,
): Promise<TranscriptResponse> {
  let rawText = "";
  const MAX_RETRIES = 2;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              {
                fileData,
                videoMetadata: {
                  fps: 0.5,
                },
              },
              {
                text: TRANSCRIPTION_PROMPT,
              },
            ],
          },
        ],
        config: {
          mediaResolution: MediaResolution.MEDIA_RESOLUTION_LOW,
          temperature: model === GEMINI_HELIUM_MODEL_ID ? undefined : 0.1,
          responseMimeType: "application/json",
          responseSchema: TRANSCRIPT_RESPONSE_SCHEMA,
          abortSignal: signal,
        },
      });

      rawText = response.text?.trim() || "";
      break;
    } catch (err) {
      if (signal?.aborted) {
        throw new GeminiRequestError("Gemini took too long to analyze this video. Try a shorter clip.", "GEMINI_ANALYSIS_TIMEOUT", 504);
      }
      if (attempt < MAX_RETRIES && isTransientUnavailable(err)) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      throw classifyGeminiError(err);
    }
  }

  if (!rawText) {
    throw new GeminiRequestError("Gemini returned an empty response. Try a different model.", "GEMINI_EMPTY_RESPONSE", 502);
  }

  let parsed: GeminiTranscriptPayload;
  try {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    parsed = JSON.parse(cleaned) as GeminiTranscriptPayload;
  } catch {
    throw new GeminiRequestError("Gemini returned an unreadable transcript. Try again or choose another model.", "GEMINI_INVALID_TRANSCRIPT", 502);
  }

  const { turns, speakerMeta } = buildTurnsFromGeminiPayload(parsed);
  if (turns.length === 0) {
    throw new GeminiRequestError("Gemini could not find dialogue or visual scenes in this video.", "GEMINI_NO_TRANSCRIPT", 422);
  }

  const meta: VideoMetadata & { duration?: number } = await metadata;
  const speakers = buildSpeakerSummaries(turns, speakerMeta);
  const sponsoredSegments = normalizeSponsoredSegments(parsed.sponsoredSegments);
  const transcriptMode: TranscriptMode =
    parsed.transcriptMode?.toLowerCase() === "visual" ? "visual" : "dialogue";

  const lastTurnEnd = turns[turns.length - 1].end;
  const lastAdEnd =
    sponsoredSegments.length > 0
      ? sponsoredSegments[sponsoredSegments.length - 1].end
      : 0;
  const duration = meta.duration && meta.duration > 0 ? meta.duration : Math.ceil(Math.max(lastTurnEnd, lastAdEnd));

  return {
    videoId,
    title: meta.title,
    channel: meta.channel,
    thumbnailUrl: meta.thumbnailUrl,
    duration,
    model,
    language: parsed.language?.trim() || "en",
    transcriptMode,
    speakers,
    turns,
    sponsoredSegments,
  };
}
