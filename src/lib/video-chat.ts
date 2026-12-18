import {
  GoogleGenAI,
  FileState,
  MediaResolution,
  Type,
  type Content,
  type FileData,
  type FunctionDeclaration,
} from "@google/genai";
import type {
  ChatCitation,
  ChatRequestBody,
  ChatResponseBody,
  FrameInspectionRecord,
  GeminiModelId,
  PlayerAction,
} from "@/types/transcript";
import { classifyGeminiError, parseTimeToSeconds } from "./gemini";
import { GEMINI_HELIUM_MODEL_ID } from "./model-presets";
import { formatTimestamp } from "./youtube";

const INSPECT_FRAMES_TOOL: FunctionDeclaration = {
  name: "inspect_video_frames",
  description:
    "Visually inspect high-resolution frames of a specific time window of the video. Use this whenever the user asks about code on screen, slides, diagrams, charts, UI, visual details, what is happening right now at the current timestamp, or when the transcript lacks visual context (such as silent/no-voice videos).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      startSeconds: {
        type: Type.NUMBER,
        description: "Start time in seconds of the window to visually inspect (e.g. 120).",
      },
      endSeconds: {
        type: Type.NUMBER,
        description:
          "End time in seconds of the window to visually inspect (keep window under 90 seconds for sharp frame detail).",
      },
      fps: {
        type: Type.NUMBER,
        description:
          "Frames per second to sample (between 1 and 3; use 1 for slides/diagrams, 2 for fast coding or UI demos).",
      },
      focus: {
        type: Type.STRING,
        description:
          "What to look for or transcribe visually in these frames (e.g., 'Transcribe the exact TypeScript code visible in the editor and any terminal output').",
      },
    },
    required: ["startSeconds", "endSeconds", "focus"],
  },
};

const CONTROL_PLAYER_TOOL: FunctionDeclaration = {
  name: "control_video_player",
  description:
    "Control the user's video player (seek to a relevant timestamp, pause, or resume). Use this when the user asks to jump to a topic, skip an ad, see a specific section, or when jumping directly to the exact moment answering their question is helpful.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description: "One of: 'seek', 'pause', 'play'.",
      },
      seconds: {
        type: Type.NUMBER,
        description: "Target timestamp in seconds (required when action is 'seek').",
      },
      reason: {
        type: Type.STRING,
        description: "Short explanation of why we are taking this playback action.",
      },
    },
    required: ["action", "reason"],
  },
};

function buildTranscriptContext(req: ChatRequestBody, canInspect: boolean): string {
  const lines = req.turns.map(
    (t) => `[${formatTimestamp(t.start)}-${formatTimestamp(t.end)}] ${t.speaker}: ${t.text}`
  );

  let transcriptText = lines.join("\n");
  // Keep transcript well within context while preserving full coverage
  const MAX_CHARS = 180_000;
  if (transcriptText.length > MAX_CHARS) {
    transcriptText =
      transcriptText.slice(0, MAX_CHARS) +
      "\n... [transcript truncated due to extreme length]";
  }

  const adsSection =
    req.sponsoredSegments && req.sponsoredSegments.length > 0
      ? `\n\nDetected Sponsor/Ad Segments:\n${req.sponsoredSegments
          .map(
            (ad) =>
              `- [${formatTimestamp(ad.start)}-${formatTimestamp(ad.end)}] (${ad.category}${
                ad.brand ? ` · ${ad.brand}` : ""
              }): ${ad.summary}`
          )
          .join("\n")}`
      : "";

  return `You are an expert AI video companion embedded alongside a video.

Video Metadata:
- Title: ${req.title}
- Channel: ${req.channel}
- Video ID: ${req.videoId}
- Duration: ${formatTimestamp(req.duration)} (${Math.round(req.duration)}s)
- Transcript Mode: ${req.transcriptMode === "visual" ? "Visual scene log (silent/no-voice video)" : "Spoken dialogue"}
- User's Current Playback Position: ${formatTimestamp(req.currentTime)} (${Math.round(req.currentTime)}s) — currently ${req.isPlaying ? "PLAYING" : "PAUSED"}

How to answer:
1. Ground your answers in the video's transcript AND visual frames whenever relevant, clearly citing timestamps like [03:42] or [03:42-04:10] so the user can click straight to that section ("This section [03:42] explains...").
2. Combine the video's context with your OWN full world & engineering knowledge. If the video shows incomplete code, mentions an architecture, or skips implementation details and the user asks you to build it, explain it deeper, debug it, or extend it — write complete, working, production-ready code/explanations using your own knowledge built on top of what the video covers.
3. VISUAL FRAME INSPECTION: ${
    !canInspect
      ? "Video frames are unavailable in this session. Use the transcript and explain this limitation when visual details are requested."
      : "You have the `inspect_video_frames` tool which lets you directly watch high-resolution frames of any time window of this video! Call it proactively whenever the user asks about anything on screen (code, slides, charts, UI, visual steps, 'what is shown right now', or anything not explicit in speech)."
  }
4. PLAYBACK TAKEOVER: You have the control_video_player tool. When the user asks to go to a section, skip ahead, or see a specific part — or when jumping the player to the exact section addressing their question is clearly helpful — call control_video_player with action="seek" and the exact second.
5. Keep answers clear, well-structured (use Markdown and fenced code blocks when writing code), and concise without unnecessary fluff.

Full Timestamped Transcript:
${transcriptText}${adsSection}`;
}

