"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Check,
  Code2,
  Copy,
  Eye,
  Loader2,
  Pause,
  Play,
  Send,
  Sparkles,
  Trash2,
  User,
  Wand2,
} from "lucide-react";
import { formatTimestamp } from "@/lib/youtube";
import type { ChatMessage, PlayerAction } from "@/types/transcript";

interface VideoChatPanelProps {
  messages: ChatMessage[];
  loading: boolean;
  currentTime: number;
  isDemo: boolean;
  autoControlPlayer: boolean;
  onToggleAutoControl: () => void;
  onSendMessage: (message: string, opts?: { forceInspectCurrentFrame?: boolean }) => void;
  onClearChat: () => void;
  onSeekTo: (seconds: number, autoPlay?: boolean) => void;
  onExecuteAction: (action: PlayerAction) => void;
}

const QUICK_PROMPTS = [
  {
    label: "Key takeaways + timestamps",
    prompt: "Summarize the key takeaways from this video with clickable timestamps for each point.",
  },
  {
    label: "Look at current frame",
    prompt: "Look closely at what is shown on screen right now and explain it in detail.",
    inspectFrame: true,
  },
  {
    label: "Build the code / concept",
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
                className="mx-0.5 inline-flex items-center rounded-md border border-indigo-400/35 bg-indigo-500/20 px-1.5 py-0.2 font-mono text-[11px] font-semibold text-indigo-200 transition hover:bg-indigo-500/35 hover:text-white"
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
              className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-emerald-200"
            >
              {tok.slice(1, -1)}
            </code>
          );
        }

        if (tok.startsWith("**") && tok.endsWith("**") && tok.length >= 4) {
          return (
            <strong key={i} className="font-semibold text-white">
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
    <div className="space-y-2 text-[13.5px] leading-relaxed text-zinc-200">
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
                    className="pt-1 text-sm font-semibold text-white"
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
                    <span className="font-mono text-xs font-semibold text-indigo-300">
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
  autoControlPlayer,
  onToggleAutoControl,
  onSendMessage,
  onClearChat,
  onSeekTo,
  onExecuteAction,
}: VideoChatPanelProps) {
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;
    setInput("");
    onSendMessage(trimmed);
  };

  return (
    <div className="flex h-full flex-col">
      {/* Chat Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0c1018]/90 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
          <span>
            Grounded in transcript +{" "}
            <strong className="text-zinc-200">live video frame inspection</strong>{" "}
            + Gemini knowledge
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleAutoControl}
            title="Allow AI to automatically seek/pause the player when answering"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              autoControlPlayer
                ? "border-indigo-400/35 bg-indigo-500/15 text-indigo-200"
                : "border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Wand2 className="h-3 w-3" />
            AI Player Control: {autoControlPlayer ? "ON" : "OFF"}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              title="Clear chat history"
              className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-1.5 text-zinc-400 transition hover:bg-white/[0.08] hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Message Feed */}
      <div className="transcript-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-8 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/30">
              <Bot className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-semibold text-white">
              Ask anything about this video
            </h3>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
              Gemini can cite exact timestamps, zoom into high-res video frames
              to read code or diagrams on screen, take over playback to jump to
              relevant moments, and build complete code using its own knowledge.
            </p>

            <div className="mt-5 flex max-w-lg flex-wrap justify-center gap-2">
              {QUICK_PROMPTS.filter((p) => !isDemo || !p.inspectFrame).map(
                (item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      onSendMessage(item.prompt, {
                        forceInspectCurrentFrame: item.inspectFrame,
                      })
                    }
                    className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-indigo-400/40 hover:bg-indigo-500/10 hover:text-white disabled:opacity-50"
                  >
                    {item.label}
                  </button>
                )
              )}
            </div>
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
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/40">
                  <Bot className="h-3.5 w-3.5" />
                </div>
              )}

              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 ${
                  msg.role === "user"
                    ? "bg-indigo-500 text-sm text-white shadow-md shadow-indigo-500/20"
                    : "border border-white/[0.08] bg-white/[0.03]"
                }`}
              >
                {msg.role === "user" ? (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed">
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
                            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/25"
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
                            onClick={() => onExecuteAction(act)}
                            title={act.reason || "Run player action"}
                            className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200 transition hover:bg-indigo-500/25"
                          >
                            {act.type === "pause" ? (
                              <Pause className="h-3 w-3" />
                            ) : (
                              <Play className="h-3 w-3" />
                            )}
                            {act.type === "seek" &&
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

                    {/* Clickable Referenced Timestamp Pills */}
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Jump to:
                        </span>
                        {msg.citations.map((c, ci) => (
                          <button
                            key={ci}
                            type="button"
                            onClick={() => onSeekTo(c.start, true)}
                            className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-indigo-200 transition hover:border-indigo-400/40 hover:bg-indigo-500/20 hover:text-white"
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              {msg.role === "user" && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-zinc-200">
                  <User className="h-3.5 w-3.5" />
                </div>
              )}
            </div>
          ))
        )}

        {loading && (
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/40">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-xs text-zinc-400">
              Thinking (and inspecting video frames if needed)...
            </div>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Chat Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-white/[0.07] bg-[#0c1018] p-3"
      >
        <div className="flex items-center gap-2">
          {!isDemo && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                const q =
                  input.trim() ||
                  `Look at what is shown on screen around ${formatTimestamp(currentTime)} and explain it (including any code, slides, or visuals).`;
                setInput("");
                onSendMessage(q, { forceInspectCurrentFrame: true });
              }}
              title={`Inspect video frames around ${formatTimestamp(currentTime)}`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-40"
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
            placeholder="Ask a question, ask to inspect a frame, or say 'build this code'..."
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-400/60"
          />

          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-md shadow-indigo-500/25 transition hover:bg-indigo-400 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
