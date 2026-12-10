"use client";

import {
  ArrowRight,
  KeyRound,
  Loader2,
  Sparkles,
  Youtube,
} from "lucide-react";
import type { GeminiModelId, GeminiModelOption } from "@/types/transcript";

interface UrlInputBarProps {
  url: string;
  model: GeminiModelId;
  models: GeminiModelOption[];
  liveModelsLoaded: boolean;
  loading: boolean;
  compact?: boolean;
  hasGeminiKey: boolean;
  onUrlChange: (url: string) => void;
  onModelChange: (model: GeminiModelId) => void;
  onSubmit: (overrideUrl?: string) => void;
  onTryDemo: () => void;
  onOpenApiKey: () => void;
}

export function UrlInputBar({
  url,
  model,
  models,
  liveModelsLoaded,
  loading,
  compact = false,
  hasGeminiKey,
  onUrlChange,
  onModelChange,
  onSubmit,
  onTryDemo,
  onOpenApiKey,
}: UrlInputBarProps) {
  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  // Show top 4 as quick pills on hero, or full dropdown if more exist
  const pillModels = models.slice(0, 4);

  if (compact) {
    return (
      <form
        onSubmit={handleFormSubmit}
        className="flex flex-wrap items-center gap-2"
      >
        <div className="relative min-w-[240px] flex-1">
          <Youtube className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-rose-400" />
          <input
            type="text"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="Paste any public YouTube URL..."
            className="w-full rounded-xl border border-white/10 bg-[#10141d] py-2 pr-3 pl-10 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-400/60"
          />
        </div>

        <select
          value={model}
          onChange={(e) => onModelChange(e.target.value)}
          aria-label="Gemini model"
          className="max-w-[200px] rounded-xl border border-white/10 bg-[#10141d] px-3 py-2 text-xs font-medium text-zinc-200 outline-none transition focus:border-indigo-400/60"
        >
          {models.map((m) => (
            <option key={m.id} value={m.id} className="bg-[#10141d]">
              {m.shortLabel}
            </option>
          ))}
        </select>

        <button
          type="submit"
          disabled={loading || !url.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Transcribing...
            </>
          ) : (
            <>
              Transcribe
              <ArrowRight className="h-3.5 w-3.5" />
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenApiKey}
          title="Gemini API Key"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
            hasGeminiKey
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
              : "border-amber-400/30 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20"
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {hasGeminiKey ? "Key Set" : "Set Key"}
          </span>
        </button>
      </form>
    );
  }

  return (
    <div className="w-full max-w-2xl">
      <form
        onSubmit={handleFormSubmit}
        className="rounded-2xl border border-white/10 bg-[#10141d]/90 p-2 shadow-2xl shadow-black/50 backdrop-blur"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Youtube className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-rose-400" />
            <input
              type="text"
              value={url}
              onChange={(e) => onUrlChange(e.target.value)}
              placeholder="Paste any public YouTube URL (e.g. youtube.com/watch?v=...)"
              className="w-full rounded-xl bg-transparent py-3.5 pr-4 pl-12 text-sm text-white placeholder-zinc-500 outline-none sm:text-base"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !url.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Transcribing...
              </>
            ) : (
              <>
                Transcribe
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>

        {/* Model Selector & Gemini API Key Status */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-2 pt-2.5 pb-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {models.length <= 4 ? (
              pillModels.map((m) => {
                const active = model === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    title={m.id}
                    onClick={() => onModelChange(m.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-400/40"
                        : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                    }`}
                  >
                    {m.shortLabel}
                  </button>
                );
              })
            ) : (
              <div className="flex items-center gap-2">
                <select
                  value={model}
                  onChange={(e) => onModelChange(e.target.value)}
                  aria-label="Select Gemini model"
                  className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-indigo-200 outline-none focus:border-indigo-400/50"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id} className="bg-[#10141d]">
                      {m.shortLabel} ({m.id})
                    </option>
                  ))}
                </select>
                {liveModelsLoaded && (
                  <span className="text-[10px] font-medium text-emerald-400/90">
                    Live from API
                  </span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenApiKey}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              hasGeminiKey
                ? "bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                : "bg-amber-400/15 text-amber-200 ring-1 ring-amber-400/30 hover:bg-amber-400/25"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>{hasGeminiKey ? "Gemini Key Ready" : "Set Gemini API Key"}</span>
          </button>
        </div>
      </form>

      {/* Quick-try Demo Chip */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-400">
        <span className="text-zinc-500">Or preview first:</span>
        <button
          type="button"
          disabled={loading}
          onClick={onTryDemo}
          className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3.5 py-1 font-medium text-indigo-200 transition hover:bg-indigo-500/20 disabled:opacity-50"
        >
          <Sparkles className="h-3 w-3" />
          Try 2-Speaker Interactive Demo
        </button>
      </div>
    </div>
  );
}