/**
 * Runs a focused high-resolution Gemini visual inspection over [startSeconds, endSeconds] of the video.
 */
async function executeFrameInspection(
  ai: GoogleGenAI,
  model: GeminiModelId,
  fileData: FileData,
  duration: number,
  rawArgs: Record<string, unknown>
): Promise<{ record: FrameInspectionRecord; observation: string }> {
  const requestedStart = Number(rawArgs.startSeconds ?? 0);
  const rawStart = Number.isFinite(requestedStart) ? requestedStart : 0;
  const requestedEnd = Number(rawArgs.endSeconds ?? rawStart + 15);
  const rawEnd = Number.isFinite(requestedEnd) ? requestedEnd : rawStart + 15;
  const rawFps = Number(rawArgs.fps ?? 1.5);
  const focus =
    typeof rawArgs.focus === "string" && rawArgs.focus.trim()
      ? rawArgs.focus.trim().slice(0, 500)
      : "Describe everything visible on screen, including any code, slides, text, or diagrams.";

  const safeDuration = Math.max(duration || 600, 10);
  const start = Math.max(0, Math.min(Math.floor(rawStart), safeDuration - 1));
  const clampedEnd = Math.max(
    start + 2,
    Math.min(Math.ceil(rawEnd), start + 90, Math.ceil(safeDuration) + 2)
  );
  const fps = Math.max(0.5, Math.min(3, Number.isFinite(rawFps) ? rawFps : 1.5));

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          {
            fileData,
            videoMetadata: {
              startOffset: `${start}s`,
              endOffset: `${clampedEnd}s`,
              fps,
            },
          },
          {
            text: `Inspect these video frames from ${formatTimestamp(start)} to ${formatTimestamp(clampedEnd)} with extreme precision.\n\nFocus: ${focus}\n\nTranscribe any visible code, commands, slide text, diagrams, UI elements, or visual actions accurately with timestamps.`,
          },
        ],
      },
    ],
    config: {
      mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
      temperature: model === GEMINI_HELIUM_MODEL_ID ? undefined : 0.1,
    },
  });

  const observation =
    response.text?.trim() || "No notable visual details were detected in this window.";

  return {
    record: { start, end: clampedEnd, fps, focus },
    observation,
  };
}

/**
 * Extracts clickable [MM:SS] and [MM:SS-MM:SS] timestamp citations from the AI's answer.
 */
function extractCitations(
  answer: string,
  playerActions: PlayerAction[]
): ChatCitation[] {
  const seen = new Set<number>();
  const citations: ChatCitation[] = [];

  const regex =
    /\[(\d{1,2}:\d{2}(?::\d{2})?)(?:\s*[-–]\s*(\d{1,2}:\d{2}(?::\d{2})?))?\]/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(answer)) !== null) {
    const start = parseTimeToSeconds(match[1]);
    const end = match[2] ? parseTimeToSeconds(match[2]) : null;
    if (start === null) continue;
    const rounded = Math.floor(start);
    if (seen.has(rounded)) continue;
    seen.add(rounded);

    citations.push({
      start,
      end: end !== null && end > start ? end : undefined,
      label: match[2] ? `${match[1]}–${match[2]}` : match[1],
    });
  }

  // Also include seek actions if not already cited
  for (const act of playerActions) {
    if (act.type === "seek" && typeof act.seconds === "number") {
      const rounded = Math.floor(act.seconds);
      if (!seen.has(rounded)) {
        seen.add(rounded);
        citations.push({
          start: act.seconds,
          label: formatTimestamp(act.seconds),
        });
      }
    }
  }

  return citations.sort((a, b) => a.start - b.start);
}

/**
 * Runs an agentic multi-turn Gemini chat grounded in the video's transcript,
 * with autonomous high-res frame inspection and player control tools.
 */
