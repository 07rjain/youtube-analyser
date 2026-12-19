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
  Check,
  ListVideo,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  AudioLines,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { formatClipDuration, formatClipRange, totalClipsDuration } from "@/lib/clip-reel";
import { SPEAKER_THEMES } from "@/lib/speaker-theme";
import { formatTimestamp } from "@/lib/youtube";
import type {
  SpeakerInfo,
  SponsoredSegment,
  TranscriptWord,
  VideoClip,
} from "@/types/transcript";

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
  mute: () => void;
  unMute: () => void;
  destroy: () => void;
}

export interface YouTubePlayerHandle {
  seekTo: (seconds: number, autoPlay?: boolean) => void;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
  skip: (deltaSeconds: number) => void;
}

export interface ActiveClipReelView {
  clips: VideoClip[];
  activeIndex: number;
  status: "active" | "completed";
  reason?: string;
}

interface YouTubePlayerProps {
  videoId: string;
  title: string;
  isDemo: boolean;
  mediaUrl: string | null;
  duration?: number;
  activeSpeaker?: SpeakerInfo | null;
  activeWordId: string | null;
  captionWords: TranscriptWord[];
  playbackRate: number;
  muted: boolean;
  showCaptions: boolean;
  onToggleCaptions: () => void;
  onToggleMute: () => void;
  onPlaybackRateChange: (rate: number) => void;
  sponsoredSegments: SponsoredSegment[];
  activeReel?: ActiveClipReelView | null;
  onReelSelectClip?: (index: number) => void;
  onReelPrev?: () => void;
  onReelNext?: () => void;
  onReelReplay?: () => void;
  onReelContinue?: () => void;
  onReelDismiss?: () => void;
  onUserSeek?: (seconds: number) => void;
  onUserPlay?: () => void;
  onEnded?: () => void;
  onDurationChange?: (duration: number) => void;
  onExpand: () => void;
  onTimeUpdate: (time: number, meta?: { synthetic?: boolean }) => void;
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
      title,
      isDemo,
      mediaUrl,
      duration = 0,
      activeSpeaker,
      activeWordId,
      captionWords,
      playbackRate,
      muted,
      showCaptions,
      onToggleCaptions,
      onToggleMute,
      onPlaybackRateChange,
      sponsoredSegments,
      activeReel,
      onReelSelectClip,
      onReelPrev,
      onReelNext,
      onReelReplay,
      onReelContinue,
      onReelDismiss,
      onUserSeek,
      onUserPlay,
      onEnded,
      onDurationChange,
      onExpand,
      onTimeUpdate,
      onPlayStateChange,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const rafRef = useRef<number | null>(null);
    const pendingSeekRef = useRef<{ seconds: number; autoPlay: boolean } | null>(null);
    const ytSeekGuardRef = useRef<{ target: number; expiresAt: number } | null>(null);
    const onEndedRef = useRef(onEnded);
    onEndedRef.current = onEnded;
    const onDurationChangeRef = useRef(onDurationChange);
    onDurationChangeRef.current = onDurationChange;

    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [totalDuration, setTotalDuration] = useState(duration);
    const useNativeVideo = isDemo || Boolean(mediaUrl);
    const [playerReady, setPlayerReady] = useState(useNativeVideo);
    const [mediaError, setMediaError] = useState(false);

    const nativeVideoRef = useRef<HTMLVideoElement>(null);

    useEffect(() => {
      if (duration > 0) setTotalDuration(duration);
    }, [duration]);

    const emitTime = useCallback(
      (t: number, synthetic = false) => {
        setCurrentTime(t);
        onTimeUpdate(t, synthetic ? { synthetic: true } : undefined);
      },
      [onTimeUpdate]
    );

    const emitYouTubeTick = useCallback(
      (t: number) => {
        const guard = ytSeekGuardRef.current;
        if (guard) {
          if (Math.abs(t - guard.target) <= 3.0) {
            ytSeekGuardRef.current = null;
          } else if (Date.now() < guard.expiresAt) {
            // Suppress stale pre-seek timestamp reported while YouTube IFrame is buffering
            return;
          } else {
            ytSeekGuardRef.current = null;
          }
        }
        emitTime(t, false);
      },
      [emitTime]
    );

