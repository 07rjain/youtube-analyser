"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Check,
  Copy,
  Download,
  Eye,
  Lock,
  LockOpen,
  Search,
  ShieldAlert,
  SkipForward,
  X,
} from "lucide-react";
import { getSpeakerInitials, SPEAKER_THEMES } from "@/lib/speaker-theme";
import { formatTimestamp } from "@/lib/youtube";
import type {
  SpeakerInfo,
  SponsoredSegment,
  TranscriptResponse,
  TranscriptTurn,
  TranscriptWord,
} from "@/types/transcript";

interface TranscriptViewerProps {
  transcript: TranscriptResponse;
  speakersById: Record<string, SpeakerInfo>;
  currentTime: number;
  isPlaying: boolean;
  activeTurnId: string | null;
  activeWordId: string | null;
  filteredSpeakerId: string | null;
  onClearSpeakerFilter: () => void;
  onSeekToWord: (word: TranscriptWord) => void;
  onSeekToTurn: (turn: TranscriptTurn) => void;
  onSeekToTime: (seconds: number) => void;
  onRenameSpeaker: (speakerId: string, newLabel: string) => void;
}

function findOverlappingAd(
  turn: TranscriptTurn,
  ads: SponsoredSegment[]
): SponsoredSegment | null {
  for (const ad of ads) {
    const overlap = Math.min(turn.end, ad.end) - Math.max(turn.start, ad.start);
    const turnDur = Math.max(0.5, turn.end - turn.start);
    if (overlap > 0 && overlap / turnDur >= 0.45) {
      return ad;
    }
  }
  return null;
}

