import type { SocialPlatform } from "@/lib/social-video";

export type GeminiModelId = string;

export interface GeminiModelOption {
  id: GeminiModelId;
  label: string;
  shortLabel: string;
  description?: string;
}

export type TranscriptSource = GeminiModelId | "demo";

export type TranscriptMode = "dialogue" | "visual";

export interface TranscriptWord {
  id: string;
  text: string;
  start: number; // seconds
  end: number; // seconds
  speakerId: string;
}

export interface TranscriptTurn {
  id: string;
  speakerId: string;
  start: number; // seconds
  end: number; // seconds
  words: TranscriptWord[];
}

export type SpeakerColorKey =
  | "indigo"
  | "emerald"
  | "amber"
  | "rose"
  | "cyan"
  | "violet";

export interface SpeakerInfo {
  id: string;
  label: string;
  role?: string;
  colorKey: SpeakerColorKey;
  wordCount: number;
  speakingTime: number; // seconds
}

export type SponsoredCategory =
  | "sponsor"
  | "self-promo"
  | "intro-filler"
  | "outro-cta";

export interface SponsoredSegment {
  id: string;
  start: number; // seconds
  end: number; // seconds
  category: SponsoredCategory;
  brand?: string;
  summary: string;
}

export interface SocialTranscriptSource {
  url: string;
  platform: SocialPlatform;
  geminiFileName: string;
}

export interface TranscriptResponse {
  socialSource?: SocialTranscriptSource;
  videoId: string;
  title: string;
  channel: string;
  thumbnailUrl: string;
  duration: number;
  model: TranscriptSource;
  language: string;
  transcriptMode: TranscriptMode;
  cached?: boolean;
  speakers: SpeakerInfo[];
  turns: TranscriptTurn[];
  sponsoredSegments: SponsoredSegment[];
}

export interface TranscriptRequestBody {
  url?: string;
  model?: GeminiModelId;
  demo?: boolean;
  forceRefresh?: boolean;
  geminiApiKey?: string;
}

export interface ApiStatusResponse {
  hasEnvGeminiKey: boolean;
  defaultModel: GeminiModelId;
}

// --- Video AI Chat Types ---

export interface ChatCitation {
  start: number;
  end?: number;
  label: string;
}

export interface FrameInspectionRecord {
  start: number;
  end: number;
  fps: number;
  focus: string;
}

export interface VideoClip {
  id: string;
  start: number; // seconds
  end: number; // seconds
  label?: string;
}

export interface PlayerAction {
  type: "seek" | "pause" | "play" | "play_clips";
  seconds?: number;
  clips?: VideoClip[];
  reason?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  citations?: ChatCitation[];
  clips?: VideoClip[];
  inspections?: FrameInspectionRecord[];
  playerActions?: PlayerAction[];
  modelUsed?: string;
}

export interface ChatRequestBody {
  geminiFileName?: string;
  videoId: string;
  title: string;
  channel: string;
  duration: number;
  transcriptMode?: TranscriptMode;
  isDemo?: boolean;
  model?: GeminiModelId;
  geminiApiKey?: string;
  currentTime: number;
  isPlaying: boolean;
  forceInspectCurrentFrame?: boolean;
  turns: Array<{
    speaker: string;
    start: number;
    end: number;
    text: string;
  }>;
  sponsoredSegments?: SponsoredSegment[];
  history: Array<{
    role: "user" | "assistant";
    content: string;
  }>;
  message: string;
}

export interface ChatResponseBody {
  answer: string;
  citations: ChatCitation[];
  clips: VideoClip[];
  inspections: FrameInspectionRecord[];
  playerActions: PlayerAction[];
  modelUsed: string;
}
