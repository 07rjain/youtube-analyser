import type {
  ChatCitation,
  PlayerAction,
  SponsoredSegment,
  VideoClip,
} from "@/types/transcript";
import { formatTimestamp } from "./youtube";

export interface RawClipInput {
  id?: string;
  start: number;
  end?: number;
  label?: string;
}

export interface ClipTurnSpan {
  start: number;
  end: number;
}

export interface NormalizeClipsOptions {
  duration: number;
  preserveOrder?: boolean;
  mergeGapSeconds?: number;
  minClipSeconds?: number;
  maxClips?: number;
  turns?: ClipTurnSpan[];
}

export interface ClipArrivalLock {
  clipIndex: number;
  targetStart: number;
  targetEnd: number;
  initiatedAt: number;
}

export interface ClipReelPlaybackInput {
  clips: VideoClip[];
  activeIndex: number;
  awaitingArrival: ClipArrivalLock | null;
  currentTime: number;
  isPlaying: boolean;
  now: number;
}

export type ClipPlaybackDecision =
  | { action: "none" }
  | { action: "arrived" }
  | { action: "advance"; nextIndex: number; targetStart: number }
  | { action: "complete"; stopAt: number };

const DEFAULT_MERGE_GAP_SECONDS = 2;
const DEFAULT_MIN_CLIP_SECONDS = 1.5;
const DEFAULT_POINT_FALLBACK_SECONDS = 15;
const DEFAULT_MAX_CLIPS = 20;
const END_EPSILON_SECONDS = 0.08;
const ARRIVAL_TIMEOUT_MS = 4000;

function roundTenth(seconds: number): number {
  return Math.round(seconds * 10) / 10;
}

function clampToDuration(value: number, duration: number): number {
  const nonNegative = Math.max(0, value);
  return duration > 0 ? Math.min(nonNegative, duration) : nonNegative;
}

function inferPointClipEnd(
  start: number,
  duration: number,
  turns?: ClipTurnSpan[]
): number {
  if (turns && turns.length > 0) {
    const covering = turns.find(
      (t) => t.start <= start + 0.5 && t.end >= start + 0.5
    );
    if (covering) {
      let end = covering.end;
      // Extend briefly across immediately contiguous short turns up to ~12s
      const startIdx = turns.indexOf(covering);
      for (let i = startIdx + 1; i < turns.length && end - start < 8; i++) {
        if (turns[i].start - end > 1.5) break;
        if (turns[i].end - start > 20) break;
        end = turns[i].end;
      }
      return clampToDuration(Math.max(end, start + 3), duration);
    }
  }
  return clampToDuration(start + DEFAULT_POINT_FALLBACK_SECONDS, duration);
}

interface IntervalSpan {
  start: number;
  end: number;
  label?: string;
}

/**
 * Subtracts a set of already-covered intervals from [start, end], returning uncovered remainders.
 */
function subtractIntervals(
  start: number,
  end: number,
  covered: Array<[number, number]>
): Array<[number, number]> {
  let segments: Array<[number, number]> = [[start, end]];
  for (const [cStart, cEnd] of covered) {
    const next: Array<[number, number]> = [];
    for (const [s, e] of segments) {
      if (cEnd <= s || cStart >= e) {
        next.push([s, e]);
      } else {
        if (cStart > s) next.push([s, cStart]);
        if (cEnd < e) next.push([cEnd, e]);
      }
    }
    segments = next;
    if (segments.length === 0) break;
  }
  return segments;
}

function cleanLabel(label?: string): string | undefined {
  const trimmed = label?.trim().replace(/\s+/g, " ");
  return trimmed ? trimmed.slice(0, 80) : undefined;
}

/**
 * Normalizes raw clips into valid, clamped, deduplicated, non-overlapping VideoClip entries.
 * - Chronological mode (preserveOrder=false): sorts by start and merges overlapping or <=mergeGapSeconds adjacent intervals.
 * - Order-preserving mode (preserveOrder=true): preserves AI-chosen priority order while trimming/dropping already-watched overlap and merging immediately forward-adjacent clips.
 */
