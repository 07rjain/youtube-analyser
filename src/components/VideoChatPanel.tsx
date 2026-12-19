"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  Check,
  Code2,
  Copy,
  Eye,
  ListVideo,
  Loader2,
  Pause,
  Play,
  Send,
  Square,
  Trash2,
} from "lucide-react";
import { formatClipDuration, totalClipsDuration } from "@/lib/clip-reel";
import { DEMO_QUESTIONS } from "@/lib/demo";
import { formatTimestamp } from "@/lib/youtube";
import type { ChatMessage, PlayerAction, VideoClip } from "@/types/transcript";

interface VideoChatPanelProps {
  messages: ChatMessage[];
  loading: boolean;
  currentTime: number;
  isDemo: boolean;
  hasGeminiKey: boolean;
  onOpenSettings: () => void;
  onDemoQuestion: (question: string) => void;
  autoControlPlayer: boolean;
  onToggleAutoControl: () => void;
  activeReelMessageId: string | null;
  activeReelIndex: number;
  activeReelStatus: "active" | "completed" | null;
  onPlayClips: (clips: VideoClip[], opts?: { messageId?: string; reason?: string }) => void;
  onStopClips: () => void;
  onSendMessage: (message: string, opts?: { forceInspectCurrentFrame?: boolean }) => void;
  onClearChat: () => void;
  onSeekTo: (seconds: number, autoPlay?: boolean) => void;
  onExecuteAction: (action: PlayerAction) => void;
}

const QUICK_PROMPTS = [
  {
    label: "Summarize key moments",
    prompt: "Summarize the key takeaways from this video with clickable timestamps for each point.",
  },
  {
    label: "Explain this frame",
    prompt: "Look closely at what is shown on screen right now and explain it in detail.",
    inspectFrame: true,
  },
  {
    label: "Build from the video",
    prompt:
      "Based on what they show or describe in this video, write a complete, working implementation using best practices.",
  },
  {
    label: "Jump to the main point",
    prompt:
      "Take me straight to the single most important part of this video and explain why it matters.",
  },
];

