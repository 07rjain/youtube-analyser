"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown, Check, ChevronDown, Download, Eye, Pencil, Play, Search, SkipForward, X,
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
  isVisible: boolean;
  activeTurnId: string | null;
  activeWordId: string | null;
  filteredSpeakerId: string | null;
  autoFollow: boolean;
  onChangeAutoFollow: (follow: boolean) => void;
  onSelectSpeaker: (id: string | null) => void;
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

function getReadingTop(container: HTMLDivElement, isMobile: boolean) {
  if (!isMobile) return container.getBoundingClientRect().top;
  const player = document.querySelector(".player-card")?.getBoundingClientRect();
  const toolbar = container.previousElementSibling?.getBoundingClientRect();
  const tabs = container.closest(".reading-panel")?.querySelector(".reader-controls")?.getBoundingClientRect();
  const tabsBottom = tabs && tabs.top < window.innerHeight * 0.4 ? tabs.bottom : 0;
  const playerBottom = player && player.top < 150 ? player.bottom : 0;
  const toolbarBottom = toolbar && toolbar.top < window.innerHeight * 0.4 ? toolbar.bottom : 0;
  return Math.max(playerBottom, toolbarBottom, tabsBottom, 0);
}

export function TranscriptViewer({
  transcript,
  speakersById,
  currentTime,
  isPlaying,
  isVisible,
  activeTurnId,
  activeWordId,
  filteredSpeakerId,
  autoFollow,
  onChangeAutoFollow,
  onSelectSpeaker,
  onSeekToWord,
  onSeekToTurn,
  onSeekToTime,
  onRenameSpeaker,
}: TranscriptViewerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const turnRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastProgrammaticScrollRef = useRef(0);
  const exportRef = useRef<HTMLDetailsElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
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

  const moveToActiveTurn = useCallback((force = false) => {
    const container = scrollRef.current;
    const turn = activeTurnId ? turnRefs.current.get(activeTurnId) : null;
    if (!container?.clientHeight || !turn) return;

    const turnBox = turn.getBoundingClientRect();
    const isMobile = window.matchMedia("(max-width: 639px)").matches;
    const containerBox = container.getBoundingClientRect();
    const visibleTop = getReadingTop(container, isMobile);
    const visibleBottom = isMobile ? window.innerHeight : containerBox.bottom;
    if (!force && turnBox.top >= visibleTop + 8 && turnBox.bottom <= visibleBottom - 16) return;

    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    lastProgrammaticScrollRef.current = Date.now();
    const offset = turnBox.top - visibleTop - 16;
    if (isMobile) window.scrollBy({ top: offset, behavior });
    else container.scrollBy({ top: offset, behavior });
  }, [activeTurnId]);

  useEffect(() => {
    if (isVisible) setUserScrolledAway(false);
  }, [isVisible]);

  useEffect(() => {
    if (isVisible && autoFollow && isPlaying && !userScrolledAway && !normalizedQuery) moveToActiveTurn();
  }, [autoFollow, isPlaying, isVisible, normalizedQuery, userScrolledAway, moveToActiveTurn]);

  const handleScroll = useCallback(() => {
    if (Date.now() - lastProgrammaticScrollRef.current < 600) return;
    if (!isPlaying || !autoFollow || !activeTurnId) return;

    const container = scrollRef.current;
    const turn = turnRefs.current.get(activeTurnId);
    if (!container?.clientHeight || !turn) return;
    const bounds = container.getBoundingClientRect();
    const turnBounds = turn.getBoundingClientRect();
    const isMobile = window.matchMedia("(max-width: 639px)").matches;
    const top = getReadingTop(container, isMobile);
    const bottom = isMobile ? window.innerHeight : bounds.bottom;
    const hiddenHeight = Math.max(0, top - turnBounds.top) + Math.max(0, turnBounds.bottom - bottom);
    if (hiddenHeight > Math.min(42, turnBounds.height / 2)) setUserScrolledAway(true);
  }, [activeTurnId, autoFollow, isPlaying]);

  useEffect(() => {
    if (!isPlaying || !autoFollow) return;
    const onPageScroll = () => {
      if (window.matchMedia("(max-width: 639px)").matches) handleScroll();
    };
    window.addEventListener("scroll", onPageScroll, { passive: true });
    return () => window.removeEventListener("scroll", onPageScroll);
  }, [autoFollow, handleScroll, isPlaying]);

  const jumpToLive = () => {
    setUserScrolledAway(false);
    onChangeAutoFollow(true);
    moveToActiveTurn(true);
  };

  const buildMarkdown = () => {
    const source = transcript.model === "demo" ? "TubeScript demo" : transcript.socialSource?.url ?? `https://www.youtube.com/watch?v=${transcript.videoId}`;
    const header = `# ${transcript.title}\nChannel: ${transcript.channel}\nSource: ${source}\n\n`;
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

  const closeExport = () => {
    const menu = exportRef.current;
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus();
  };

  return (
    <section className="relative flex h-full flex-col" aria-label="Video transcript">
      {transcript.transcriptMode === "visual" && (
        <p className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-sm text-muted">
          <Eye size={16} className="shrink-0 text-accent" aria-hidden="true" />
          This video has no speech. Read the scene descriptions below.
        </p>
      )}

      <div className="transcript-tools">
        <div className="transcript-search">
          <div className="relative min-w-0 flex-1">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input type="search" aria-label="Search transcript" value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search"
              className="w-full rounded-lg border border-line bg-canvas py-2.5 pr-8 pl-9 text-base placeholder:text-muted focus:border-accent"
            />
            {searchQuery && (
              <button type="button" aria-label="Clear search" onClick={() => setSearchQuery("")}
                className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-lg text-muted hover:text-ink">
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>
          {transcript.transcriptMode !== "visual" && (
            <label className="speaker-select relative min-w-0">
              <select aria-label="Filter by speaker" value={filteredSpeakerId ?? ""}
                onChange={(event) => onSelectSpeaker(event.target.value || null)}
                className="min-h-11 max-w-[136px] appearance-none truncate rounded-md border border-line pr-7 pl-2.5 text-[13px] font-semibold text-muted">
                <option value="">All speakers</option>
                {Object.values(speakersById).map((speaker) => (
                  <option value={speaker.id} key={speaker.id}>{speaker.label}</option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-muted" />
            </label>
          )}
        </div>

        <label className="transcript-follow ml-auto flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-1 text-[13px] font-semibold text-muted">
          <input type="checkbox" className="switch-input" checked={autoFollow} aria-label="Follow playback" onChange={(event) => {
            onChangeAutoFollow(event.target.checked);
            if (event.target.checked) setUserScrolledAway(false);
          }} />
          <span className="follow-label">Follow<span className="follow-playback-word"> playback</span></span>
        </label>

        <details className="relative shrink-0" ref={exportRef}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && event.currentTarget.open) closeExport();
          }}
        >
          <summary className="button-plain" aria-label="Export transcript">
            {copied ? <Check size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
            <span className="">{copied ? "Copied" : "Export"}</span>
          </summary>
          <div className="export-popover">
            <button type="button" onClick={() => { void handleCopy(); closeExport(); }}>Copy transcript</button>
            <button type="button" onClick={() => { handleDownload("md"); closeExport(); }}>Download Markdown</button>
            <button type="button" onClick={() => { handleDownload("json"); closeExport(); }}>Download timed JSON</button>
          </div>
        </details>

        {filteredSpeakerId && (
          <button type="button" className="speaker-filter-chip button-quiet" onClick={() => onSelectSpeaker(null)}>
            {speakersById[filteredSpeakerId]?.label ?? "Speaker filter"} <X size={14} aria-hidden="true" />
          </button>
        )}
        {normalizedQuery && <span role="status" className="col-span-full pb-1 text-xs text-muted">
          {visibleTurns.length} matching {visibleTurns.length === 1 ? "turn" : "turns"}
        </span>}
      </div>

      <div ref={scrollRef} onScroll={handleScroll} className="cue-list transcript-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-b-[18px] px-3 sm:px-5">
        {visibleTurns.length === 0 ? (
          <div className="grid min-h-44 content-center justify-items-center gap-2 text-center">
            <p className="text-sm text-muted">No matching lines.</p>
            <button type="button" className="button-quiet" onClick={() => { setSearchQuery(""); onSelectSpeaker(null); }}>Clear filters</button>
          </div>
        ) : visibleTurns.map((turn) => {
          const speaker = speakersById[turn.speakerId] || { label: "Speaker", colorKey: "indigo" as const };
          const theme = SPEAKER_THEMES[speaker.colorKey];
          const isActive = turn.id === activeTurnId;
          const ad = findOverlappingAd(turn, transcript.sponsoredSegments || []);

          let textOffset = 0;
          const text = turn.words.map((word) => word.text).join(" ").toLowerCase();
          return (
            <div key={turn.id}
              ref={(element) => { if (element) turnRefs.current.set(turn.id, element); else turnRefs.current.delete(turn.id); }}
              className={`transcript-turn ${isActive ? `${theme.activeCardBg} ${theme.activeCardBorder}` : ""}`}
              data-active={isActive || undefined}
              data-sponsor={Boolean(ad) || undefined}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold ${theme.avatarBg} ${theme.avatarText}`} aria-hidden="true">
                    {getSpeakerInitials(speaker.label)}
                  </span>
                  {editingTurnId === turn.id ? (
                    <input type="text" aria-label="Speaker name" autoFocus value={editingDraft}
                      onChange={(event) => setEditingDraft(event.target.value)}
                      onBlur={() => commitInlineRename(turn.speakerId)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") commitInlineRename(turn.speakerId);
                        if (event.key === "Escape") setEditingTurnId(null);
                      }}
                      className="max-w-40 rounded-md border border-line bg-white px-2 py-1 text-sm font-bold"
                    />
                  ) : (
                    <button type="button" title="Rename speaker" aria-label={`Rename ${speaker.label}`}
                      className="group flex min-h-9 min-w-0 items-center gap-1.5 rounded px-1 text-sm font-bold"
                      onClick={() => { setEditingTurnId(turn.id); setEditingDraft(speaker.label); }}
                    >
                      <span className="truncate">{speaker.label}</span>
                      <Pencil size={12} aria-hidden="true" className="shrink-0 text-muted opacity-0 group-focus-visible:opacity-100 group-hover:opacity-100" />
                    </button>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {ad && (
                    <button type="button" className="inline-flex min-h-10 items-center gap-1 rounded-md bg-[#f7dfb4] px-2 text-xs font-bold text-[#5b330c] hover:bg-[#f3d09a]"
                      onClick={() => onSeekToTime(ad.end + 0.1)} title={ad.brand ? `Skip ${ad.brand} sponsor segment` : "Skip sponsor segment"}>
                      <SkipForward size={14} aria-hidden="true" /> Skip sponsor
                    </button>
                  )}
                  <button type="button" onClick={() => onSeekToTurn(turn)}
                    aria-label={`Jump to ${formatTimestamp(turn.start)}`} title="Jump to this time"
                    className="inline-flex min-h-10 items-center gap-1 rounded-md bg-accent-soft px-2 font-mono text-[13px] font-semibold text-accent hover:bg-[#ded6fa]">
                    <Play size={11} fill="currentColor" aria-hidden="true" /> {formatTimestamp(turn.start)}
                  </button>
                </div>
              </div>

              <p className="mt-1 text-[15px] leading-[1.7] wrap-anywhere sm:pl-9">
                {turn.words.map((word, index) => {
                  const wordStart = textOffset;
                  const wordEnd = wordStart + word.text.length;
                  textOffset = wordEnd + 1;
                  const matchStart = normalizedQuery ? text.indexOf(normalizedQuery, Math.max(0, wordStart - normalizedQuery.length + 1)) : -1;
                  const isMatch = matchStart !== -1 && matchStart < wordEnd && matchStart + normalizedQuery.length > wordStart;
                  const isCurrent = word.id === activeWordId;
                  return (
                    <span key={word.id}>
                      <span role="button" tabIndex={index === 0 ? 0 : -1} data-transcript-word
                        aria-label={`${word.text}, ${formatTimestamp(word.start)}`}
                        onClick={() => onSeekToWord(word)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onSeekToWord(word);
                          } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                            event.preventDefault();
                            const words = event.currentTarget.closest("p")?.querySelectorAll<HTMLElement>("[data-transcript-word]");
                            words?.[index + (event.key === "ArrowRight" ? 1 : -1)]?.focus();
                          }
                        }}
                        title={`Jump to ${formatTimestamp(word.start)}`}
                        className={`transcript-word ${isCurrent ? "transcript-word-current" : isMatch ? "bg-amber-100 text-amber-950" : ""}`}
                      >
                        {word.text}
                      </span>{" "}
                    </span>
                  );
                })}
              </p>
            </div>
          );
        })}
      </div>

      {isVisible && userScrolledAway && activeTurnId && !normalizedQuery && (
        window.matchMedia("(max-width: 639px)").matches
          ? createPortal(
              <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center">
                <button type="button" onClick={jumpToLive} className="button-primary pointer-events-auto shadow-lg">
                  <ArrowDown size={16} aria-hidden="true" /> Return to playback
                </button>
              </div>,
              document.body
            )
          : <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
              <button type="button" onClick={jumpToLive} className="button-primary pointer-events-auto shadow-lg">
                <ArrowDown size={16} aria-hidden="true" /> Return to playback
              </button>
            </div>
      )}
    </section>
  );
}