export function normalizeClips(
  rawClips: RawClipInput[],
  options: NormalizeClipsOptions
): VideoClip[] {
  const {
    duration,
    preserveOrder = false,
    mergeGapSeconds = DEFAULT_MERGE_GAP_SECONDS,
    minClipSeconds = DEFAULT_MIN_CLIP_SECONDS,
    maxClips = DEFAULT_MAX_CLIPS,
    turns,
  } = options;

  if (!Array.isArray(rawClips) || rawClips.length === 0) return [];

  // Identify explicit bounded ranges first so standalone point citations covered by a range are dropped.
  const explicitRanges: Array<[number, number]> = [];
  for (const item of rawClips) {
    if (!Number.isFinite(item.start)) continue;
    if (typeof item.end === "number" && Number.isFinite(item.end) && item.end > item.start) {
      const s = clampToDuration(item.start, duration);
      const e = clampToDuration(item.end, duration);
      if (e > s) explicitRanges.push([s, e]);
    }
  }

  const bounded: IntervalSpan[] = [];
  for (const item of rawClips) {
    if (!Number.isFinite(item.start)) continue;
    if (duration > 0 && item.start >= duration - 0.5) continue;

    // Drop explicitly reversed ranges (e.g. LLM output end < start)
    if (typeof item.end === "number" && Number.isFinite(item.end) && item.end < item.start) {
      continue;
    }

    const start = clampToDuration(item.start, duration);
    const hasExplicitEnd =
      typeof item.end === "number" && Number.isFinite(item.end) && item.end > item.start;

    if (!hasExplicitEnd) {
      const coveredByRange = explicitRanges.some(
        ([rs, re]) => start >= rs - 0.5 && start <= re + 0.5
      );
      if (coveredByRange) continue;
    }

    let end = hasExplicitEnd
      ? clampToDuration(item.end as number, duration)
      : inferPointClipEnd(start, duration, turns);

    if (end <= start) continue;

    if (end - start < minClipSeconds) {
      end = clampToDuration(start + minClipSeconds, duration);
    }

    if (end - start < 0.5) continue;

    bounded.push({
      start: roundTenth(start),
      end: roundTenth(end),
      label: cleanLabel(item.label),
    });
  }

  if (bounded.length === 0) return [];

  const result: IntervalSpan[] = [];

  if (!preserveOrder) {
    const sorted = [...bounded].sort((a, b) =>
      a.start !== b.start ? a.start - b.start : b.end - a.end
    );

    for (const clip of sorted) {
      const prev = result[result.length - 1];
      if (prev && clip.start <= prev.end + mergeGapSeconds) {
        const prevDur = prev.end - prev.start;
        const nextDur = clip.end - clip.start;
        prev.end = roundTenth(Math.max(prev.end, clip.end));
        if (!prev.label && clip.label) {
          prev.label = clip.label;
        } else if (clip.label && nextDur > prevDur * 1.5) {
          prev.label = clip.label;
        }
      } else {
        result.push({ ...clip });
      }
    }
  } else {
    const covered: Array<[number, number]> = [];
    for (const clip of bounded) {
      const prev = result[result.length - 1];
      // Merge immediately forward-adjacent clip into previous clip in place
      if (
        prev &&
        clip.start >= prev.start - 0.5 &&
        clip.start <= prev.end + mergeGapSeconds &&
        clip.end > prev.end
      ) {
        const uncoveredTail = subtractIntervals(prev.end, clip.end, covered);
        if (uncoveredTail.length > 0 && uncoveredTail[0][0] <= prev.end + 0.5) {
          const newEnd = roundTenth(uncoveredTail[0][1]);
          covered.push([prev.end, newEnd]);
          prev.end = newEnd;
          if (!prev.label && clip.label) prev.label = clip.label;
          continue;
        }
      }

      const remainders = subtractIntervals(clip.start, clip.end, covered);
      for (const [rs, re] of remainders) {
        const segStart = roundTenth(rs);
        const segEnd = roundTenth(re);
        if (segEnd - segStart < Math.min(minClipSeconds, 1)) continue;
        result.push({
          start: segStart,
          end: segEnd,
          label: clip.label,
        });
        covered.push([segStart, segEnd]);
      }
    }
  }

  return result.slice(0, maxClips).map((clip, idx) => ({
    id: `clip_${idx}`,
    start: clip.start,
    end: clip.end,
    label: clip.label,
  }));
}