function parseTimestampToken(raw: string): number | null {
  const parts = raw.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

/**
 * Renders inline formatting: bold, inline code, and clickable [MM:SS] timestamp chips.
 */
function InlineMarkdown({
  text,
  onSeekTo,
}: {
  text: string;
  onSeekTo: (seconds: number) => void;
}) {
  const tokens = text.split(
    /(\[\d{1,2}:\d{2}(?::\d{2})?(?:\s*[-–]\s*\d{1,2}:\d{2}(?::\d{2})?)?\]|`[^`]+`|\*\*[^*]+\*\*)/g
  );

  return (
    <>
      {tokens.map((tok, i) => {
        if (!tok) return null;

        // Timestamp citation like [03:42] or [03:42-04:10]
        const tsMatch = tok.match(
          /^\[(\d{1,2}:\d{2}(?::\d{2})?)(?:\s*[-–]\s*(\d{1,2}:\d{2}(?::\d{2})?))?\]$/
        );
        if (tsMatch) {
          const sec = parseTimestampToken(tsMatch[1]);
          if (sec !== null) {
            return (
              <button
                key={i}
                type="button"
                onClick={() => onSeekTo(sec)}
                title={`Jump video to ${tsMatch[1]}`}
                className="mx-0.5 inline-flex rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-xs font-semibold text-accent hover:underline"
              >
                {tsMatch[2] ? `${tsMatch[1]}–${tsMatch[2]}` : tsMatch[1]}
              </button>
            );
          }
        }

        if (tok.startsWith("`") && tok.endsWith("`") && tok.length >= 2) {
          return (
            <code
              key={i}
              className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[12px] text-accent"
            >
              {tok.slice(1, -1)}
            </code>
          );
        }

        if (tok.startsWith("**") && tok.endsWith("**") && tok.length >= 4) {
          return (
            <strong key={i} className="font-semibold text-ink">
              {tok.slice(2, -2)}
            </strong>
          );
        }

        return <span key={i}>{tok}</span>;
      })}
    </>
  );
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-white/10 bg-[#080b12]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.03] px-3 py-1.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
          <Code2 className="h-3 w-3 text-indigo-400" />
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" /> Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" /> Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-zinc-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function MarkdownMessage({
  content,
  onSeekTo,
}: {
  content: string;
  onSeekTo: (seconds: number) => void;
}) {
  // Split fenced code blocks first
  const segments = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2 text-sm leading-relaxed text-ink wrap-anywhere">
      {segments.map((seg, idx) => {
        if (seg.startsWith("```") && seg.endsWith("```")) {
          const inner = seg.slice(3, -3);
          const firstNewline = inner.indexOf("\n");
          const language =
            firstNewline >= 0 ? inner.slice(0, firstNewline).trim() : "";
          const code =
            firstNewline >= 0 ? inner.slice(firstNewline + 1).trimEnd() : inner.trim();
          return <CodeBlock key={idx} language={language} code={code} />;
        }

        const lines = seg.split(/\r?\n/);
        return (
          <div key={idx} className="space-y-1.5">
            {lines.map((line, li) => {
              const trimmed = line.trim();
              if (!trimmed) return null;

              if (/^#{1,3}\s+/.test(trimmed)) {
                return (
                  <h4
                    key={li}
                    className="pt-1 text-sm font-semibold text-ink"
                  >
                    <InlineMarkdown
                      text={trimmed.replace(/^#{1,3}\s+/, "")}
                      onSeekTo={onSeekTo}
                    />
                  </h4>
                );
              }

              if (/^[-*•]\s+/.test(trimmed)) {
                return (
                  <div key={li} className="flex items-start gap-2 pl-1">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-indigo-400" />
                    <span>
                      <InlineMarkdown
                        text={trimmed.replace(/^[-*•]\s+/, "")}
                        onSeekTo={onSeekTo}
                      />
                    </span>
                  </div>
                );
              }

              const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
              if (numMatch) {
                return (
                  <div key={li} className="flex items-start gap-2 pl-1">
                    <span className="font-mono text-xs font-semibold text-accent">
                      {numMatch[1]}
                    </span>
                    <span>
                      <InlineMarkdown text={numMatch[2]} onSeekTo={onSeekTo} />
                    </span>
                  </div>
                );
              }

              return (
                <p key={li}>
                  <InlineMarkdown text={trimmed} onSeekTo={onSeekTo} />
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export function VideoChatPanel({
  messages,
  loading,
  currentTime,
  isDemo,
  hasGeminiKey,
  onOpenSettings,
  onDemoQuestion,
  autoControlPlayer,
  onToggleAutoControl,
  activeReelMessageId,
  activeReelIndex,
  activeReelStatus,
  onPlayClips,
  onStopClips,
  onSendMessage,
  onClearChat,
  onSeekTo,
  onExecuteAction,
}: VideoChatPanelProps) {
  const [input, setInput] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);
  const sampleMode = isDemo && !hasGeminiKey;

  useEffect(() => {
    const feed = feedRef.current;
    if (feed) feed.scrollTop = feed.scrollHeight;
  }, [messages, loading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;
    setInput("");
    if (sampleMode) onDemoQuestion(trimmed);
    else onSendMessage(trimmed);
  };

  return (
    <div className={hasGeminiKey ? "flex h-full flex-col" : "sample-chat flex flex-col"}>
      {(hasGeminiKey || isDemo) && (
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-1.5 sm:px-5">
          {hasGeminiKey ? (
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-[13px] font-semibold text-muted">
              <input type="checkbox" className="switch-input" checked={autoControlPlayer} onChange={onToggleAutoControl} />
              Let AI control playback
            </label>
          ) : (
            <span className="flex min-h-10 items-center text-sm font-semibold text-muted">Demo chat · No key needed</span>
          )}
          {messages.length > 0 && (
            <button type="button" className="button-plain" onClick={onClearChat} title="Clear chat" aria-label="Clear chat" disabled={loading}>
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <div ref={feedRef} role="log" aria-label="Chat messages" className="transcript-scroll min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
        {messages.length === 0 ? (
          <div className="flex flex-col items-start px-1 py-3 sm:px-4">
            <h2 className="font-[family-name:var(--font-display)] text-[26px] font-bold tracking-tight">Ask about this video</h2>
            <p className="mt-1 max-w-[340px] text-sm leading-relaxed text-muted">
              Get an answer with timestamps you can use to jump straight to the relevant moment.
            </p>
            {isDemo && !hasGeminiKey ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {DEMO_QUESTIONS.map(({ question }) => (
                  <button key={question} className="button-plain border border-line text-accent" type="button" onClick={() => onDemoQuestion(question)}><ArrowUpRight size={14} aria-hidden="true" /> {question}</button>
                ))}
              </div>
            ) : hasGeminiKey ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {QUICK_PROMPTS.filter((prompt) => !isDemo || !prompt.inspectFrame).map((prompt) => (
                  <button key={prompt.label} type="button" className="button-quiet" disabled={loading}
                    onClick={() => onSendMessage(prompt.prompt, { forceInspectCurrentFrame: prompt.inspectFrame })}>
                    {prompt.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-3 ${
                msg.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              {msg.role === "assistant" && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                  <Bot className="h-3.5 w-3.5" />
                </div>
              )}

              <div
                className={`min-w-0 max-w-[90%] rounded-xl px-3 py-3 sm:px-4 ${
                  msg.role === "user"
                    ? "bg-accent-soft text-sm text-ink"
                    : "border border-line bg-surface"
                }`}
              >
                {msg.role === "user" ? (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed wrap-anywhere">
                    {msg.content}
                  </p>
                ) : (
                  <>
                    {/* Tool Activity Badges (Frame Inspections & Player Actions) */}
                    {((msg.inspections && msg.inspections.length > 0) ||
                      (msg.playerActions && msg.playerActions.length > 0)) && (
                      <div className="mb-2.5 flex flex-wrap gap-1.5">
                        {msg.inspections?.map((ins, idx) => (
                          <button
                            key={`ins_${idx}`}
                            type="button"
                            onClick={() => onSeekTo(ins.start, true)}
                            title={ins.focus}
                            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-accent-soft"
                          >
                            <Eye className="h-3 w-3" />
                            Watched frames {formatTimestamp(ins.start)}–
                            {formatTimestamp(ins.end)}
                          </button>
                        ))}

                        {msg.playerActions?.map((act, idx) => (
                          <button
                            key={`act_${idx}`}
                            type="button"
                            onClick={() => {
                              if (act.type === "play_clips" && act.clips?.length) {
                                onPlayClips(act.clips, { messageId: msg.id, reason: act.reason });
                              } else {
                                onExecuteAction(act);
                              }
                            }}
                            title={act.reason || "Run player action"}
                            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-accent hover:underline"
                          >
                            {act.type === "pause" ? (
                              <Pause className="h-3 w-3" />
                            ) : act.type === "play_clips" ? (
                              <ListVideo className="h-3 w-3" />
                            ) : (
                              <Play className="h-3 w-3" />
                            )}
                            {act.type === "play_clips" && act.clips?.length
                              ? `Queued ${act.clips.length} ${act.clips.length === 1 ? "clip" : "clips"} · ${formatClipDuration(totalClipsDuration(act.clips))}`
                              : act.type === "seek" &&
                                  typeof act.seconds === "number"
                                ? `Jumped to ${formatTimestamp(act.seconds)}`
                                : act.type === "pause"
                                  ? "Paused player"
                                  : "Resumed player"}
                          </button>
                        ))}
                      </div>
                    )}

                    <MarkdownMessage
                      content={msg.content}
                      onSeekTo={(sec) => onSeekTo(sec, true)}
                    />

                    {/* Auto-play Clips Action & Clickable Referenced Timestamp Pills */}
                    {((msg.clips && msg.clips.length > 0) ||
                      (msg.citations && msg.citations.length > 0)) && (
                      <div className="mt-3 space-y-2 border-t border-line pt-2.5">
                        {msg.clips && msg.clips.length > 0 && (() => {
                          const isPlayingThisReel =
                            activeReelMessageId === msg.id && activeReelStatus === "active";
                          const reelDur = formatClipDuration(totalClipsDuration(msg.clips));
                          return (
                            <div className="flex flex-wrap items-center gap-2">
                              {isPlayingThisReel ? (
                                <>
                                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-bold text-white">
                                    <ListVideo size={13} aria-hidden="true" />
                                    Playing clip {activeReelIndex + 1}/{msg.clips.length}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={onStopClips}
                                    className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-1 text-xs font-bold text-muted hover:text-ink"
                                  >
                                    <Square size={11} fill="currentColor" aria-hidden="true" /> Stop clips
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onPlayClips(msg.clips!, { messageId: msg.id })}
                                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-white hover:bg-[#392a9c]"
                                >
                                  <ListVideo size={13} aria-hidden="true" />
                                  {msg.clips.length === 1
                                    ? `Play clip only · ${reelDur}`
                                    : `Auto-play ${msg.clips.length} clips only · ${reelDur}`}
                                </button>
                              )}
                            </div>
                          );
                        })()}

                        {msg.citations && msg.citations.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-muted">
                              Jump to:
                            </span>
                            {msg.citations.map((c, ci) => (
                              <button
                                key={ci}
                                type="button"
                                onClick={() => onSeekTo(c.start, true)}
                                className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-accent-soft px-2 py-1.5 font-mono text-xs text-accent hover:underline"
                              >
                                <Play size={11} fill="currentColor" aria-hidden="true" /> {c.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>


            </div>
          ))
        )}

        {loading && (
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </div>
            <div className="rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm text-muted">
              Finding an answer…
            </div>
          </div>
        )}



      </div>

      {!hasGeminiKey && !sampleMode ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5 text-sm text-muted sm:px-5">
          <p className="min-w-[136px] flex-1 leading-relaxed">Connect Gemini to ask your own questions.</p>
          <button type="button" className="button-quiet" onClick={onOpenSettings}>Add Gemini key</button>
        </div>
      ) : (
      <form
        onSubmit={handleSubmit}
        className="rounded-b-[18px] border-t border-line bg-surface p-3"
      >
        {sampleMode && (
          <div className="mb-2 flex items-center justify-between gap-2 px-1 text-xs text-muted">
            <span>Transcript demo</span>
            <button type="button" className="shrink-0 rounded px-1 py-1 font-bold text-accent hover:underline" onClick={onOpenSettings}>Add Gemini key</button>
          </div>
        )}
        <div className="flex items-center gap-2">
          {!isDemo && (
            <button
              type="button"
              disabled={loading || !hasGeminiKey}
              aria-label="Inspect current frame"
              onClick={() => {
                const q =
                  input.trim() ||
                  `Look at what is shown on screen around ${formatTimestamp(currentTime)} and explain it (including any code, slides, or visuals).`;
                setInput("");
                onSendMessage(q, { forceInspectCurrentFrame: true });
              }}
              title={`Inspect video frames around ${formatTimestamp(currentTime)}`}
              className="button-quiet shrink-0"
            >
              <Eye className="h-3.5 w-3.5" />
              <span className="hidden sm:inline font-mono">
                {formatTimestamp(currentTime)}
              </span>
            </button>
          )}

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Ask about this video"
            placeholder="Ask a question about the video…"
            className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 py-2 text-base placeholder:text-muted focus:border-accent"
          />

          <button
            type="submit"
            aria-label="Send question"
            disabled={loading || !input.trim()}
            className="button-primary shrink-0"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
      )}
    </div>
  );
}