    useEffect(() => {
      if (!useNativeVideo || !isPlaying) return;
      const video = nativeVideoRef.current;
      if (!video) return;

      let frameId: number;
      const tick = () => {
        if (!video.seeking) {
          emitTime(video.currentTime, false);
        }
        frameId = requestAnimationFrame(tick);
      };
      frameId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frameId);
    }, [useNativeVideo, isPlaying, emitTime]);

    const updatePlayState = (playing: boolean) => {
      setIsPlaying(playing);
      onPlayStateChange(playing);
    };

    // Real YouTube IFrame Player lifecycle
    useEffect(() => {
      if (useNativeVideo) return;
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
            if (Number.isFinite(t)) emitYouTubeTick(t);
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
              if (Number.isFinite(d) && d > 0) {
                setTotalDuration(d);
                onDurationChangeRef.current?.(d);
              }
              if (pendingSeekRef.current) {
                const queued = pendingSeekRef.current;
                pendingSeekRef.current = null;
                ytSeekGuardRef.current = { target: queued.seconds, expiresAt: Date.now() + 2500 };
                ev.target.seekTo(queued.seconds, true);
                emitTime(queued.seconds, true);
                if (queued.autoPlay) ev.target.playVideo();
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              const YTState = window.YT?.PlayerState;
              const playing = ev.data === YTState?.PLAYING;
              setIsPlaying(playing);
              onPlayStateChange(playing);

              const t = ev.target.getCurrentTime?.();
              if (Number.isFinite(t)) emitYouTubeTick(t);

              if (playing) startSync();
              else stopSync();

              if (ev.data === YTState?.ENDED) {
                onEndedRef.current?.();
              }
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
    }, [videoId, useNativeVideo, emitTime, emitYouTubeTick, onPlayStateChange]);

    useEffect(() => {
      if (!playerReady || useNativeVideo) return;
      if (muted) playerRef.current?.mute();
      else playerRef.current?.unMute();
    }, [useNativeVideo, muted, playerReady]);

    const seekTo = useCallback(
      (seconds: number, autoPlay = true) => {
        const clamped = Math.max(0, Math.min(seconds, totalDuration || seconds));
        if (useNativeVideo) {
          const video = nativeVideoRef.current;
          if (!video) return;
          if (video.readyState < 1) {
            pendingSeekRef.current = { seconds: clamped, autoPlay };
            emitTime(clamped, true);
            video.load();
            return;
          }
          video.currentTime = clamped;
          emitTime(clamped, true);
          if (autoPlay) void video.play().catch(() => undefined);
          return;
        }

        const p = playerRef.current;
        if (!p || !playerReady) {
          pendingSeekRef.current = { seconds: clamped, autoPlay };
          emitTime(clamped, true);
          return;
        }
        ytSeekGuardRef.current = { target: clamped, expiresAt: Date.now() + 2500 };
        p.seekTo(clamped, true);
        emitTime(clamped, true);
        if (autoPlay) p.playVideo();
      },
      [useNativeVideo, totalDuration, playerReady, emitTime]
    );

    const play = useCallback(() => {
      if (useNativeVideo) {
        const video = nativeVideoRef.current;
        if (video) void video.play().catch(() => undefined);
        return;
      }
      playerRef.current?.playVideo();
    }, [useNativeVideo]);

    const pause = useCallback(() => {
      if (useNativeVideo) {
        nativeVideoRef.current?.pause();
        return;
      }
      playerRef.current?.pauseVideo();
    }, [useNativeVideo]);

    const togglePlay = useCallback(() => {
      if (isPlaying) pause();
      else {
        onUserPlay?.();
        play();
      }
    }, [isPlaying, pause, play, onUserPlay]);

    const skip = useCallback(
      (deltaSeconds: number) => {
        const base = useNativeVideo
          ? nativeVideoRef.current?.currentTime ?? currentTime
          : playerRef.current?.getCurrentTime?.() ?? currentTime;
        seekTo(base + deltaSeconds, isPlaying);
      },
      [useNativeVideo, currentTime, isPlaying, seekTo]
    );

    const handleRateChange = useCallback(
      (rate: number) => {
        onPlaybackRateChange(rate);
        if (useNativeVideo) {
          if (nativeVideoRef.current) nativeVideoRef.current.playbackRate = rate;
          return;
        }
        playerRef.current?.setPlaybackRate?.(rate);
      },
      [useNativeVideo, onPlaybackRateChange]
    );

    useImperativeHandle(
      ref,
      () => ({ seekTo, togglePlay, play, pause, skip }),
      [seekTo, togglePlay, play, pause, skip]
    );

    const activeTheme = activeSpeaker
      ? SPEAKER_THEMES[activeSpeaker.colorKey]
      : null;
    const percentageAt = (seconds: number) => totalDuration > 0
      ? Math.min(100, Math.max(0, seconds / totalDuration * 100))
      : 0;
    const progressPct = percentageAt(currentTime);
    const sponsorLayers = sponsoredSegments.map(({ start, end }) => {
      const first = percentageAt(start);
      const last = percentageAt(end);
      return `linear-gradient(to right, transparent ${first}%, #bb741f ${first}% ${last}%, transparent ${last}%)`;
    });

    const reelLayers = (activeReel?.clips || []).map((clip, idx) => {
      const first = percentageAt(clip.start);
      const last = percentageAt(clip.end);
      const color =
        activeReel?.status === "active" && idx === activeReel.activeIndex
          ? "#0f9d76"
          : "#7fd4ba";
      return `linear-gradient(to right, transparent ${first}%, ${color} ${first}% ${last}%, transparent ${last}%)`;
    });

    const nextSponsor = sponsoredSegments.find((segment) => segment.end > currentTime + 0.1);
    const activeReelClip = activeReel?.clips[activeReel.activeIndex] ?? null;
    const reelTotalDuration = activeReel ? totalClipsDuration(activeReel.clips) : 0;
    const caption = captionWords.length ? captionWords.map((word) => word.text).join(" ") : "Playback";

    return (
      <div className="player-card overflow-hidden rounded-[16px] border border-line bg-surface">
        <div className={`player-stage relative aspect-video w-full bg-black ${isDemo ? "demo-frame" : ""}`}>
          {useNativeVideo ? (
            <div className="demo-stage">
              <video
                ref={nativeVideoRef}
                src={mediaUrl ?? "/interview-demo.mp4"}
                poster={isDemo ? "/interview-demo.jpg" : undefined}
                preload="metadata"
                muted={muted}
                playsInline
                aria-label={title}
                className={`absolute inset-0 h-full w-full ${isDemo ? "object-cover" : "object-contain"}`}
                onError={() => { setMediaError(true); setPlayerReady(false); }}
                onPlay={() => updatePlayState(true)}
                onPause={() => updatePlayState(false)}
                onEnded={() => {
                  updatePlayState(false);
                  onEndedRef.current?.();
                }}
                onTimeUpdate={(event) => {
                  if (!event.currentTarget.seeking) {
                    emitTime(event.currentTarget.currentTime, false);
                  }
                }}
                onLoadedMetadata={(event) => {
                  const video = event.currentTarget;
                  const d = video.duration;
                  if (Number.isFinite(d) && d > 0) {
                    setTotalDuration(d);
                    onDurationChangeRef.current?.(d);
                  }
                  if (pendingSeekRef.current) {
                    const queued = pendingSeekRef.current;
                    pendingSeekRef.current = null;
                    const target = Number.isFinite(d) && d > 0
                      ? Math.max(0, Math.min(queued.seconds, d))
                      : queued.seconds;
                    video.currentTime = target;
                    emitTime(target, true);
                    if (queued.autoPlay) void video.play().catch(() => undefined);
                  }
                }}
              />
              {isDemo && <span className="demo-badge absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-md bg-black/70 px-2 py-1 text-xs font-semibold text-white sm:top-4 sm:left-4">
                <AudioLines size={14} aria-hidden="true" /> Demo video
              </span>}
              {mediaError ? (
                <p role="status" className="relative rounded-md bg-black px-3 py-2 text-sm">This browser couldn’t play the video. Open the original post to watch it.</p>
              ) : <div className="demo-caption relative flex min-w-0 flex-col items-center gap-2 text-center">
                {activeSpeaker && showCaptions && (
                  <span className="rounded-md bg-black/75 px-2 py-1 text-sm font-bold text-white">{activeSpeaker.label}</span>
                )}
                {captionWords.length && showCaptions ? (
                  <p className="max-w-[32ch] rounded-xl bg-black/85 px-3 py-1 text-[clamp(1.05rem,2.1vw,1.8rem)] leading-snug font-bold wrap-anywhere">
                    {captionWords.map((word) => (
                      <span key={word.id}>
                        <span className={word.id === activeWordId ? "rounded bg-[#c4b4ff] px-0.5 text-[#24204c]" : ""}>{word.text}</span>{" "}
                      </span>
                    ))}
                  </p>
                ) : !isPlaying ? (
                  <button type="button" onClick={togglePlay} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-bold text-ink hover:bg-accent-soft">
                    {isPlaying ? <Pause size={17} fill="currentColor" aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
                    {isDemo ? "Play demo" : "Play video"}
                  </button>
                ) : null}
              </div>}
            </div>
          ) : (
            <>
              <div ref={containerRef} className="h-full w-full" />
              {!playerReady && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-zinc-300">
                  Loading YouTube player…
                </div>
              )}
            </>
          )}
        </div>

        <div className="compact-status">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold">{title}</p>
            {showCaptions && captionWords.length > 0 && (
              <p className="compact-caption" title={caption}>
                {activeSpeaker && <strong>{activeSpeaker.label} </strong>}{caption}
              </p>
            )}
          </div>
          <span className="shrink-0 font-mono text-xs font-medium">
            {formatTimestamp(currentTime)}{totalDuration > 0 && ` / ${formatTimestamp(totalDuration)}`}
          </span>
        </div>


        <div className="player-timeline">
          <input
            type="range"
            aria-label="Playback position"
            aria-valuetext={formatTimestamp(currentTime)}
            min={0}
            max={totalDuration || 1}
            step={0.1}
            value={currentTime}
            disabled={!playerReady}
            onChange={(event) => {
              const target = Number(event.target.value);
              onUserSeek?.(target);
              seekTo(target, isPlaying);
            }}
            style={{
              backgroundImage: [
                ...reelLayers,
                ...sponsorLayers,
                `linear-gradient(to right, #4a3ab9 ${progressPct}%, #dce0eb ${progressPct}%)`,
              ].join(", "),
            }}
          />
          {sponsoredSegments.length > 0 && (
            <button type="button" className="timeline-sponsor" disabled={!nextSponsor}
              aria-label="Skip past the next sponsor segment" title="Skip past the next sponsor segment"
              onClick={() => {
                if (nextSponsor) {
                  const target = nextSponsor.end + 0.12;
                  onUserSeek?.(target);
                  seekTo(target, isPlaying);
                }
              }}>
              <span aria-hidden="true" /> Sponsor
            </button>
          )}
        </div>

        <div className="player-controls flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1.5 sm:px-3">
          <div className="flex items-center">
            <button type="button" onClick={() => skip(-5)} disabled={!playerReady} title="Back 5 seconds (←)"
              aria-label="Back 5 seconds" className="button-plain seek-button">
              <RotateCcw size={15} aria-hidden="true" /> <span className="font-mono text-xs">−5<span className="compact-seconds">s</span></span>
            </button>
            <button type="button" onClick={togglePlay} disabled={!playerReady} aria-label={isPlaying ? "Pause" : "Play"}
              title={isPlaying ? "Pause (Space)" : "Play (Space)"} className="button-quiet">
              {isPlaying ? <Pause size={17} fill="currentColor" aria-hidden="true" /> : <Play size={17} fill="currentColor" aria-hidden="true" />}
            </button>
            <button type="button" onClick={() => skip(5)} disabled={!playerReady} title="Forward 5 seconds (→)"
              aria-label="Forward 5 seconds" className="button-plain seek-button seek-forward">
              <RotateCw size={15} aria-hidden="true" /> <span className="font-mono text-xs">+5<span className="compact-seconds">s</span></span>
            </button>
            <span className="ml-1.5 whitespace-nowrap font-mono text-xs font-medium text-muted player-clock">
              <span className="text-ink">{formatTimestamp(currentTime)}</span>
              {totalDuration > 0 && <span className="player-duration"> / {formatTimestamp(totalDuration)}</span>}
            </span>
          </div>

          <div className="player-speed ml-auto flex min-w-0 items-center gap-2">
            {activeSpeaker && activeTheme && !useNativeVideo && (
              <span className={`flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold ${activeTheme.badgeBg} ${activeTheme.badgeText}`}>
                <Volume2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="max-w-28 truncate">{activeSpeaker.label}</span>
              </span>
            )}

            {useNativeVideo && (
              <button type="button" className="button-plain player-captions" aria-label="Show captions" aria-pressed={showCaptions}
                title={showCaptions ? "Hide captions" : "Show captions"} onClick={onToggleCaptions}>
                <span className="font-mono text-xs font-bold" aria-hidden="true">CC</span>
              </button>
            )}
            <button type="button" className="button-plain player-mute" aria-label={muted ? "Unmute video" : "Mute video"}
              title={muted ? "Unmute video" : "Mute video"} onClick={onToggleMute}>
              {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
            </button>
            <select aria-label="Playback speed" value={playbackRate} onChange={(event) => handleRateChange(Number(event.target.value))}
              disabled={!playerReady} className="min-h-10 shrink-0 rounded-lg bg-canvas px-2 text-sm font-bold text-muted">
              {PLAYBACK_RATES.map((rate) => <option key={rate} value={rate}>{rate}×</option>)}
            </select>
          </div>
          <button type="button" className="button-plain expand-player" aria-label="Expand video" title="Expand video" onClick={onExpand}>
            <Maximize2 size={14} aria-hidden="true" /> Video
          </button>
        </div>

        {activeReel && activeReel.clips.length > 0 && (
          <div className="clip-reel-bar border-t border-line bg-[#f6f5fe] px-3 py-2 text-xs" role="region" aria-label="AI clip reel controls">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                  activeReel.status === "completed"
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-accent text-white"
                }`}>
                  {activeReel.status === "completed" ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <ListVideo size={12} aria-hidden="true" />
                  )}
                  {activeReel.status === "completed"
                    ? `Done · ${activeReel.clips.length} ${activeReel.clips.length === 1 ? "clip" : "clips"}`
                    : `Clip ${activeReel.activeIndex + 1}/${activeReel.clips.length}`}
                </span>
                <span className="min-w-0 truncate font-semibold text-ink">
                  {activeReel.status === "completed"
                    ? `Watched ${formatClipDuration(reelTotalDuration)}${totalDuration > 0 ? ` of ${formatClipDuration(totalDuration)}` : ""}`
                    : activeReelClip?.label
                      ? `${activeReelClip.label} (${formatClipRange(activeReelClip)})`
                      : activeReelClip
                        ? formatClipRange(activeReelClip)
                        : ""}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {activeReel.status === "completed" ? (
                  <>
                    <button
                      type="button"
                      className="clip-reel-btn bg-accent-soft text-accent hover:bg-[#dfd9fa]"
                      onClick={onReelReplay}
                    >
                      <RotateCcw size={13} aria-hidden="true" /> Replay
                    </button>
                    <button
                      type="button"
                      className="clip-reel-btn border border-line bg-surface text-ink hover:bg-canvas"
                      onClick={onReelContinue}
                    >
                      <Play size={12} fill="currentColor" aria-hidden="true" /> Continue video
                    </button>
                  </>
                ) : (
                  <>
                    {activeReel.clips.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="clip-reel-icon-btn"
                          onClick={onReelPrev}
                          disabled={activeReel.activeIndex <= 0}
                          aria-label="Previous clip"
                          title="Previous clip"
                        >
                          <SkipBack size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="clip-reel-icon-btn"
                          onClick={onReelNext}
                          disabled={activeReel.activeIndex >= activeReel.clips.length - 1}
                          aria-label="Next clip"
                          title="Next clip"
                        >
                          <SkipForward size={14} aria-hidden="true" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="clip-reel-btn border border-line bg-surface text-muted hover:bg-canvas hover:text-ink"
                      onClick={onReelDismiss}
                      title="Exit clip reel and watch full video"
                    >
                      Exit clips
                    </button>
                  </>
                )}
                {activeReel.status === "completed" && (
                  <button
                    type="button"
                    className="clip-reel-icon-btn"
                    onClick={onReelDismiss}
                    aria-label="Dismiss clip summary"
                    title="Dismiss"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {activeReel.clips.length > 1 && (
              <div className="clip-reel-pills mt-2 flex flex-wrap gap-1.5">
                {activeReel.clips.map((clip, idx) => {
                  const isCurrent = activeReel.status === "active" && idx === activeReel.activeIndex;
                  const isDone = activeReel.status === "completed" || idx < activeReel.activeIndex;
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => onReelSelectClip?.(idx)}
                      aria-current={isCurrent ? "step" : undefined}
                      title={clip.label ? `${clip.label} (${formatClipRange(clip)})` : formatClipRange(clip)}
                      className={`inline-flex max-w-full items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition ${
                        isCurrent
                          ? "bg-accent text-white"
                          : isDone
                            ? "border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "border border-line bg-surface text-muted hover:bg-accent-soft hover:text-accent"
                      }`}
                    >
                      <span>{idx + 1}.</span>
                      <span>{formatClipRange(clip)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);
