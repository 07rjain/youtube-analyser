"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AudioLines,
  Bot,
  ExternalLink,
  Eye,
  FastForward,
  FileText,
  KeyRound,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import { ApiKeyModal } from "./ApiKeyModal";
import { SpeakerSidebar } from "./SpeakerSidebar";
import { SponsorSegmentsCard } from "./SponsorSegmentsCard";
import { TranscriptViewer } from "./TranscriptViewer";
import { UrlInputBar } from "./UrlInputBar";
import { VideoChatPanel } from "./VideoChatPanel";
import { YouTubePlayer, type YouTubePlayerHandle } from "./YouTubePlayer";
import { DEFAULT_GEMINI_MODELS, DEFAULT_MODEL_ID } from "@/lib/model-presets";
import { formatTimestamp } from "@/lib/youtube";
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
} from "@/types/transcript";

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
  wordText: string | null;
  speakerId: string | null;
} {
  if (turns.length === 0) {
    return { turnId: null, wordId: null, wordText: null, speakerId: null };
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
    return { turnId: null, wordId: null, wordText: null, speakerId: null };
  }

  const turn = turns[candidateIdx];
  if (time > turn.end + 0.45) {
    return { turnId: null, wordId: null, wordText: null, speakerId: null };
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
    wordText: activeWord?.text ?? null,
    speakerId: turn.speakerId,
  };
}

