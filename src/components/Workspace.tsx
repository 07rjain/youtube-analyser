"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AudioLines,
  ChevronDown,
  Download,
  ExternalLink,
  FastForward,
  FileText,
  Loader2,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ApiKeyModal } from "./ApiKeyModal";
import { SpeakerSidebar } from "./SpeakerSidebar";
import { SponsorSegmentsCard } from "./SponsorSegmentsCard";
import { TranscriptPreview } from "./TranscriptPreview";
import { TranscriptViewer } from "./TranscriptViewer";
import { UrlInputBar } from "./UrlInputBar";
import { VideoChatPanel } from "./VideoChatPanel";
import {
  YouTubePlayer,
  type ActiveClipReelView,
  type YouTubePlayerHandle,
} from "./YouTubePlayer";
import {
  evaluateClipPlaybackTick,
  normalizeClips,
  resolveAutoPlayReel,
  resolveSponsorDuringReel,
  type ClipArrivalLock,
} from "@/lib/clip-reel";
import { DEFAULT_GEMINI_MODELS, DEFAULT_MODEL_ID } from "@/lib/model-presets";
import { parseSocialVideo } from "@/lib/social-video";
import { answerDemoQuestion } from "@/lib/demo";
import type {
  ApiStatusResponse,
  ChatMessage,
  ChatResponseBody,
  GeminiModelId,
  GeminiModelOption,
  PlayerAction,
  SpeakerInfo,
  SponsoredSegment,
  TranscriptResponse,
  TranscriptTurn,
  TranscriptWord,
  VideoClip,
} from "@/types/transcript";

interface ActiveClipReelState extends ActiveClipReelView {
  messageId: string | null;
}

const STORAGE_GEMINI_KEY = "tubescript_gemini_key";
const STORAGE_GEMINI_MODEL = "tubescript_gemini_model";

/**
 * O(log n) lookup for active turn & active word at playback timestamp.
 */