export function TranscriptViewer({
  transcript,
  speakersById,
  currentTime,
  isPlaying,
  activeTurnId,
  activeWordId,
  filteredSpeakerId,
  onClearSpeakerFilter,
  onSeekToWord,
  onSeekToTurn,
  onSeekToTime,
  onRenameSpeaker,
}: TranscriptViewerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const turnRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastProgrammaticScrollRef = useRef(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [autoFollow, setAutoFollow] = useState(true);
  const [userScrolledAway, setUserScrolledAway] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState("");

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const visibleTurns = useMemo(() => {
    return transcript.turns.filter((turn) => {
      if (filteredSpeakerId && turn.speakerId !== filteredSpeakerId) {
        return false;
      }
      if (!normalizedQuery) return true;
      const fullText = turn.words
        .map((w) => w.text)
        .join(" ")
        .toLowerCase();
      return fullText.includes(normalizedQuery);
    });
  }, [transcript.turns, filteredSpeakerId, normalizedQuery]);

  const matchCount = useMemo(() => {
    if (!normalizedQuery) return 0;
    let count = 0;
    for (const turn of visibleTurns) {
      for (const word of turn.words) {
        if (word.text.toLowerCase().includes(normalizedQuery)) count++;
      }
    }
    return count;
  }, [visibleTurns, normalizedQuery]);

  // Smooth auto-scroll to active speaker turn while playing
  useEffect(() => {
    if (!autoFollow || !activeTurnId || userScrolledAway) return;
    const container = scrollRef.current;
    const turnEl = turnRefs.current.get(activeTurnId);
    if (!container || !turnEl) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = turnEl.getBoundingClientRect();
    const isComfortable =
      elRect.top >= containerRect.top + 48 &&
      elRect.bottom <= containerRect.bottom - 48;

    if (!isComfortable) {
      lastProgrammaticScrollRef.current = Date.now();
      container.scrollTo({
        top: Math.max(0, turnEl.offsetTop - container.clientHeight * 0.3),
        behavior: "smooth",
      });
    }
  }, [activeTurnId, autoFollow, userScrolledAway]);

  const handleScroll = () => {
    if (Date.now() - lastProgrammaticScrollRef.current < 500) return;
    if (isPlaying && autoFollow && activeTurnId) {
      const container = scrollRef.current;
      const turnEl = turnRefs.current.get(activeTurnId);
      if (container && turnEl) {
        const containerRect = container.getBoundingClientRect();
        const elRect = turnEl.getBoundingClientRect();
        if (
          elRect.bottom < containerRect.top ||
          elRect.top > containerRect.bottom
        ) {
          setUserScrolledAway(true);
        }
      }
    }
  };

  const jumpToLive = () => {
    setUserScrolledAway(false);
    setAutoFollow(true);
    if (!activeTurnId) return;
    const container = scrollRef.current;
    const turnEl = turnRefs.current.get(activeTurnId);
    if (container && turnEl) {
      lastProgrammaticScrollRef.current = Date.now();
      container.scrollTo({
        top: Math.max(0, turnEl.offsetTop - container.clientHeight * 0.28),
        behavior: "smooth",
      });
    }
  };

  const buildMarkdown = () => {
    const header = `# ${transcript.title}\nChannel: ${transcript.channel}\nURL: https://www.youtube.com/watch?v=${transcript.videoId}\n\n`;
    const body = transcript.turns
      .map((turn) => {
        const speaker = speakersById[turn.speakerId]?.label || turn.speakerId;
        const text = turn.words.map((w) => w.text).join(" ");
        return `**${speaker}** [${formatTimestamp(turn.start)}]\n${text}`;
      })
      .join("\n\n");
    return header + body;
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildMarkdown());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownload = (format: "md" | "json") => {
    const content =
      format === "md"
        ? buildMarkdown()
        : JSON.stringify(
            { ...transcript, speakers: Object.values(speakersById) },
            null,
            2
          );

    const blob = new Blob([content], {
      type: format === "md" ? "text/markdown;charset=utf-8" : "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${transcript.videoId}-transcript.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const commitInlineRename = (speakerId: string) => {
    const trimmed = editingDraft.trim();
    if (trimmed) onRenameSpeaker(speakerId, trimmed);
    setEditingTurnId(null);
  };

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      {/* Visual Mode Notice (for silent / no-voice videos) */}
      {transcript.transcriptMode === "visual" && (
        <div className="flex items-center gap-2 border-b border-emerald-500/20 bg-emerald-500/[0.07] px-4 py-2 text-xs text-emerald-200">
          <Eye className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>
            No spoken voice detected — showing Gemini&apos;s chronological{" "}
            <strong>Visual Scene Log</strong>. Use AI Chat to inspect any frame
            in high resolution!
          </span>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0c1018]/90 px-4 py-3 backdrop-blur">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversation..."
            className="w-full rounded-xl border border-white/[0.08] bg-white/[0.03] py-1.5 pr-16 pl-8 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-400/50 focus:bg-white/[0.05]"
          />
          {searchQuery && (
            <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1.5">
              <span className="font-mono text-[10px] text-amber-300">
                {matchCount}
              </span>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {filteredSpeakerId && speakersById[filteredSpeakerId] && (
            <button
              type="button"
              onClick={onClearSpeakerFilter}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25"
            >
              <span>{speakersById[filteredSpeakerId].label}</span>
              <X className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const next = !autoFollow;
              setAutoFollow(next);
              if (next) setUserScrolledAway(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              autoFollow
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {autoFollow ? (
              <Lock className="h-3 w-3" />
            ) : (
              <LockOpen className="h-3 w-3" />
            )}
            <span className="hidden sm:inline">Auto-scroll</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            title="Copy transcript as Markdown"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.07] hover:text-white"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Copy</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleDownload("md")}
            title="Download Markdown"
            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.07] hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">.md</span>
          </button>

          <button
            type="button"
            onClick={() => handleDownload("json")}
            title="Download JSON with timestamps"
            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.07] hover:text-white"
          >
            <span className="font-mono text-[11px]">.json</span>
          </button>
        </div>
      </div>

      {/* Conversation Turns */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="transcript-scroll flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5"
      >
        {visibleTurns.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center text-center text-sm text-zinc-500">
            <p>No matching lines found.</p>
            {(searchQuery || filteredSpeakerId) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  onClearSpeakerFilter();
                }}
                className="mt-2 text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          visibleTurns.map((turn) => {
            const speaker = speakersById[turn.speakerId] || {
              id: turn.speakerId,
              label: "Speaker",
              colorKey: "indigo" as const,
              wordCount: turn.words.length,
              speakingTime: turn.end - turn.start,
            };
            const theme = SPEAKER_THEMES[speaker.colorKey];
            const isActiveTurn = turn.id === activeTurnId;
            const adSegment = findOverlappingAd(
              turn,
              transcript.sponsoredSegments || []
            );

            return (
              <div
                key={turn.id}
                ref={(el) => {
                  if (el) turnRefs.current.set(turn.id, el);
                  else turnRefs.current.delete(turn.id);
                }}
                className={`group relative rounded-2xl border p-4 transition-all duration-200 ${
                  isActiveTurn
                    ? `${theme.activeCardBg} ${theme.activeCardBorder} shadow-lg shadow-black/25`
                    : adSegment
                      ? "border-amber-500/20 bg-amber-500/[0.03] opacity-75 hover:opacity-100"
                      : "border-white/[0.05] bg-white/[0.02] hover:border-white/[0.1] hover:bg-white/[0.035]"
                }`}
              >
                {/* Glowing Left Rail */}
                <div
                  className={`absolute top-3 bottom-3 left-0 w-1 rounded-r-full transition-all duration-200 ${
                    isActiveTurn ? `${theme.activeBar} opacity-100` : "opacity-0"
                  }`}
                />

                {/* Speaker Header */}
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ring-1 transition ${
                        theme.avatarBg
                      } ${theme.avatarText} ${
                        isActiveTurn
                          ? `${theme.avatarRing} scale-105 ring-2`
                          : "ring-white/10"
                      }`}
                    >
                      {getSpeakerInitials(speaker.label)}
                    </div>

                    {editingTurnId === turn.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={editingDraft}
                        onChange={(e) => setEditingDraft(e.target.value)}
                        onBlur={() => commitInlineRename(speaker.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitInlineRename(speaker.id);
                          if (e.key === "Escape") setEditingTurnId(null);
                        }}
                        className="rounded-md border border-indigo-400/50 bg-zinc-900 px-2 py-0.5 text-xs font-semibold text-white outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onDoubleClick={() => {
                          setEditingTurnId(turn.id);
                          setEditingDraft(speaker.label);
                        }}
                        title="Double-click to rename speaker"
                        className={`text-left text-xs font-semibold tracking-wide transition hover:underline ${
                          isActiveTurn ? theme.badgeText : "text-zinc-300"
                        }`}
                      >
                        {speaker.label}
                      </button>
                    )}

                    {speaker.role && (
                      <span className="hidden rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-zinc-500 sm:inline">
                        {speaker.role}
                      </span>
                    )}

                    {adSegment && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        <ShieldAlert className="h-2.5 w-2.5" />
                        {adSegment.brand ? `Ad · ${adSegment.brand}` : "Sponsored / Ad"}
                      </span>
                    )}

                    {isActiveTurn && (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${theme.badgeBg} ${theme.badgeText}`}
                      >
                        <span className="flex h-2.5 items-end gap-[2px]">
                          <span
                            className={`w-[2px] rounded-full ${theme.dot} ${
                              isPlaying ? "eq-bar-1 h-full" : "h-1.5"
                            }`}
                          />
                          <span
                            className={`w-[2px] rounded-full ${theme.dot} ${
                              isPlaying ? "eq-bar-2 h-full" : "h-2"
                            }`}
                          />
                          <span
                            className={`w-[2px] rounded-full ${theme.dot} ${
                              isPlaying ? "eq-bar-3 h-full" : "h-1"
                            }`}
                          />
                        </span>
                        {isPlaying ? "Speaking" : "Active"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {adSegment && (
                      <button
                        type="button"
                        onClick={() => onSeekToTime(adSegment.end + 0.1)}
                        title={`Skip past ad to ${formatTimestamp(adSegment.end)}`}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
                      >
                        Skip ad <SkipForward className="h-2.5 w-2.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onSeekToTurn(turn)}
                      title="Jump to this turn"
                      className="rounded-md px-2 py-0.5 font-mono text-[11px] text-zinc-500 transition hover:bg-white/[0.08] hover:text-zinc-200"
                    >
                      {formatTimestamp(turn.start)}
                    </button>
                  </div>
                </div>

                {/* Words Paragraph with Pop-Out Highlighting */}
                <p className="text-[15px] leading-[1.85] tracking-[-0.005em]">
                  {turn.words.map((word) => {
                    const isActiveWord = word.id === activeWordId;
                    const isSpokenInActiveTurn =
                      isActiveTurn && !isActiveWord && word.end <= currentTime;
                    const isSearchMatch =
                      normalizedQuery.length > 0 &&
                      word.text.toLowerCase().includes(normalizedQuery);

                    let wordClass =
                      "inline cursor-pointer rounded-md px-[2.5px] py-[1px] transition-colors duration-100 ";

                    if (isActiveWord) {
                      wordClass += `word-active-pop font-semibold ${theme.wordPopBg} ${theme.wordPopText} ${theme.wordPopShadow} mx-[1px] px-1.5`;
                    } else if (isSearchMatch) {
                      wordClass +=
                        "bg-amber-400/25 font-medium text-amber-200 ring-1 ring-amber-400/40";
                    } else if (isActiveTurn) {
                      wordClass += isSpokenInActiveTurn
                        ? "text-zinc-100 hover:bg-white/10"
                        : "text-zinc-400 hover:bg-white/10 hover:text-zinc-200";
                    } else {
                      wordClass +=
                        "text-zinc-300/90 hover:bg-white/[0.08] hover:text-white";
                    }

                    return (
                      <span key={word.id}>
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={() => onSeekToWord(word)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSeekToWord(word);
                            }
                          }}
                          title={`Jump to ${formatTimestamp(word.start)}`}
                          className={wordClass}
                        >
                          {word.text}
                        </span>{" "}
                      </span>
                    );
                  })}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Floating Jump-to-Live Button */}
      {userScrolledAway && activeTurnId && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
          <button
            type="button"
            onClick={jumpToLive}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-indigo-400/40 bg-indigo-600/95 px-4 py-2 text-xs font-semibold text-white shadow-xl shadow-indigo-950/60 backdrop-blur transition hover:scale-[1.03] hover:bg-indigo-500"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            Jump to live speaker
          </button>
        </div>
      )}
    </div>
  );
}