export async function runVideoChatWithGemini(
  req: ChatRequestBody,
  model: GeminiModelId,
  apiKey: string
): Promise<ChatResponseBody> {
  const ai = new GoogleGenAI({ apiKey });
  let fileData: FileData | undefined;
  if (req.geminiFileName) {
    const file = await ai.files.get({
      name: req.geminiFileName,
      config: { abortSignal: AbortSignal.timeout(8_000) },
    }).catch(() => undefined);
    if (file?.uri && file.state === FileState.ACTIVE && file.mimeType === "video/mp4") {
      fileData = { fileUri: file.uri, mimeType: file.mimeType };
    }
  } else if (!req.isDemo) {
    fileData = { fileUri: `https://www.youtube.com/watch?v=${req.videoId}`, mimeType: "video/*" };
  }
  const systemInstruction = buildTranscriptContext(req, Boolean(fileData));

  const contents: Content[] = [];

  // Include recent conversation history (last 16 messages)
  const recentHistory = (req.history || []).slice(-16);
  for (const msg of recentHistory) {
    if (!msg.content?.trim()) continue;
    contents.push({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }],
    });
  }

  const userPrompt = req.forceInspectCurrentFrame && fileData
    ? `[User explicitly asked to visually inspect the video frames around the current playback timestamp ${formatTimestamp(req.currentTime)} (${Math.round(req.currentTime)}s). Call inspect_video_frames around this timestamp first.]\n\n${req.message}`
    : req.message;

  contents.push({
    role: "user",
    parts: [{ text: userPrompt }],
  });

  const tools: FunctionDeclaration[] = fileData
    ? [INSPECT_FRAMES_TOOL, CONTROL_PLAYER_TOOL]
    : [CONTROL_PLAYER_TOOL];

  const inspections: FrameInspectionRecord[] = [];
  const playerActions: PlayerAction[] = [];

  try {
    const MAX_TOOL_ROUNDS = 4;
    const MAX_FRAME_ATTEMPTS = 3;
    let frameAttempts = 0;

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          temperature: model === GEMINI_HELIUM_MODEL_ID ? undefined : 0.3,
          tools: round < MAX_TOOL_ROUNDS ? [{ functionDeclarations: tools }] : undefined,
        },
      });

      const calls = response.functionCalls;
      const modelContent = response.candidates?.[0]?.content;

      if (!calls || calls.length === 0 || round === MAX_TOOL_ROUNDS) {
        const answer =
          response.text?.trim() ||
          "I couldn't generate a response for that question. Try rephrasing it.";
        return {
          answer,
          citations: extractCitations(answer, playerActions),
          inspections,
          playerActions,
          modelUsed: model,
        };
      }

      // Preserve exact model Content (including any thoughtSignature on Gemini 3/4)
      if (modelContent) {
        contents.push(modelContent);
      }

      const responseParts: NonNullable<Content["parts"]> = [];

      for (const call of calls) {
        const callName = call.name || "";
        const args = (call.args || {}) as Record<string, unknown>;

        if (callName === "inspect_video_frames" && fileData) {
          if (frameAttempts >= MAX_FRAME_ATTEMPTS) {
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: { error: "Frame inspection limit reached. Answer using the available context." },
              },
            });
            continue;
          }
          frameAttempts++;
          try {
            const { record, observation } = await executeFrameInspection(
              ai,
              model,
              fileData,
              req.duration,
              args
            );
            inspections.push(record);
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: {
                  window: `${formatTimestamp(record.start)}-${formatTimestamp(record.end)}`,
                  visualObservation: observation,
                },
              },
            });
          } catch {
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: { error: "Frame inspection failed. Use the transcript to answer if possible." },
              },
            });
          }
        } else if (callName === "control_video_player") {
          const rawAction = String(args.action || "seek").toLowerCase();
          const action: PlayerAction["type"] =
            rawAction === "pause" || rawAction === "play" ? rawAction : "seek";
          const seconds =
            action === "seek" && Number.isFinite(Number(args.seconds))
              ? Math.max(0, Number(args.seconds))
              : undefined;
          const reason =
            typeof args.reason === "string" ? args.reason.trim() : undefined;

          playerActions.push({ type: action, seconds, reason });

          responseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: {
                ok: true,
                executed: action,
                seconds,
              },
            },
          });
        } else {
          responseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: { error: `Unknown tool: ${callName}` },
            },
          });
        }
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });
    }

    return {
      answer: "Reached tool limit before finishing the response. Please try a more focused question.",
      citations: [],
      inspections,
      playerActions,
      modelUsed: model,
    };
  } catch (err) {
    throw classifyGeminiError(err);
  }
}