/**
 * Derives playable, non-overlapping clips from a chat message's extracted citations.
 * Prefers bounded [start-end] citations when present; falls back to turning point citations
 * into turn-bounded clips when only single timestamps were cited.
 */
export function deriveClipsFromCitations(
  citations: ChatCitation[],
  options: Omit<NormalizeClipsOptions, "preserveOrder">
): VideoClip[] {
  if (!citations || citations.length === 0) return [];

  const rangeCitations = citations.filter(
    (c) => typeof c.end === "number" && Number.isFinite(c.end) && c.end > c.start
  );

  const source = rangeCitations.length > 0 ? rangeCitations : citations;

  const raw: RawClipInput[] = source.map((c) => {
    // Strip leading timestamp prefix if the label is just "03:42–04:10" or "0:08  Look for workarounds"
    const clean = c.label
      .replace(/^\d{1,2}:\d{2}(?::\d{2})?(?:\s*[-–—]\s*\d{1,2}:\d{2}(?::\d{2})?)?\s*/, "")
      .trim();
    return {
      start: c.start,
      end: c.end,
      label: clean || undefined,
    };
  });

  return normalizeClips(raw, {
    ...options,
    preserveOrder: false,
  });
}

function isInsideSponsor(
  start: number,
  end: number,
  sponsors: SponsoredSegment[]
): boolean {
  return sponsors.some(
    (ad) => start >= ad.start - 1 && end <= ad.end + 1
  );
}

/**
 * Determines whether a chat response should automatically start a clip reel when
 * "Let AI control playback" is enabled, or fall back to a regular single player action.
 */
export function resolveAutoPlayReel(
  response: {
    playerActions?: PlayerAction[];
    clips?: VideoClip[];
    citations?: ChatCitation[];
  },
  options: {
    duration: number;
    turns?: ClipTurnSpan[];
    sponsoredSegments?: SponsoredSegment[];
  }
):
  | { kind: "reel"; clips: VideoClip[]; startIndex: number; reason?: string }
  | { kind: "action"; action: PlayerAction }
  | { kind: "none" } {
  const actions = response.playerActions || [];
  const lastAction = actions.length > 0 ? actions[actions.length - 1] : undefined;

  // Priority 1: explicit play_clips tool action
  for (let i = actions.length - 1; i >= 0; i--) {
    const act = actions[i];
    if (act.type === "play_clips" && act.clips && act.clips.length > 0) {
      // Respect an explicit pause that came AFTER play_clips
      if (lastAction && lastAction.type === "pause") {
        return { kind: "action", action: lastAction };
      }
      const normalized = normalizeClips(act.clips, {
        duration: options.duration,
        preserveOrder: true,
        turns: options.turns,
      });
      if (normalized.length > 0) {
        return { kind: "reel", clips: normalized, startIndex: 0, reason: act.reason };
      }
    }
  }

  if (!lastAction) return { kind: "none" };
  if (lastAction.type === "pause" || lastAction.type === "play") {
    return { kind: "action", action: lastAction };
  }

  // Priority 2: AI used seek(seconds) alongside bounded range citations (legacy / fallback behavior).
  // Only upgrade to a clip reel when the seek target lands inside one of the cited ranges so
  // commands like "skip this ad" (which seek AFTER the cited ad range) stay plain seeks.
  if (lastAction.type === "seek" && typeof lastAction.seconds === "number") {
    const seekSec = lastAction.seconds;
    const sponsors = options.sponsoredSegments || [];
    const seekIsInSponsor = sponsors.some(
      (ad) => seekSec >= ad.start - 1 && seekSec < ad.end
    );

    const rangeCitations = (response.citations || []).filter(
      (c) => typeof c.end === "number" && Number.isFinite(c.end) && c.end > c.start
    );

    const candidateClips =
      response.clips && response.clips.length > 0 && rangeCitations.length > 0
        ? response.clips
        : rangeCitations.length > 0
          ? deriveClipsFromCitations(rangeCitations, {
              duration: options.duration,
              turns: options.turns,
            })
          : [];

    const filteredClips = seekIsInSponsor
      ? candidateClips
      : candidateClips.filter((clip) => !isInsideSponsor(clip.start, clip.end, sponsors));

    const matchingIdx = filteredClips.findIndex(
      (clip) => seekSec >= clip.start - 2 && seekSec <= clip.end + 1
    );

    if (matchingIdx >= 0 && filteredClips.length > 0) {
      return {
        kind: "reel",
        clips: filteredClips,
        startIndex: matchingIdx,
        reason: lastAction.reason,
      };
    }

    return { kind: "action", action: lastAction };
  }

  return { kind: "none" };
}

