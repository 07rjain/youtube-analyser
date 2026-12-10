import type { SpeakerColorKey, SpeakerInfo, TranscriptTurn } from "@/types/transcript";

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export const SPEAKER_COLORS: SpeakerColorKey[] = [
  "indigo",
  "emerald",
  "amber",
  "rose",
  "cyan",
  "violet",
];

/**
 * Extracts and validates an 11-character YouTube video ID from any common YouTube URL or raw ID.
 */
export function extractVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (VIDEO_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    );
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, "").replace(/^m\./, "");

  if (host === "youtu.be") {
    const candidate = parsed.pathname.split("/").filter(Boolean)[0];
    return candidate && VIDEO_ID_REGEX.test(candidate) ? candidate : null;
  }

  if (
    host === "youtube.com" ||
    host === "youtube-nocookie.com" ||
    host === "music.youtube.com"
  ) {
    const vParam = parsed.searchParams.get("v");
    if (vParam && VIDEO_ID_REGEX.test(vParam)) {
      return vParam;
    }

    const parts = parsed.pathname.split("/").filter(Boolean);
    if (
      parts.length >= 2 &&
      ["embed", "shorts", "live", "v"].includes(parts[0]) &&
      VIDEO_ID_REGEX.test(parts[1])
    ) {
      return parts[1];
    }
  }

  return null;
}

export interface VideoMetadata {
  title: string;
  channel: string;
  thumbnailUrl: string;
}

/**
 * Fetches public title, channel, and thumbnail from YouTube's official oEmbed endpoint.
 */
export async function fetchVideoMetadata(videoId: string): Promise<VideoMetadata> {
  const fallback: VideoMetadata = {
    title: `YouTube Video (${videoId})`,
    channel: "YouTube",
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl, {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return fallback;

    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };

    return {
      title: data.title || fallback.title,
      channel: data.author_name || fallback.channel,
      thumbnailUrl: data.thumbnail_url || fallback.thumbnailUrl,
    };
  } catch {
    return fallback;
  }
}

export function buildSpeakerSummaries(
  turns: TranscriptTurn[],
  speakerMeta?: Record<string, { label: string; role?: string }>
): SpeakerInfo[] {
  const stats = new Map<string, { wordCount: number; speakingTime: number }>();

  for (const turn of turns) {
    const dur = Math.max(0, turn.end - turn.start);
    const existing = stats.get(turn.speakerId);
    if (existing) {
      existing.wordCount += turn.words.length;
      existing.speakingTime += dur;
    } else {
      stats.set(turn.speakerId, {
        wordCount: turn.words.length,
        speakingTime: dur,
      });
    }
  }

  return Array.from(stats.entries()).map(([id, s], idx) => ({
    id,
    label: speakerMeta?.[id]?.label || `Speaker ${idx + 1}`,
    role: speakerMeta?.[id]?.role,
    colorKey: SPEAKER_COLORS[idx % SPEAKER_COLORS.length],
    wordCount: s.wordCount,
    speakingTime: Math.round(s.speakingTime * 10) / 10,
  }));
}

export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const totalSec = Math.floor(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
