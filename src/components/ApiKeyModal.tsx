"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, KeyRound, ShieldCheck, X } from "lucide-react";

interface ApiKeyModalProps {
  open: boolean;
  hasEnvKey: boolean;
  geminiApiKey: string;
  onClose: () => void;
  onSaveKey: (key: string) => void;
}

export function ApiKeyModal({
  open,
  hasEnvKey,
  geminiApiKey,
  onClose,
  onSaveKey,
}: ApiKeyModalProps) {
  const [draft, setDraft] = useState(geminiApiKey);

  useEffect(() => {
    if (open) setDraft(geminiApiKey);
  }, [open, geminiApiKey]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveKey(draft.trim());
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#10141d] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Gemini API Key
              </h2>
              <p className="text-xs text-zinc-400">
                Powers direct YouTube video transcription &amp; speaker detection
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {hasEnvKey && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              <code className="font-mono">GEMINI_API_KEY</code> is configured on
              the server. You can optionally override it below.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="gemini-api-key"
                className="text-xs font-medium text-zinc-200"
              >
                Google AI Studio API Key
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200"
              >
                Get a key <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              id="gemini-api-key"
              type="password"
              autoFocus
              autoComplete="off"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="AIza..."
              className="w-full rounded-xl border border-white/10 bg-zinc-950/70 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-indigo-400/60"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-indigo-500/20 bg-indigo-500/[0.06] p-3 text-[11px] leading-relaxed text-indigo-200/85">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
            <span>
              Saved in your browser&apos;s local storage so it stays across
              refreshes and new tabs (never logged on the server; click{" "}
              <strong>Remove key</strong> anytime to clear). You can also set{" "}
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[10px]">
                GEMINI_API_KEY
              </code>{" "}
              in <code className="font-mono">.env.local</code>.
            </span>
          </div>

          <div className="flex items-center justify-between pt-1">
            {geminiApiKey ? (
              <button
                type="button"
                onClick={() => {
                  onSaveKey("");
                  onClose();
                }}
                className="rounded-xl px-3 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/10"
              >
                Remove key
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-xs font-medium text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/25 transition hover:bg-indigo-400"
              >
                Save Key
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