function findActiveIndices(
  turns: TranscriptTurn[],
  time: number
): {
  turnId: string | null;
  wordId: string | null;
  speakerId: string | null;
} {
  if (turns.length === 0) {
    return { turnId: null, wordId: null, speakerId: null };
  }

  let lo = 0;
  let hi = turns.length - 1;
  let candidateIdx = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (turns[mid].start <= time + 0.08) {
      candidateIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (candidateIdx === -1) {
    return { turnId: null, wordId: null, speakerId: null };
  }

  const turn = turns[candidateIdx];
  if (time > turn.end + 0.45) {
    return { turnId: null, wordId: null, speakerId: null };
  }

  const words = turn.words;
  let wLo = 0;
  let wHi = words.length - 1;
  let wIdx = -1;

  while (wLo <= wHi) {
    const mid = (wLo + wHi) >> 1;
    if (words[mid].start <= time + 0.05) {
      wIdx = mid;
      wLo = mid + 1;
    } else {
      wHi = mid - 1;
    }
  }

  const activeWord =
    wIdx >= 0 && time <= words[wIdx].end + 0.2 ? words[wIdx] : null;

  return {
    turnId: turn.id,
    wordId: activeWord?.id ?? null,
    speakerId: turn.speakerId,
  };
}

export function Workspace() {
  const videoOptionsRef = useRef<HTMLDialogElement>(null);
  const sheetDragStart = useRef<number | null>(null);
  const videoHeadingRef = useRef<HTMLHeadingElement>(null);
  const chatController = useRef<AbortController | null>(null);
  const analysisController = useRef<AbortController | null>(null);
  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const workspaceGridRef = useRef<HTMLDivElement>(null);
  const searchAnchorRef = useRef<HTMLDivElement>(null);

  const [url, setUrl] = useState("");
  const [model, setModel] = useState<GeminiModelId>(DEFAULT_MODEL_ID);
  const [models, setModels] = useState<GeminiModelOption[]>(DEFAULT_GEMINI_MODELS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingKeyError, setMissingKeyError] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptResponse | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => { if (mediaUrl) URL.revokeObjectURL(mediaUrl); };
  }, [mediaUrl]);

  useEffect(() => () => analysisController.current?.abort(), []);

  // Playback sync
  const [currentTime, setCurrentTime] = useState(0);
  const [compactPlayer, setCompactPlayer] = useState(false);
  const [showSearchShortcut, setShowSearchShortcut] = useState(false);
  const [autoFollow, setAutoFollow] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);

  // Right pane tab: Live Transcript vs AI Chat
  const [rightTab, setRightTab] = useState<"transcript" | "chat">("transcript");

  // AI Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [autoControlPlayer, setAutoControlPlayer] = useState(true);

  // AI Clip Reel auto-run state
  const [activeReel, setActiveReel] = useState<ActiveClipReelState | null>(null);
  const activeReelRef = useRef<ActiveClipReelState | null>(null);
  activeReelRef.current = activeReel;
  const [playerDuration, setPlayerDuration] = useState(0);
  const awaitingArrivalRef = useRef<ClipArrivalLock | null>(null);
  const lastTimeWasSyntheticRef = useRef(false);

  // Auto-skip ads state
  const [autoSkipAds, setAutoSkipAds] = useState(true);
  const [skippedAdToast, setSkippedAdToast] = useState<{
    ad: SponsoredSegment;
    savedSeconds: number;
  } | null>(null);
  const skippedAdIdsRef = useRef<Set<string>>(new Set());
  const bypassedAdIdsRef = useRef<Set<string>>(new Set());

  // Speakers
  const [speakerRenames, setSpeakerRenames] = useState<Record<string, string>>(
    {}
  );
  const [filteredSpeakerId, setFilteredSpeakerId] = useState<string | null>(
    null
  );

  // API key
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false);
  const [hasEnvKey, setHasEnvKey] = useState(false);
  const [geminiApiKey, setGeminiApiKey] = useState("");

  const refreshLiveModels = useCallback(async (keyOverride?: string) => {
    try {
      const res = await fetch("/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geminiApiKey: keyOverride || undefined }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        models?: GeminiModelOption[];
      };
      if (Array.isArray(data.models) && data.models.length > 0) {
        setModels(data.models);
        setModel((prev) =>
          data.models!.some((m) => m.id === prev) ? prev : data.models![0].id
        );
      }
    } catch {
      // Keep default Gemini 4 models
    }
  }, []);

  useEffect(() => {
    let storedKey = "";
    try {
      // Persist in localStorage across refreshes & new tabs (migrate any old sessionStorage key)
      storedKey =
        localStorage.getItem(STORAGE_GEMINI_KEY) ||
        sessionStorage.getItem(STORAGE_GEMINI_KEY) ||
        "";
      if (storedKey && !localStorage.getItem(STORAGE_GEMINI_KEY)) {
        localStorage.setItem(STORAGE_GEMINI_KEY, storedKey);
      }
      setGeminiApiKey(storedKey);

      const storedModel = localStorage.getItem(STORAGE_GEMINI_MODEL);
      if (storedModel) {
        setModel(storedModel);
      }
    } catch {
      // Storage unavailable
    }

    fetch("/api/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ApiStatusResponse | null) => {
        if (data) {
          setHasEnvKey(data.hasEnvGeminiKey);
          if (storedKey || data.hasEnvGeminiKey) {
            refreshLiveModels(storedKey);
          }
        }
      })
      .catch(() => {});
  }, [refreshLiveModels]);

  const handleModelChange = useCallback((nextModel: GeminiModelId) => {
    setModel(nextModel);
    try {
      localStorage.setItem(STORAGE_GEMINI_MODEL, nextModel);
    } catch {
      // ignore
    }
  }, []);

  const handleSaveKey = (key: string) => {
    setGeminiApiKey(key);
    if (key) {
      setMissingKeyError(false);
      setError(null);
      refreshLiveModels(key);
    } else if (!hasEnvKey) {
      setModels(DEFAULT_GEMINI_MODELS);
    }
    try {
      if (key) {
        localStorage.setItem(STORAGE_GEMINI_KEY, key);
        sessionStorage.removeItem(STORAGE_GEMINI_KEY);
      } else {
        localStorage.removeItem(STORAGE_GEMINI_KEY);
        sessionStorage.removeItem(STORAGE_GEMINI_KEY);
      }
    } catch {
      // ignore
    }
  };

  const hasGeminiKey = Boolean(geminiApiKey || hasEnvKey);

  const effectiveDuration = Math.max(transcript?.duration || 0, playerDuration);

  const stopClipReel = useCallback(() => {
    awaitingArrivalRef.current = null;
    setActiveReel(null);
  }, []);

  const startClipReel = useCallback(
    (
      rawClips: VideoClip[],
      opts?: {
        messageId?: string | null;
        startIndex?: number;
        reason?: string;
        autoPlay?: boolean;
      }
    ) => {
      const normalized = normalizeClips(rawClips, {
        duration: effectiveDuration,
        preserveOrder: true,
        turns: transcript?.turns,
      });
      if (normalized.length === 0) return;

      const idx = Math.max(
        0,
        Math.min(opts?.startIndex ?? 0, normalized.length - 1)
      );
      const target = normalized[idx];
      awaitingArrivalRef.current = {
        clipIndex: idx,
        targetStart: target.start,
        targetEnd: target.end,
        initiatedAt: Date.now(),
      };
      setActiveReel({
        messageId: opts?.messageId ?? null,
        clips: normalized,
        activeIndex: idx,
        status: "active",
        reason: opts?.reason,
      });
      playerRef.current?.seekTo(target.start, opts?.autoPlay ?? true);
    },
    [effectiveDuration, transcript]
  );

  const jumpToReelClip = useCallback((index: number) => {
    const prev = activeReelRef.current;
    if (!prev || index < 0 || index >= prev.clips.length) return;
    const target = prev.clips[index];
    awaitingArrivalRef.current = {
      clipIndex: index,
      targetStart: target.start,
      targetEnd: target.end,
      initiatedAt: Date.now(),
    };
    setActiveReel({ ...prev, activeIndex: index, status: "active" });
    playerRef.current?.seekTo(target.start, true);
  }, []);

  const continueAfterReel = useCallback(() => {
    awaitingArrivalRef.current = null;
    setActiveReel(null);
    playerRef.current?.play();
  }, []);

  const handlePlayerEnded = useCallback(() => {
    const prev = activeReelRef.current;
    if (!prev || prev.status !== "active") return;
    if (prev.activeIndex + 1 < prev.clips.length) {
      const nextIndex = prev.activeIndex + 1;
      const nextClip = prev.clips[nextIndex];
      awaitingArrivalRef.current = {
        clipIndex: nextIndex,
        targetStart: nextClip.start,
        targetEnd: nextClip.end,
        initiatedAt: Date.now(),
      };
      setActiveReel({ ...prev, activeIndex: nextIndex, status: "active" });
      playerRef.current?.seekTo(nextClip.start, true);
      return;
    }
    awaitingArrivalRef.current = null;
    setActiveReel({ ...prev, status: "completed" });
  }, []);

  const handleUserSeek = useCallback(
    (seconds: number) => {
      if (!activeReel) return;
      if (activeReel.status === "completed") {
        stopClipReel();
        return;
      }
      const clip = activeReel.clips[activeReel.activeIndex];
      if (!clip || seconds < clip.start - 2 || seconds > clip.end + 1) {
        stopClipReel();
      } else {
        // User scrubbed inside the active clip: clear any pending arrival lock
        awaitingArrivalRef.current = null;
      }
    },
    [activeReel, stopClipReel]
  );

  const handleUserPlay = useCallback(() => {
    if (activeReel?.status === "completed") {
      stopClipReel();
    }
  }, [activeReel, stopClipReel]);

  const handleTimeUpdate = useCallback(
    (time: number, meta?: { synthetic?: boolean }) => {
      lastTimeWasSyntheticRef.current = Boolean(meta?.synthetic);
      setCurrentTime(time);
    },
    []
  );

  // Auto-advance between AI-suggested clips and pause after the final clip
  useEffect(() => {
    if (!activeReel || activeReel.status !== "active" || !isPlaying) return;
    if (lastTimeWasSyntheticRef.current) return;

    const decision = evaluateClipPlaybackTick({
      clips: activeReel.clips,
      activeIndex: activeReel.activeIndex,
      awaitingArrival: awaitingArrivalRef.current,
      currentTime,
      isPlaying,
      now: Date.now(),
    });

    if (decision.action === "arrived") {
      awaitingArrivalRef.current = null;
    } else if (decision.action === "advance") {
      const nextClip = activeReel.clips[decision.nextIndex];
      if (!nextClip) return;
      awaitingArrivalRef.current = {
        clipIndex: decision.nextIndex,
        targetStart: nextClip.start,
        targetEnd: nextClip.end,
        initiatedAt: Date.now(),
      };
      setActiveReel((prev) =>
        prev ? { ...prev, activeIndex: decision.nextIndex, status: "active" } : null
      );
      playerRef.current?.seekTo(nextClip.start, true);
    } else if (decision.action === "complete") {
      awaitingArrivalRef.current = null;
      setActiveReel((prev) => (prev ? { ...prev, status: "completed" } : null));
      playerRef.current?.pause();
    }
  }, [activeReel, currentTime, isPlaying]);

  // Auto-skip sponsor/ad segments when playing (coordinated with active clip reels)
  useEffect(() => {
    if (!transcript || !isPlaying || !autoSkipAds) return;
    if (awaitingArrivalRef.current) return;
    const ads = transcript.sponsoredSegments || [];
    if (ads.length === 0) return;

    const activeClip =
      activeReel?.status === "active"
        ? activeReel.clips[activeReel.activeIndex] ?? null
        : null;

    for (const ad of ads) {
      if (bypassedAdIdsRef.current.has(ad.id)) continue;
      if (currentTime >= ad.start && currentTime < ad.end - 0.35) {
        const mode = resolveSponsorDuringReel(ad, activeClip);
        if (mode === "bypass") continue;
        if (mode === "advance_clip" && activeReel) {
          if (activeReel.activeIndex + 1 < activeReel.clips.length) {
            jumpToReelClip(activeReel.activeIndex + 1);
          } else {
            awaitingArrivalRef.current = null;
            setActiveReel((prev) => (prev ? { ...prev, status: "completed" } : null));
            playerRef.current?.pause();
          }
          break;
        }

        if (skippedAdIdsRef.current.has(ad.id)) continue;
        skippedAdIdsRef.current.add(ad.id);

        const savedSeconds = Math.max(1, Math.round(ad.end - ad.start));
        playerRef.current?.seekTo(ad.end + 0.15, true);
        setSkippedAdToast({ ad, savedSeconds });

        // Reset skip lock after 4s so scrubbing back later still auto-skips unless bypassed
        setTimeout(() => {
          skippedAdIdsRef.current.delete(ad.id);
        }, 4000);
        break;
      }
    }
  }, [transcript, isPlaying, autoSkipAds, currentTime, activeReel, jumpToReelClip]);

  // Auto-dismiss skipped-ad toast after 6s
  useEffect(() => {
    if (!skippedAdToast) return;
    const timer = setTimeout(() => setSkippedAdToast(null), 6000);
    return () => clearTimeout(timer);
  }, [skippedAdToast]);

  const runTranscribe = useCallback(
    async (opts?: {
      overrideUrl?: string;
      demo?: boolean;
      forceRefresh?: boolean;
    }) => {
      if (analysisController.current) return;
      const isDemo = Boolean(opts?.demo);
      const targetUrl = opts?.overrideUrl !== undefined ? opts.overrideUrl : url;

      if (!isDemo && !targetUrl.trim()) {
        setError("Paste a public video link to transcribe.");
        setMissingKeyError(false);
        return;
      }

      const socialVideo = !isDemo && parseSocialVideo(targetUrl);
      if (!isDemo && !hasGeminiKey) {
        setApiKeyModalOpen(true);
        setMissingKeyError(true);
        setError("Add your Gemini API key to transcribe videos.");
        return;
      }

      const controller = new AbortController();
      analysisController.current = controller;
      setLoading(true);
      setError(null);
      setMissingKeyError(false);

      try {
        const res = await fetch("/api/transcript", {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            Accept: socialVideo ? "multipart/form-data" : "application/json",
          },
          body: JSON.stringify({
            url: isDemo ? undefined : targetUrl,
            model,
            demo: isDemo,
            forceRefresh: Boolean(opts?.forceRefresh),
            geminiApiKey: geminiApiKey || undefined,
          }),
        });

        let media: Blob | null = null;
        let data: TranscriptResponse & { error?: string; code?: string };
        if (res.ok && socialVideo) {
          const form = await res.formData();
          const json = form.get("transcript");
          const video = form.get("video");
          if (typeof json !== "string" || !(video instanceof Blob) || video.type !== "video/mp4" || video.size < 8) {
            throw new Error("The video or transcript could not be loaded. Try again.");
          }
          data = JSON.parse(json);
          media = video;
        } else {
          data = await res.json();
        }
        if (controller.signal.aborted) return;

        if (!res.ok) {
          if (data.code === "MISSING_API_KEY") {
            setMissingKeyError(true);
            setApiKeyModalOpen(true);
          }
          throw new Error(data.error || `Request failed (${res.status}).`);
        }

        chatController.current?.abort();
        chatController.current = null;
        setChatLoading(false);
        setMediaUrl(media ? URL.createObjectURL(media) : null);
        setTranscript(data);
        setSpeakerRenames({});
        setFilteredSpeakerId(null);
        setChatMessages([]);
        stopClipReel();
        setPlayerDuration(data.duration || 0);
        setRightTab("transcript");
        setSkippedAdToast(null);
        skippedAdIdsRef.current.clear();
        bypassedAdIdsRef.current.clear();
        setCurrentTime(0);
        setIsPlaying(false);
        setPlaybackRate(1);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Could not transcribe video.");
        }
      } finally {
        if (analysisController.current === controller) {
          analysisController.current = null;
          setLoading(false);
        }
      }
    },
    [url, model, hasGeminiKey, geminiApiKey, stopClipReel]
  );

  useEffect(() => {
    if (transcript) {
      window.scrollTo({ top: 0 });
      videoHeadingRef.current?.focus({ preventScroll: true });
    }
  }, [transcript]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 960px)");
    const closeOnDesktop = () => {
      if (desktop.matches) videoOptionsRef.current?.close();
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  useEffect(() => {
    if (!transcript) return;
    const compactViewport = window.matchMedia("(max-width: 639px) and (min-height: 600px)");
    const updatePlayerSize = () => {
      const titleBottom = videoHeadingRef.current?.parentElement?.getBoundingClientRect().bottom ?? 0;
      const compact = compactViewport.matches && titleBottom < 24;
      setCompactPlayer(compact);
      const playerBottom = workspaceGridRef.current?.querySelector(".player-card")?.getBoundingClientRect().bottom ?? 0;
      const anchorTop = searchAnchorRef.current?.getBoundingClientRect().top ?? Infinity;
      setShowSearchShortcut(compact && anchorTop < playerBottom - 22);
    };
    updatePlayerSize();
    window.addEventListener("scroll", updatePlayerSize, { passive: true });
    compactViewport.addEventListener("change", updatePlayerSize);
    return () => {
      window.removeEventListener("scroll", updatePlayerSize);
      compactViewport.removeEventListener("change", updatePlayerSize);
    };
  }, [transcript]);

  useEffect(() => {
    const grid = workspaceGridRef.current;
    const player = grid?.querySelector(".player-card");
    if (!grid || !player) return;
    const observer = new ResizeObserver(() => {
      grid.style.setProperty("--player-height", `${player.getBoundingClientRect().height}px`);
    });
    observer.observe(player);
    return () => observer.disconnect();
  }, [transcript]);

  // Global keyboard shortcuts when focus is outside controls
  useEffect(() => {
    if (!transcript) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if ((e.target as HTMLElement | null)?.closest(
        'input, textarea, select, button, summary, a, [contenteditable], [role="button"], [role="tab"]'
      )) return;

      if (e.code === "Space") {
        e.preventDefault();
        playerRef.current?.togglePlay();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        playerRef.current?.skip(-5);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        playerRef.current?.skip(5);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [transcript]);

  const speakersWithRenames: SpeakerInfo[] = useMemo(() => {
    if (!transcript) return [];
    return transcript.speakers.map((s) => ({
      ...s,
      label: speakerRenames[s.id] || s.label,
    }));
  }, [transcript, speakerRenames]);

  const speakersById = useMemo(() => {
    const map: Record<string, SpeakerInfo> = {};
    for (const s of speakersWithRenames) map[s.id] = s;
    return map;
  }, [speakersWithRenames]);

  const active = useMemo(() => {
    if (!transcript) {
      return { turnId: null, wordId: null, speakerId: null };
    }
    return findActiveIndices(transcript.turns, currentTime);
  }, [transcript, currentTime]);

  const activeSpeaker = active.speakerId
    ? speakersById[active.speakerId] ?? null
    : null;

  const executePlayerAction = useCallback(
    (action: PlayerAction) => {
      if (action.type === "play_clips" && action.clips?.length) {
        startClipReel(action.clips, { reason: action.reason });
      } else if (action.type === "seek" && typeof action.seconds === "number") {
        stopClipReel();
        playerRef.current?.seekTo(action.seconds, true);
      } else if (action.type === "pause") {
        playerRef.current?.pause();
      } else if (action.type === "play") {
        if (activeReel?.status === "completed") stopClipReel();
        playerRef.current?.play();
      }
    },
    [startClipReel, stopClipReel, activeReel]
  );

  const handleSendChat = useCallback(
    async (
      messageText: string,
      opts?: { forceInspectCurrentFrame?: boolean }
    ) => {
      if (!transcript || !messageText.trim() || chatController.current) return;

      if (!hasGeminiKey) {
        setApiKeyModalOpen(true);
        setMissingKeyError(true);
        setError("Add your Gemini API key to chat with this video.");
        return;
      }

      setRightTab("chat");
      setError(null);

      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        content: messageText.trim(),
        createdAt: Date.now(),
      };

      const prevHistory = chatMessages.slice(-16).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setChatMessages((prev) => [...prev, userMsg]);
      setChatLoading(true);
      const controller = new AbortController();
      chatController.current = controller;

      try {
        const res = await fetch("/api/chat", {
          signal: controller.signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            videoId: transcript.videoId,
            geminiFileName: transcript.socialSource?.geminiFileName,
            title: transcript.title,
            channel: transcript.channel,
            duration: transcript.duration,
            transcriptMode: transcript.transcriptMode,
            isDemo: transcript.model === "demo",
            model,
            geminiApiKey: geminiApiKey || undefined,
            currentTime,
            isPlaying,
            forceInspectCurrentFrame: Boolean(opts?.forceInspectCurrentFrame),
            turns: transcript.turns.map((t) => ({
              speaker: speakersById[t.speakerId]?.label || t.speakerId,
              start: t.start,
              end: t.end,
              text: t.words.map((w) => w.text).join(" "),
            })),
            sponsoredSegments: transcript.sponsoredSegments || [],
            history: prevHistory,
            message: messageText.trim(),
          }),
        });

        const data = (await res.json()) as ChatResponseBody & {
          error?: string;
          code?: string;
        };

        if (controller.signal.aborted) return;

        if (!res.ok) {
          if (data.code === "MISSING_API_KEY") {
            setMissingKeyError(true);
            setApiKeyModalOpen(true);
          }
          throw new Error(data.error || `Chat failed (${res.status}).`);
        }

        const assistantMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: data.answer,
          createdAt: Date.now(),
          citations: data.citations,
          clips: data.clips,
          inspections: data.inspections,
          playerActions: data.playerActions,
          modelUsed: data.modelUsed,
        };

        setChatMessages((prev) => [...prev, assistantMsg]);

        // Execute AI clip reel or player takeover actions automatically when enabled
        if (autoControlPlayer) {
          const resolved = resolveAutoPlayReel(data, {
            duration: effectiveDuration,
            turns: transcript.turns,
            sponsoredSegments: transcript.sponsoredSegments,
          });
          if (resolved.kind === "reel") {
            startClipReel(resolved.clips, {
              messageId: assistantMsg.id,
              startIndex: resolved.startIndex,
              reason: resolved.reason,
            });
          } else if (resolved.kind === "action") {
            executePlayerAction(resolved.action);
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg =
          err instanceof Error ? err.message : "Could not get an AI answer.";
        setChatMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: "assistant",
            content: `Error: ${msg}`,
            createdAt: Date.now(),
          },
        ]);
      } finally {
        if (chatController.current === controller) {
          chatController.current = null;
          setChatLoading(false);
        }
      }
    },
    [
      transcript,
      hasGeminiKey,
      chatMessages,
      model,
      geminiApiKey,
      currentTime,
      isPlaying,
      speakersById,
      autoControlPlayer,
      effectiveDuration,
      startClipReel,
      executePlayerAction,
    ]
  );

  const handleRenameSpeaker = useCallback(
    (speakerId: string, newLabel: string) => {
      setSpeakerRenames((prev) => ({ ...prev, [speakerId]: newLabel }));
    },
    []
  );

  const handleSeekToWord = useCallback(
    (word: TranscriptWord) => {
      stopClipReel();
      playerRef.current?.seekTo(word.start, true);
    },
    [stopClipReel]
  );

  const handleSeekToTurn = useCallback(
    (turn: TranscriptTurn) => {
      stopClipReel();
      playerRef.current?.seekTo(turn.start, true);
    },
    [stopClipReel]
  );

  const handleSeekToTime = useCallback(
    (seconds: number, autoPlay = true) => {
      stopClipReel();
      playerRef.current?.seekTo(seconds, autoPlay);
    },
    [stopClipReel]
  );

  const handleDemoQuestion = (question: string) => {
    if (transcript?.model !== "demo") return;
    const response = answerDemoQuestion(question, transcript, speakersById);
    const now = Date.now();
    const assistantId = `demo_a_${now}`;

    setChatMessages((messages) => [
      ...messages,
      { id: `demo_q_${now}`, role: "user", content: question, createdAt: now },
      {
        id: assistantId,
        role: "assistant",
        createdAt: now,
        ...response,
      },
    ]);

    if (autoControlPlayer && response.playerActions?.length) {
      const resolved = resolveAutoPlayReel(response, {
        duration: effectiveDuration,
        turns: transcript.turns,
        sponsoredSegments: transcript.sponsoredSegments,
      });
      if (resolved.kind === "reel") {
        startClipReel(resolved.clips, {
          messageId: assistantId,
          startIndex: resolved.startIndex,
          reason: resolved.reason,
        });
      }
    }
  };

  const activeCaptionWords = useMemo(() => {
    if (!transcript || !active.wordId) return [];
    const words = transcript.turns.find((turn) => turn.id === active.turnId)?.words;
    if (!words) return [];
    const index = words.findIndex((word) => word.id === active.wordId);
    if (index < 0) return [];
    const start = Math.floor(index / 7) * 7;
    return words.slice(start, start + 7);
  }, [transcript, active.turnId, active.wordId]);

  const focusTranscriptSearch = () => {
    const grid = workspaceGridRef.current;
    const search = grid?.querySelector<HTMLInputElement>(".transcript-search input");
    const toolbar = grid?.querySelector(".transcript-tools");
    const tabs = grid?.querySelector(".reader-controls");
    if (!search || !toolbar || !tabs) return;
    const offset = toolbar.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom;
    if (offset < 0) window.scrollBy({ top: offset - 6, behavior: "instant" });
    search.focus({ preventScroll: true });
  };

  const goHome = () => {
    analysisController.current?.abort();
    analysisController.current = null;
    setLoading(false);
    setMediaUrl(null);
    chatController.current?.abort();
    chatController.current = null;
    setChatLoading(false);
    stopClipReel();
    setPlayerDuration(0);
    setTranscript(null);
    setError(null);
    setMissingKeyError(false);
    setUrl("");
  };

  const showDemo = () => void runTranscribe({ demo: true });
  const isDemo = transcript?.model === "demo";
  const sourceUrl = transcript?.socialSource?.url ?? `https://www.youtube.com/watch?v=${transcript?.videoId}`;

  const videoOptions = transcript && (
    <div className="video-options-grid grid gap-3">
      <SponsorSegmentsCard
        segments={transcript.sponsoredSegments || []}
        autoSkipAds={autoSkipAds}
        onToggleAutoSkip={() => setAutoSkipAds((value) => !value)}
        onSeekTo={(seconds) => {
          handleSeekToTime(seconds);
          videoOptionsRef.current?.close();
        }}
      />
      {transcript.transcriptMode !== "visual" && (
        <section className="rounded-xl border border-line bg-surface">
          <h3 className="px-4 py-3 text-sm font-bold">Speakers</h3>
          <SpeakerSidebar
            speakers={speakersWithRenames}
            activeSpeakerId={active.speakerId}
            filteredSpeakerId={filteredSpeakerId}
            onSelectFilter={(speaker) => {
              setFilteredSpeakerId(speaker);
              setRightTab("transcript");
              videoOptionsRef.current?.close();
            }}
            onRenameSpeaker={handleRenameSpeaker}
          />
        </section>
      )}
    </div>
  );

  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="shell flex min-h-15 sm:min-h-17 items-center justify-between gap-3">
          <button type="button" onClick={goHome} disabled={loading} className="flex items-center gap-2.5 rounded-lg text-left" aria-label="TubeScript home">
            <span className="grid size-9 place-items-center rounded-[10px] bg-accent text-white">
              <AudioLines size={21} aria-hidden="true" />
            </span>
            <span className="text-[17px] font-extrabold tracking-tight">TubeScript</span>
          </button>
          <div className="flex items-center gap-1.5 sm:gap-3">
            {!transcript && (
              <Link href="/download" className="button-plain px-2 sm:px-3">
                <Download size={16} aria-hidden="true" className="hidden sm:block" /> Downloads
              </Link>
            )}
            {transcript && (
              <button type="button" className="button-quiet" onClick={goHome} disabled={loading}>
                <Plus size={16} aria-hidden="true" /> <span>New video</span>
              </button>
            )}
            <button type="button" className="button-plain" onClick={() => setApiKeyModalOpen(true)} aria-label="Settings">
              <Settings size={17} aria-hidden="true" /> <span className="hidden sm:inline">Settings</span>
            </button>
          </div>
        </div>
      </header>

      <main className="shell py-4 sm:py-8">
        {error && (
          <div role="alert" className="mx-auto mb-5 flex max-w-3xl items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1 wrap-anywhere">
              <p>{error}</p>
              {missingKeyError && (
                <button type="button" className="mt-2 font-bold underline" onClick={() => setApiKeyModalOpen(true)}>Open settings</button>
              )}
            </div>
            <button type="button" className="font-bold" onClick={() => { setError(null); setMissingKeyError(false); }}>Dismiss</button>
          </div>
        )}

        {loading && (
          <div role="status" className="mx-auto mb-5 flex max-w-2xl items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent">
            <Loader2 size={16} className="shrink-0 animate-spin" aria-hidden="true" />
            Analyzing the video. Longer videos can take a few minutes.
          </div>
        )}

        {!transcript ? (
          <div className="landing-grid mx-auto grid max-w-6xl items-center gap-8 py-3 min-[960px]:grid-cols-[1.05fr_1fr] min-[960px]:gap-16">
            <section aria-labelledby="landing-title" className="max-w-[550px]">
              <h1 id="landing-title" className="font-[family-name:var(--font-display)] text-[clamp(2.65rem,5.7vw,5.1rem)] leading-[0.98] font-bold tracking-[-0.035em]">
                Video,<br /> at your pace.
              </h1>
              <p className="mt-5 max-w-[410px] text-base leading-relaxed text-muted sm:text-lg">
                Read a synced transcript, skip sponsor breaks, and ask questions with timestamped answers.
              </p>
              <div className="mt-5 sm:mt-7">
                <UrlInputBar url={url} loading={loading} onUrlChange={setUrl} onSubmit={() => void runTranscribe()} />
              </div>
              {!hasGeminiKey && (
                <p className="mt-2.5 text-sm leading-relaxed text-muted">
                  Transcribing a video requires a <button type="button" className="rounded-sm font-bold text-accent underline underline-offset-2" onClick={() => setApiKeyModalOpen(true)}>Gemini key</button>.
                </p>
              )}
              <button type="button" className="button-quiet demo-action mt-4" onClick={showDemo} disabled={loading}>
                <Play size={15} aria-hidden="true" /> Try the demo · No key needed
              </button>
            </section>
            <TranscriptPreview />
            <div className="landing-help">
              <details>
                <summary>Which videos work?</summary>
                <p>Use a public YouTube, Facebook, Instagram, X, or TikTok video link. For videos without speech, TubeScript shows a timestamped scene log. Social clips are uploaded to Gemini for analysis.</p>
              </details>
              <details>
                <summary>Where is my Gemini key saved?</summary>
                <p>Your key stays in this browser between visits. You can remove it from Settings at any time.</p>
              </details>
            </div>
          </div>
        ) : (
          <div ref={workspaceGridRef} className="workspace-grid" data-compact-player={compactPlayer || undefined} data-search-shortcut={showSearchShortcut || undefined}>
            <div className="workspace-title flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0">
                  <h1 ref={videoHeadingRef} tabIndex={-1} className="font-[family-name:var(--font-display)] text-[22px] leading-tight font-bold tracking-tight outline-none sm:text-[30px]">
                    {transcript.title}
                  </h1>
                  <p className="mt-1 text-sm text-muted">{transcript.channel}{isDemo ? " · Demo" : ""}</p>
                </div>
                {!isDemo && (
                  <div className="flex shrink-0">
                    {mediaUrl && transcript.socialSource && (
                      <a className="button-plain" href={mediaUrl} download={`${transcript.socialSource.platform}-video.mp4`} aria-label="Download MP4" title="Download MP4">
                        <Download size={17} aria-hidden="true" />
                      </a>
                    )}
                    <button className="button-plain" type="button" title="Refresh transcript" aria-label="Refresh transcript" disabled={loading}
                      onClick={() => void runTranscribe({ overrideUrl: sourceUrl, forceRefresh: true })}>
                      <RefreshCw size={17} aria-hidden="true" />
                    </button>
                    <a className="button-plain" href={sourceUrl} target="_blank" rel="noreferrer" aria-label="Open original video" title="Open original video">
                      <ExternalLink size={17} aria-hidden="true" />
                    </a>
                  </div>
                )}
            </div>
            <section className="workspace-player min-w-0" data-compact={compactPlayer || undefined} aria-label="Video player">
              <YouTubePlayer
                key={transcript.videoId}
                ref={playerRef}
                videoId={transcript.videoId}
                title={transcript.title}
                isDemo={isDemo}
                mediaUrl={mediaUrl}
                duration={transcript.duration}
                activeSpeaker={activeSpeaker}
                activeWordId={active.wordId}
                captionWords={activeCaptionWords}
                sponsoredSegments={transcript.sponsoredSegments || []}
                activeReel={activeReel}
                onReelSelectClip={jumpToReelClip}
                onReelPrev={() => {
                  if (activeReel && activeReel.activeIndex > 0) {
                    jumpToReelClip(activeReel.activeIndex - 1);
                  }
                }}
                onReelNext={() => {
                  if (activeReel && activeReel.activeIndex + 1 < activeReel.clips.length) {
                    jumpToReelClip(activeReel.activeIndex + 1);
                  }
                }}
                onReelReplay={() => {
                  if (activeReel) jumpToReelClip(0);
                }}
                onReelContinue={continueAfterReel}
                onReelDismiss={stopClipReel}
                onUserSeek={handleUserSeek}
                onUserPlay={handleUserPlay}
                onEnded={handlePlayerEnded}
                onDurationChange={setPlayerDuration}
                playbackRate={playbackRate}
                muted={muted}
                showCaptions={showCaptions}
                onToggleCaptions={() => setShowCaptions((value) => !value)}
                onToggleMute={() => setMuted((value) => !value)}
                onPlaybackRateChange={setPlaybackRate}
                onExpand={() => window.scrollTo({
                  top: 0,
                  behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
                })}
                onTimeUpdate={handleTimeUpdate}
                onPlayStateChange={setIsPlaying}
              />

              {skippedAdToast && (
                <div role="status" className="skip-notice flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm">
                  <span className="flex items-center gap-2">
                    <FastForward size={15} aria-hidden="true" className="shrink-0 text-accent" />
                    Skipped {skippedAdToast.ad.brand || "promotion"} ({skippedAdToast.savedSeconds}s)
                  </span>
                  <button type="button" className="button-plain" onClick={() => {
                    bypassedAdIdsRef.current.add(skippedAdToast.ad.id);
                    playerRef.current?.seekTo(skippedAdToast.ad.start, true);
                    setSkippedAdToast(null);
                  }}>Watch anyway</button>
                </div>
              )}

            </section>
            <div className="video-options-desktop">
              {videoOptions}
              <p className="playback-shortcuts text-xs text-muted">
                <kbd>Space</kbd> Play / pause <kbd>←</kbd><kbd>→</kbd> Skip 5 seconds
              </p>
            </div>

            <div className="reading-panel" data-mode={rightTab}>
              <div className="reader-controls flex items-center justify-between gap-1 border-b border-line px-2 sm:px-5" data-mode={rightTab}>
                <div className="flex items-center sm:gap-2" role="group" aria-label="Video workspace">
                  <button type="button" className="reader-tab" aria-pressed={rightTab === "transcript"} onClick={() => setRightTab("transcript")}>
                    <FileText size={17} aria-hidden="true" /> {transcript.transcriptMode === "visual" ? "Scene log" : "Transcript"}
                  </button>
                  <button type="button" className="reader-tab" aria-pressed={rightTab === "chat"} onClick={() => setRightTab("chat")}>
                    <MessageCircle size={17} aria-hidden="true" /> Ask AI
                  </button>
                </div>
                <div className="reader-actions ml-auto flex items-center gap-1">
                  {rightTab === "transcript" && (
                    <button type="button" className="button-plain transcript-search-shortcut" aria-label="Go to transcript search" title="Go to transcript search" onClick={focusTranscriptSearch}>
                      <Search size={16} aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" onClick={() => videoOptionsRef.current?.showModal()} className="button-plain video-options-mobile" aria-label="Video options" aria-haspopup="dialog" title="Playback, speakers, and sponsor segments">
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    <span>Options</span>
                    {filteredSpeakerId
                      ? <span className="size-1.5 rounded-full bg-accent" aria-label="Speaker filter active" />
                      : <ChevronDown size={13} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div ref={searchAnchorRef} aria-hidden="true" />
              <div className="min-h-0 flex-1" key={transcript.videoId}>
                <div className="h-full" hidden={rightTab !== "transcript"}>
                  <TranscriptViewer
                    transcript={transcript}
                    speakersById={speakersById}
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    isVisible={rightTab === "transcript"}
                    activeTurnId={active.turnId}
                    activeWordId={active.wordId}
                    filteredSpeakerId={filteredSpeakerId}
                    autoFollow={autoFollow}
                    onChangeAutoFollow={setAutoFollow}
                    onSelectSpeaker={setFilteredSpeakerId}
                    onSeekToWord={handleSeekToWord}
                    onSeekToTurn={handleSeekToTurn}
                    onSeekToTime={handleSeekToTime}
                    onRenameSpeaker={handleRenameSpeaker}
                  />
                </div>
                {rightTab === "chat" && (
                  <VideoChatPanel
                    messages={chatMessages}
                    loading={chatLoading}
                    currentTime={currentTime}
                    isDemo={isDemo}
                    hasGeminiKey={hasGeminiKey}
                    onDemoQuestion={handleDemoQuestion}
                    onOpenSettings={() => setApiKeyModalOpen(true)}
                    autoControlPlayer={autoControlPlayer}
                    onToggleAutoControl={() => setAutoControlPlayer((value) => !value)}
                    activeReelMessageId={activeReel?.messageId ?? null}
                    activeReelIndex={activeReel?.activeIndex ?? 0}
                    activeReelStatus={activeReel?.status ?? null}
                    onPlayClips={(clips, opts) =>
                      startClipReel(clips, {
                        messageId: opts?.messageId ?? null,
                        reason: opts?.reason,
                      })
                    }
                    onStopClips={stopClipReel}
                    onSendMessage={handleSendChat}
                    onClearChat={() => {
                      stopClipReel();
                      setChatMessages([]);
                    }}
                    onSeekTo={(seconds, autoPlay) => {
                      setRightTab("transcript");
                      handleSeekToTime(seconds, autoPlay);
                    }}
                    onExecuteAction={executePlayerAction}
                  />
                )}
              </div>
            </div>

            <dialog ref={videoOptionsRef} aria-labelledby="video-options-title"
              className="video-options-dialog fixed inset-x-0 bottom-0 m-0 mx-auto max-h-[calc(100dvh-24px)] w-full max-w-lg rounded-t-2xl bg-surface p-0 text-ink shadow-xl backdrop:bg-[#161a31]/50"
              onClick={(event) => {
                if (event.target === event.currentTarget) videoOptionsRef.current?.close();
              }}>
              <button type="button" className="sheet-handle" aria-label="Dismiss video options" onClick={() => videoOptionsRef.current?.close()}
                onTouchStart={(event) => { sheetDragStart.current = event.touches[0].clientY; }}
                onTouchEnd={(event) => {
                  if (sheetDragStart.current !== null && event.changedTouches[0].clientY - sheetDragStart.current > 36) videoOptionsRef.current?.close();
                  sheetDragStart.current = null;
                }}>
                <span aria-hidden="true" />
              </button>
              <div className="px-5 pb-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 id="video-options-title" className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight">Video options</h2>
                  <button type="button" className="button-plain" aria-label="Close video options" onClick={() => videoOptionsRef.current?.close()}>
                    <X size={20} aria-hidden="true" />
                  </button>
                </div>
                <label className="mb-3 flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-4 text-sm font-bold">
                  Follow playback
                  <input type="checkbox" className="switch-input" checked={autoFollow} onChange={(event) => setAutoFollow(event.target.checked)} />
                </label>
                <label className="mb-3 flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-4 text-sm font-bold">
                  Mute video
                  <input type="checkbox" className="switch-input" checked={muted} onChange={(event) => setMuted(event.target.checked)} />
                </label>
                {isDemo && (
                  <label className="mb-3 flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-4 text-sm font-bold">
                    Show captions
                    <input type="checkbox" className="switch-input" checked={showCaptions} onChange={(event) => setShowCaptions(event.target.checked)} />
                  </label>
                )}
                {videoOptions}
              </div>
            </dialog>
          </div>
        )}
      </main>

      <ApiKeyModal
        open={apiKeyModalOpen}
        hasEnvKey={hasEnvKey}
        geminiApiKey={geminiApiKey}
        model={model}
        models={models}
        onModelChange={handleModelChange}
        onClose={() => setApiKeyModalOpen(false)}
        onSaveKey={handleSaveKey}
      />
    </>
  );
}