export function Workspace() {
  const playerRef = useRef<YouTubePlayerHandle | null>(null);

  const [url, setUrl] = useState("");
  const [model, setModel] = useState<GeminiModelId>(DEFAULT_MODEL_ID);
  const [models, setModels] = useState<GeminiModelOption[]>(DEFAULT_GEMINI_MODELS);
  const [liveModelsLoaded, setLiveModelsLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingKeyError, setMissingKeyError] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptResponse | null>(null);

  // Playback sync
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Right pane tab: Live Transcript vs AI Chat
  const [rightTab, setRightTab] = useState<"transcript" | "chat">("transcript");

  // Quick-ask bar under video
  const [quickQuestion, setQuickQuestion] = useState("");

  // AI Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [autoControlPlayer, setAutoControlPlayer] = useState(true);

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
        live?: boolean;
      };
      if (Array.isArray(data.models) && data.models.length > 0) {
        setModels(data.models);
        setLiveModelsLoaded(Boolean(data.live));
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
      setLiveModelsLoaded(false);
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

  // Auto-skip sponsor/ad segments when playing
  useEffect(() => {
    if (!transcript || !isPlaying || !autoSkipAds) return;
    const ads = transcript.sponsoredSegments || [];
    if (ads.length === 0) return;

    for (const ad of ads) {
      if (bypassedAdIdsRef.current.has(ad.id)) continue;
      if (currentTime >= ad.start && currentTime < ad.end - 0.35) {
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
  }, [transcript, isPlaying, autoSkipAds, currentTime]);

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
      const isDemo = Boolean(opts?.demo);
      const targetUrl = opts?.overrideUrl !== undefined ? opts.overrideUrl : url;

      if (!isDemo && !targetUrl.trim()) {
        setError("Paste a public YouTube URL to transcribe.");
        setMissingKeyError(false);
        return;
      }

      if (!isDemo && !hasGeminiKey) {
        setApiKeyModalOpen(true);
        setMissingKeyError(true);
        setError("Add your Gemini API key to transcribe YouTube videos.");
        return;
      }

      setLoading(true);
      setError(null);
      setMissingKeyError(false);

      try {
        const res = await fetch("/api/transcript", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: isDemo ? undefined : targetUrl,
            model,
            demo: isDemo,
            forceRefresh: Boolean(opts?.forceRefresh),
            geminiApiKey: geminiApiKey || undefined,
          }),
        });

        const data = (await res.json()) as TranscriptResponse & {
          error?: string;
          code?: string;
        };

        if (!res.ok) {
          if (data.code === "MISSING_API_KEY") {
            setMissingKeyError(true);
            setApiKeyModalOpen(true);
          }
          throw new Error(data.error || `Request failed (${res.status}).`);
        }

        setTranscript(data);
        setSpeakerRenames({});
        setFilteredSpeakerId(null);
        setChatMessages([]);
        setRightTab("transcript");
        setSkippedAdToast(null);
        skippedAdIdsRef.current.clear();
        bypassedAdIdsRef.current.clear();
        setCurrentTime(0);
        setIsPlaying(false);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not transcribe video."
        );
      } finally {
        setLoading(false);
      }
    },
    [url, model, hasGeminiKey, geminiApiKey]
  );

  // Global keyboard shortcuts when not typing
  useEffect(() => {
    if (!transcript) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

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
      return { turnId: null, wordId: null, wordText: null, speakerId: null };
    }
    return findActiveIndices(transcript.turns, currentTime);
  }, [transcript, currentTime]);

  const activeSpeaker = active.speakerId
    ? speakersById[active.speakerId] ?? null
    : null;

  const executePlayerAction = useCallback((action: PlayerAction) => {
    if (action.type === "seek" && typeof action.seconds === "number") {
      playerRef.current?.seekTo(action.seconds, true);
    } else if (action.type === "pause") {
      playerRef.current?.pause();
    } else if (action.type === "play") {
      playerRef.current?.play();
    }
  }, []);

  const handleSendChat = useCallback(
    async (
      messageText: string,
      opts?: { forceInspectCurrentFrame?: boolean }
    ) => {
      if (!transcript || !messageText.trim()) return;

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

      const prevHistory = chatMessages.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setChatMessages((prev) => [...prev, userMsg]);
      setChatLoading(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            videoId: transcript.videoId,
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
          inspections: data.inspections,
          playerActions: data.playerActions,
          modelUsed: data.modelUsed,
        };

        setChatMessages((prev) => [...prev, assistantMsg]);

        // Execute AI player takeover actions automatically when enabled
        if (autoControlPlayer && data.playerActions?.length > 0) {
          const lastAction = data.playerActions[data.playerActions.length - 1];
          executePlayerAction(lastAction);
        }
      } catch (err) {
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
        setChatLoading(false);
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
      executePlayerAction,
    ]
  );

  const handleRenameSpeaker = useCallback(
    (speakerId: string, newLabel: string) => {
      setSpeakerRenames((prev) => ({ ...prev, [speakerId]: newLabel }));
    },
    []
  );

  const handleSeekToWord = useCallback((word: TranscriptWord) => {
    playerRef.current?.seekTo(word.start, true);
  }, []);

  const handleSeekToTurn = useCallback((turn: TranscriptTurn) => {
    playerRef.current?.seekTo(turn.start, true);
  }, []);

  const handleSeekToTime = useCallback((seconds: number, autoPlay = true) => {
    playerRef.current?.seekTo(seconds, autoPlay);
  }, []);

  const handleQuickAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuestion.trim();
    if (!q || chatLoading) return;
    setQuickQuestion("");
    handleSendChat(q);
  };

  return (
    <div className="min-h-screen bg-[#080a0f] text-zinc-100">
      {/* Ambient glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[420px] w-[760px] -translate-x-1/2 rounded-full bg-indigo-600/12 blur-[120px]" />
        <div className="absolute right-0 bottom-0 h-[320px] w-[420px] rounded-full bg-emerald-600/8 blur-[120px]" />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#080a0f]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => {
              setTranscript(null);
              setError(null);
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-emerald-400 text-zinc-950 shadow-md shadow-indigo-500/20">
              <AudioLines className="h-4 w-4 stroke-[2.5]" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-white">
                TubeScript
              </span>
              <span className="ml-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
                Gemini 4
              </span>
            </div>
          </button>

          {transcript && (
            <div className="w-full flex-1 md:max-w-2xl">
              <UrlInputBar
                url={url}
                model={model}
                models={models}
                liveModelsLoaded={liveModelsLoaded}
                loading={loading}
                compact
                hasGeminiKey={hasGeminiKey}
                onUrlChange={setUrl}
                onModelChange={handleModelChange}
                onSubmit={(u) => runTranscribe({ overrideUrl: u })}
                onTryDemo={() => runTranscribe({ demo: true })}
                onOpenApiKey={() => setApiKeyModalOpen(true)}
              />
            </div>
          )}
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {/* Error Banner */}
        {error && (
          <div className="mx-auto mb-5 max-w-3xl rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <div>
                  <p>{error}</p>
                  {missingKeyError && (
                    <button
                      type="button"
                      onClick={() => setApiKeyModalOpen(true)}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-400/20 px-3 py-1.5 text-xs font-semibold text-amber-200 ring-1 ring-amber-400/40 transition hover:bg-amber-400/30"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Add Gemini API Key
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMissingKeyError(false);
                }}
                className="shrink-0 text-xs font-medium text-rose-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Loading Banner */}
        {loading && (
          <div className="mx-auto mb-5 flex max-w-2xl items-center gap-3 rounded-2xl border border-indigo-400/25 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-400" />
            <span>
              <strong>{model}</strong> is watching the video, transcribing
              speakers (or visual scenes if silent), and flagging any ad/sponsor
              segments...
            </span>
          </div>
        )}

        {!transcript ? (
          /* Hero Landing */
          <div className="flex min-h-[calc(100vh-11rem)] flex-col items-center justify-center py-8 text-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-1.5 text-xs font-medium text-indigo-200">
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
              Direct YouTube understanding + AI Video Chat powered by Gemini
            </div>

            <h1 className="max-w-3xl bg-gradient-to-b from-white via-zinc-100 to-zinc-400 bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-5xl">
              Read, ask, and build from any YouTube video.
            </h1>

            <p className="mt-4 mb-8 max-w-xl text-sm leading-relaxed text-zinc-400 sm:text-base">
              Paste any public YouTube link. Gemini transcribes every speaker,
              auto-skips sponsor reads, lets you chat with the video (including
              inspecting high-res frames &amp; silent videos), and writes
              complete code on top of what&apos;s shown.
            </p>

            <UrlInputBar
              url={url}
              model={model}
              models={models}
              liveModelsLoaded={liveModelsLoaded}
              loading={loading}
              hasGeminiKey={hasGeminiKey}
              onUrlChange={setUrl}
              onModelChange={handleModelChange}
              onSubmit={(u) => runTranscribe({ overrideUrl: u })}
              onTryDemo={() => runTranscribe({ demo: true })}
              onOpenApiKey={() => setApiKeyModalOpen(true)}
            />

            <div className="mt-14 grid w-full max-w-4xl grid-cols-1 gap-4 text-left sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
                  <Zap className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-white">
                  Synced Word Pop-Out
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Live speaker highlighting &amp; word pop-out synced to the
                  official YouTube IFrame Player.
                </p>
              </div>

              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300">
                  <Eye className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-white">
                  Frame Inspection &amp; Silent Videos
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  AI zooms into high-res video frames to read code/slides on
                  screen — works even with zero voice!
                </p>
              </div>

              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-white">
                  Auto-Skip Sponsors &amp; Ads
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Gemini flags embedded sponsor reads and sales pitches so
                  playback jumps right past them.
                </p>
              </div>

              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
                  <MessageSquareText className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-white">
                  Chat + Build with AI
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Ask anything, jump straight to relevant timestamps, or have
                  Gemini build full code from partial snippets.
                </p>
              </div>
            </div>
          </div>
        ) : (
          /* Split-Screen Active Workspace */
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Left Column: Player, Quick-Ask Bar, Ads, Video Info, Speakers */}
            <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
              <div className="relative">
                <YouTubePlayer
                  ref={playerRef}
                  videoId={transcript.videoId}
                  isDemo={transcript.model === "demo"}
                  duration={transcript.duration}
                  activeSpeaker={activeSpeaker}
                  activeWordText={active.wordText}
                  onTimeUpdate={setCurrentTime}
                  onPlayStateChange={setIsPlaying}
                />

                {/* Skipped Sponsor Toast */}
                {skippedAdToast && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2 text-xs text-amber-100">
                    <div className="flex items-center gap-2">
                      <FastForward className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                      <span>
                        Auto-skipped{" "}
                        <strong>
                          {skippedAdToast.ad.brand || skippedAdToast.ad.category}
                        </strong>{" "}
                        ({formatTimestamp(skippedAdToast.savedSeconds)} saved)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        bypassedAdIdsRef.current.add(skippedAdToast.ad.id);
                        playerRef.current?.seekTo(skippedAdToast.ad.start, true);
                        setSkippedAdToast(null);
                      }}
                      className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-white/20"
                    >
                      Watch anyway
                    </button>
                  </div>
                )}
              </div>

              {/* Lower Video Quick-Ask Bar (Ask AI without stopping playback) */}
              <form
                onSubmit={handleQuickAskSubmit}
                className="flex items-center gap-2 rounded-2xl border border-indigo-400/25 bg-[#10141d] p-2 shadow-xl shadow-black/30"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
                  <Bot className="h-4 w-4" />
                </div>

                <input
                  type="text"
                  value={quickQuestion}
                  onChange={(e) => setQuickQuestion(e.target.value)}
                  placeholder="Ask this video anything (or say 'build this')..."
                  className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none sm:text-sm"
                />

                {transcript.model !== "demo" && (
                  <button
                    type="button"
                    disabled={chatLoading}
                    onClick={() => {
                      const q =
                        quickQuestion.trim() ||
                        `Inspect the video frames around ${formatTimestamp(currentTime)} and explain what is shown on screen.`;
                      setQuickQuestion("");
                      handleSendChat(q, { forceInspectCurrentFrame: true });
                    }}
                    title={`Inspect frames at ${formatTimestamp(currentTime)}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-40"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Frame</span>
                  </button>
                )}

                <button
                  type="submit"
                  disabled={chatLoading || !quickQuestion.trim()}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500 text-white transition hover:bg-indigo-400 disabled:opacity-40"
                >
                  {chatLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                </button>
              </form>

              {/* Sponsor / Ad Segments Card */}
              <SponsorSegmentsCard
                segments={transcript.sponsoredSegments || []}
                autoSkipAds={autoSkipAds}
                onToggleAutoSkip={() => setAutoSkipAds((v) => !v)}
                onSeekTo={(sec) => handleSeekToTime(sec, true)}
              />

              {/* Video Metadata Card */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#10141d] p-4 shadow-xl shadow-black/30">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="line-clamp-2 text-sm font-semibold leading-snug text-white sm:text-base">
                      {transcript.title}
                    </h1>
                    <p className="mt-1 text-xs text-zinc-400">
                      {transcript.channel}
                    </p>
                  </div>

                  {transcript.model !== "demo" && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          runTranscribe({
                            overrideUrl: url || transcript.videoId,
                            forceRefresh: true,
                          })
                        }
                        disabled={loading}
                        title="Re-transcribe with Gemini (bypass cache)"
                        className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            loading ? "animate-spin" : ""
                          }`}
                        />
                      </button>
                      <a
                        href={`https://www.youtube.com/watch?v=${transcript.videoId}`}
                        target="_blank"
                        rel="noreferrer"
                        title="Open on YouTube"
                        className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.08] hover:text-white"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                  <span className="rounded-md border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 font-medium text-indigo-200">
                    {transcript.model === "demo"
                      ? "Interactive Demo"
                      : transcript.model}
                  </span>
                  {transcript.transcriptMode === "visual" && (
                    <span className="rounded-md border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-200">
                      Visual Mode
                    </span>
                  )}
                  <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-mono uppercase">
                    {transcript.language}
                  </span>
                  <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5">
                    {transcript.turns.length} turns
                  </span>
                  {transcript.cached && (
                    <span className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                      Cached
                    </span>
                  )}
                </div>
              </div>

              <SpeakerSidebar
                speakers={speakersWithRenames}
                activeSpeakerId={active.speakerId}
                filteredSpeakerId={filteredSpeakerId}
                onSelectFilter={setFilteredSpeakerId}
                onRenameSpeaker={handleRenameSpeaker}
              />
            </div>

            {/* Right Column: Tabbed Live Transcript & AI Video Chat */}
            <div className="lg:col-span-7">
              <div className="flex h-[calc(100vh-12rem)] min-h-[560px] flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#10141d] shadow-2xl shadow-black/40 lg:h-[calc(100vh-8.5rem)]">
                {/* Tab Switcher */}
                <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#0a0d14] px-3 py-2">
                  <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-1">
                    <button
                      type="button"
                      onClick={() => setRightTab("transcript")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        rightTab === "transcript"
                          ? "bg-indigo-500 text-white shadow-sm shadow-indigo-500/30"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Transcript
                    </button>

                    <button
                      type="button"
                      onClick={() => setRightTab("chat")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        rightTab === "chat"
                          ? "bg-indigo-500 text-white shadow-sm shadow-indigo-500/30"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <Bot className="h-3.5 w-3.5" />
                      Ask AI
                      {chatMessages.length > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                            rightTab === "chat"
                              ? "bg-white/20 text-white"
                              : "bg-indigo-500/20 text-indigo-300"
                          }`}
                        >
                          {chatMessages.filter((m) => m.role === "assistant").length}
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="hidden items-center gap-2 text-[11px] text-zinc-500 sm:flex">
                    <Users className="h-3 w-3" />
                    <span>{transcript.speakers.length} speakers</span>
                    {(transcript.sponsoredSegments?.length ?? 0) > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-amber-300/90">
                          {transcript.sponsoredSegments.length} ad
                          {transcript.sponsoredSegments.length > 1 ? "s" : ""} flagged
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Tab Body */}
                <div className="min-h-0 flex-1">
                  {rightTab === "transcript" ? (
                    <TranscriptViewer
                      transcript={transcript}
                      speakersById={speakersById}
                      currentTime={currentTime}
                      isPlaying={isPlaying}
                      activeTurnId={active.turnId}
                      activeWordId={active.wordId}
                      filteredSpeakerId={filteredSpeakerId}
                      onClearSpeakerFilter={() => setFilteredSpeakerId(null)}
                      onSeekToWord={handleSeekToWord}
                      onSeekToTurn={handleSeekToTurn}
                      onSeekToTime={(sec) => handleSeekToTime(sec, true)}
                      onRenameSpeaker={handleRenameSpeaker}
                    />
                  ) : (
                    <VideoChatPanel
                      messages={chatMessages}
                      loading={chatLoading}
                      currentTime={currentTime}
                      isDemo={transcript.model === "demo"}
                      autoControlPlayer={autoControlPlayer}
                      onToggleAutoControl={() =>
                        setAutoControlPlayer((v) => !v)
                      }
                      onSendMessage={handleSendChat}
                      onClearChat={() => setChatMessages([])}
                      onSeekTo={handleSeekToTime}
                      onExecuteAction={executePlayerAction}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <ApiKeyModal
        open={apiKeyModalOpen}
        hasEnvKey={hasEnvKey}
        geminiApiKey={geminiApiKey}
        onClose={() => setApiKeyModalOpen(false)}
        onSaveKey={handleSaveKey}
      />
    </div>
  );
}