/**
 * Pure playback tick evaluator for an active clip reel.
 * Uses an arrival lock after programmatic seeks so stale currentTime ticks from
 * YouTube IFrame or HTML5 video buffering cannot falsely trigger clip skipping.
 */
export function evaluateClipPlaybackTick(
  input: ClipReelPlaybackInput
): ClipPlaybackDecision {
  const { clips, activeIndex, awaitingArrival, currentTime, isPlaying, now } = input;
  const clip = clips[activeIndex];
  if (!clip || !isPlaying) return { action: "none" };

  if (awaitingArrival) {
    const shortClip = clip.end - clip.start < 1.5;
    const lowerBound = Math.max(0, clip.start - 1.5);
    const upperBound = shortClip ? clip.end - 0.04 : clip.end - 0.15;

    if (currentTime >= lowerBound && currentTime < upperBound) {
      return { action: "arrived" };
    }

    // Safety fallback if the player buffered slowly or snapped slightly past upperBound on a short clip
    if (now - awaitingArrival.initiatedAt > ARRIVAL_TIMEOUT_MS) {
      if (currentTime >= lowerBound && currentTime <= clip.end + 1) {
        return { action: "arrived" };
      }
    }

    return { action: "none" };
  }

  if (currentTime >= clip.end - END_EPSILON_SECONDS) {
    if (activeIndex + 1 < clips.length) {
      return {
        action: "advance",
        nextIndex: activeIndex + 1,
        targetStart: clips[activeIndex + 1].start,
      };
    }
    return { action: "complete", stopAt: clip.end };
  }

  return { action: "none" };
}

/**
 * Resolves how auto-skip sponsors should behave while a clip reel is active so
 * sponsor skipping never fights clip boundaries.
 */
export function resolveSponsorDuringReel(
  ad: SponsoredSegment,
  activeClip: VideoClip | null
): "skip" | "bypass" | "advance_clip" {
  if (!activeClip) return "skip";
  // Clip intentionally starts inside the sponsor segment (e.g., user asked to see the ad)
  if (activeClip.start >= ad.start - 1 && activeClip.start < ad.end - 0.5) {
    return "bypass";
  }
  // Skipping the sponsor would jump past the end of the active clip
  if (ad.end >= activeClip.end - 0.25) {
    return "advance_clip";
  }
  // Sponsor sits strictly in the middle of a longer clip
  return "skip";
}

export function totalClipsDuration(clips: VideoClip[]): number {
  return clips.reduce((sum, clip) => sum + Math.max(0, clip.end - clip.start), 0);
}

export function formatClipDuration(totalSeconds: number): string {
  const sec = Math.max(1, Math.round(totalSeconds));
  if (sec < 60) return `${sec}s`;
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
}

export function formatClipRange(clip: Pick<VideoClip, "start" | "end">): string {
  return `${formatTimestamp(clip.start)}–${formatTimestamp(clip.end)}`;
}
