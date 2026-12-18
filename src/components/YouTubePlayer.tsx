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
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  AudioLines,
  Volume2,
  VolumeX,
} from "lucide-react";
import { SPEAKER_THEMES } from "@/lib/speaker-theme";
import { formatTimestamp } from "@/lib/youtube";
import type { SpeakerInfo, SponsoredSegment, TranscriptWord } from "@/types/transcript";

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
  onExpand: () => void;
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
      onExpand,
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
    const useNativeVideo = isDemo || Boolean(mediaUrl);
    const [playerReady, setPlayerReady] = useState(useNativeVideo);
    const [mediaError, setMediaError] = useState(false);

    const nativeVideoRef = useRef<HTMLVideoElement>(null);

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

    useEffect(() => {
      if (!useNativeVideo || !isPlaying) return;
      const video = nativeVideoRef.current;
      if (!video) return;

      let frameId: number;
      const tick = () => {
        emitTime(video.currentTime);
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
    }, [videoId, useNativeVideo, emitTime, onPlayStateChange]);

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
          video.currentTime = clamped;
          emitTime(clamped);
          if (autoPlay) void video.play().catch(() => undefined);
          return;
        }

        const p = playerRef.current;
        if (!p) return;
        p.seekTo(clamped, true);
        emitTime(clamped);
        if (autoPlay) p.playVideo();
      },
      [useNativeVideo, totalDuration, emitTime]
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
      else play();
    }, [isPlaying, pause, play]);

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

    const nextSponsor = sponsoredSegments.find((segment) => segment.end > currentTime + 0.1);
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
                onEnded={() => updatePlayState(false)}
                onTimeUpdate={(event) => emitTime(event.currentTarget.currentTime)}
                onLoadedMetadata={(event) => setTotalDuration(event.currentTarget.duration)}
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
            onChange={(event) => seekTo(Number(event.target.value), isPlaying)}
            style={{
              backgroundImage: [
                ...sponsorLayers,
                `linear-gradient(to right, #4a3ab9 ${progressPct}%, #dce0eb ${progressPct}%)`,
              ].join(", "),
            }}
          />
          {sponsoredSegments.length > 0 && (
            <button type="button" className="timeline-sponsor" disabled={!nextSponsor}
              aria-label="Skip past the next sponsor segment" title="Skip past the next sponsor segment"
              onClick={() => {
                if (nextSponsor) seekTo(nextSponsor.end + 0.12, isPlaying);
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
      </div>
    );
  }
);
