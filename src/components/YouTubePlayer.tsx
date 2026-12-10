"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Volume2,
} from "lucide-react";
import { SPEAKER_THEMES } from "@/lib/speaker-theme";
import { formatTimestamp } from "@/lib/youtube";
import type { SpeakerInfo } from "@/types/transcript";

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          videoId?: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: {
              data: number;
              target: YTPlayerInstance;
            }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setPlaybackRate: (rate: number) => void;
  destroy: () => void;
}

export interface YouTubePlayerHandle {
  seekTo: (seconds: number, autoPlay?: boolean) => void;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
  skip: (deltaSeconds: number) => void;
}

interface YouTubePlayerProps {
  videoId: string;
  isDemo: boolean;
  duration?: number;
  activeSpeaker?: SpeakerInfo | null;
  activeWordText?: string | null;
  onTimeUpdate: (time: number) => void;
  onPlayStateChange: (playing: boolean) => void;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const existing = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      existing?.();
      resolve();
    };

    if (
      !document.querySelector(
        'script[src="https://www.youtube.com/iframe_api"]'
      )
    ) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export const YouTubePlayer = forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(
  function YouTubePlayer(
    {
      videoId,
      isDemo,
      duration = 0,
      activeSpeaker,
      activeWordText,
      onTimeUpdate,
      onPlayStateChange,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const rafRef = useRef<number | null>(null);

    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [totalDuration, setTotalDuration] = useState(duration);
    const [playbackRate, setPlaybackRate] = useState(1);
    const [playerReady, setPlayerReady] = useState(isDemo);

    // Demo simulation clock refs
    const demoTimeRef = useRef(0);
    const demoPlayingRef = useRef(false);
    const demoRateRef = useRef(1);
    const demoLastFrameRef = useRef<number | null>(null);

    useEffect(() => {
      if (duration > 0) setTotalDuration(duration);
    }, [duration]);

    const emitTime = useCallback(
      (t: number) => {
        setCurrentTime(t);
        onTimeUpdate(t);
      },
      [onTimeUpdate]
    );

    // Demo clock loop
    useEffect(() => {
      if (!isDemo) return;
      setPlayerReady(true);
      demoTimeRef.current = 0;
      demoPlayingRef.current = false;
      setIsPlaying(false);
      onPlayStateChange(false);
      emitTime(0);

      let frameId = 0;
      const tick = (now: number) => {
        if (demoPlayingRef.current) {
          if (demoLastFrameRef.current !== null) {
            const dt =
              ((now - demoLastFrameRef.current) / 1000) * demoRateRef.current;
            const maxDur = duration || 34;
            let next = demoTimeRef.current + dt;
            if (next >= maxDur) {
              next = maxDur;
              demoPlayingRef.current = false;
              setIsPlaying(false);
              onPlayStateChange(false);
            }
            demoTimeRef.current = next;
            emitTime(next);
          }
          demoLastFrameRef.current = now;
        } else {
          demoLastFrameRef.current = null;
        }
        frameId = requestAnimationFrame(tick);
      };

      frameId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frameId);
    }, [isDemo, duration, emitTime, onPlayStateChange]);

    // Real YouTube IFrame Player lifecycle
    useEffect(() => {
      if (isDemo) return;
      let cancelled = false;
      setPlayerReady(false);
      setIsPlaying(false);
      onPlayStateChange(false);
      emitTime(0);

      const startSync = () => {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        const loop = () => {
          const p = playerRef.current;
          if (p && typeof p.getCurrentTime === "function") {
            const t = p.getCurrentTime();
            if (Number.isFinite(t)) emitTime(t);
            const d = p.getDuration?.();
            if (Number.isFinite(d) && d > 0) setTotalDuration(d);
          }
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
      };

      const stopSync = () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };

      loadYouTubeIframeAPI().then(() => {
        if (cancelled || !containerRef.current || !window.YT?.Player) return;

        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // ignore
          }
          playerRef.current = null;
        }

        containerRef.current.innerHTML = "";
        const mountEl = document.createElement("div");
        mountEl.className = "w-full h-full";
        containerRef.current.appendChild(mountEl);

        playerRef.current = new window.YT.Player(mountEl, {
          videoId,
          width: "100%",
          height: "100%",
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              setPlayerReady(true);
              const d = ev.target.getDuration?.();
              if (Number.isFinite(d) && d > 0) setTotalDuration(d);
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              const YTState = window.YT?.PlayerState;
              const playing = ev.data === YTState?.PLAYING;
              setIsPlaying(playing);
              onPlayStateChange(playing);

              const t = ev.target.getCurrentTime?.();
              if (Number.isFinite(t)) emitTime(t);

              if (playing) startSync();
              else stopSync();
            },
          },
        });
      });

      return () => {
        cancelled = true;
        stopSync();
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // ignore
          }
          playerRef.current = null;
        }
      };
    }, [videoId, isDemo, emitTime, onPlayStateChange]);

    const seekTo = useCallback(
      (seconds: number, autoPlay = true) => {
        const clamped = Math.max(0, Math.min(seconds, totalDuration || seconds));
        if (isDemo) {
          demoTimeRef.current = clamped;
          demoLastFrameRef.current = performance.now();
          emitTime(clamped);
          if (autoPlay) {
            demoPlayingRef.current = true;
            setIsPlaying(true);
            onPlayStateChange(true);
          }
          return;
        }

        const p = playerRef.current;
        if (!p) return;
        p.seekTo(clamped, true);
        emitTime(clamped);
        if (autoPlay) p.playVideo();
      },
      [isDemo, totalDuration, emitTime, onPlayStateChange]
    );

    const togglePlay = useCallback(() => {
      if (isDemo) {
        const maxDur = totalDuration || 34;
        if (!demoPlayingRef.current && demoTimeRef.current >= maxDur - 0.1) {
          demoTimeRef.current = 0;
          emitTime(0);
        }
        demoPlayingRef.current = !demoPlayingRef.current;
        demoLastFrameRef.current = performance.now();
        setIsPlaying(demoPlayingRef.current);
        onPlayStateChange(demoPlayingRef.current);
        return;
      }

      const p = playerRef.current;
      if (!p) return;
      if (isPlaying) p.pauseVideo();
      else p.playVideo();
    }, [isDemo, isPlaying, totalDuration, emitTime, onPlayStateChange]);

    const play = useCallback(() => {
      if (isDemo) {
        const maxDur = totalDuration || 34;
        if (demoTimeRef.current >= maxDur - 0.1) {
          demoTimeRef.current = 0;
          emitTime(0);
        }
        demoPlayingRef.current = true;
        demoLastFrameRef.current = performance.now();
        setIsPlaying(true);
        onPlayStateChange(true);
        return;
      }
      playerRef.current?.playVideo?.();
    }, [isDemo, totalDuration, emitTime, onPlayStateChange]);

    const pause = useCallback(() => {
      if (isDemo) {
        demoPlayingRef.current = false;
        setIsPlaying(false);
        onPlayStateChange(false);
        return;
      }
      playerRef.current?.pauseVideo?.();
    }, [isDemo, onPlayStateChange]);

    const skip = useCallback(
      (deltaSeconds: number) => {
        const base = isDemo
          ? demoTimeRef.current
          : playerRef.current?.getCurrentTime?.() ?? currentTime;
        seekTo(base + deltaSeconds, isPlaying);
      },
      [isDemo, currentTime, isPlaying, seekTo]
    );

    const handleRateChange = useCallback(
      (rate: number) => {
        setPlaybackRate(rate);
        if (isDemo) {
          demoRateRef.current = rate;
          return;
        }
        playerRef.current?.setPlaybackRate?.(rate);
      },
      [isDemo]
    );

    useImperativeHandle(
      ref,
      () => ({ seekTo, togglePlay, play, pause, skip }),
      [seekTo, togglePlay, play, pause, skip]
    );

    const activeTheme = activeSpeaker
      ? SPEAKER_THEMES[activeSpeaker.colorKey]
      : null;
    const progressPct =
      totalDuration > 0 ? Math.min(100, (currentTime / totalDuration) * 100) : 0;

    return (
      <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#10141d] shadow-2xl shadow-black/40">
        <div className="relative aspect-video w-full bg-black">
          {isDemo ? (
            <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#0e1424] via-[#101521] to-[#0a0f18] p-6 text-center">
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(99,102,241,0.18),transparent_55%),radial-gradient(circle_at_75%_80%,rgba(16,185,129,0.15),transparent_50%)]" />

              <div className="relative z-10 flex flex-col items-center gap-4">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs font-medium text-zinc-300">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                  Interactive Synced Demo
                </div>

                <div className="flex min-h-[76px] flex-col items-center justify-center gap-2">
                  {activeSpeaker ? (
                    <span
                      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${activeTheme?.badgeBg} ${activeTheme?.badgeText}`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${activeTheme?.dot} ${
                          isPlaying ? "animate-pulse" : ""
                        }`}
                      />
                      {activeSpeaker.label}
                    </span>
                  ) : (
                    <span className="text-xs text-zinc-400">
                      Press Play to watch speakers &amp; words pop out live
                    </span>
                  )}

                  <div className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                    {activeWordText ? (
                      <span
                        key={activeWordText + Math.floor(currentTime * 10)}
                        className={`word-active-pop rounded-lg px-3 py-0.5 ${activeTheme?.wordPopBg} ${activeTheme?.wordPopText} ${activeTheme?.wordPopShadow}`}
                      >
                        {activeWordText}
                      </span>
                    ) : (
                      <span className="text-zinc-500">Ready to play</span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={togglePlay}
                  className="mt-1 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-lg transition hover:scale-[1.03] hover:bg-zinc-100 active:scale-[0.98]"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-4 w-4 fill-current" /> Pause Demo
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" /> Play Demo
                    </>
                  )}
                </button>
              </div>

              <div className="absolute inset-x-5 bottom-4 z-10">
                <div
                  role="slider"
                  aria-label="Seek demo timeline"
                  aria-valuemin={0}
                  aria-valuemax={totalDuration || 34}
                  aria-valuenow={currentTime}
                  tabIndex={0}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(
                      0,
                      Math.min(1, (e.clientX - rect.left) / rect.width)
                    );
                    seekTo(pct * (totalDuration || 34), isPlaying);
                  }}
                  className="relative h-2 w-full cursor-pointer rounded-full bg-white/15"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-emerald-400 transition-[width] duration-75"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <>
              <div ref={containerRef} className="h-full w-full" />
              {!playerReady && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-zinc-400">
                  Loading YouTube Player...
                </div>
              )}
            </>
          )}
        </div>

        {/* Transport & Live Speaker Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] bg-[#0c1018] px-4 py-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => skip(-5)}
              disabled={!playerReady}
              title="Back 5 seconds (←)"
              className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              disabled={!playerReady}
              title={isPlaying ? "Pause (Space)" : "Play (Space)"}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-md shadow-indigo-500/25 transition hover:bg-indigo-400 disabled:opacity-40"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={() => skip(5)}
              disabled={!playerReady}
              title="Forward 5 seconds (→)"
              className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
            >
              <RotateCw className="h-4 w-4" />
            </button>

            <div className="ml-2 font-mono text-xs text-zinc-400">
              <span className="text-zinc-100">{formatTimestamp(currentTime)}</span>
              {totalDuration > 0 && (
                <>
                  <span className="mx-1 text-zinc-600">/</span>
                  <span>{formatTimestamp(totalDuration)}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeSpeaker && activeTheme && (
              <div
                className={`inline-flex items-center gap-2 rounded-full border border-white/[0.08] px-2.5 py-1 text-xs font-medium ${activeTheme.badgeBg} ${activeTheme.badgeText}`}
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span className="max-w-[140px] truncate">
                  {activeSpeaker.label}
                </span>
              </div>
            )}

            <div className="flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5">
              {PLAYBACK_RATES.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => handleRateChange(rate)}
                  className={`rounded-md px-1.5 py-1 font-mono text-[11px] transition ${
                    playbackRate === rate
                      ? "bg-white/15 font-semibold text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }
);
