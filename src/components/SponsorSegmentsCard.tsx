"use client";

import { FastForward, ShieldAlert, SkipForward } from "lucide-react";
import { formatTimestamp } from "@/lib/youtube";
import type { SponsoredSegment } from "@/types/transcript";

interface SponsorSegmentsCardProps {
  segments: SponsoredSegment[];
  autoSkipAds: boolean;
  onToggleAutoSkip: () => void;
  onSeekTo: (seconds: number) => void;
}

const CATEGORY_LABELS: Record<SponsoredSegment["category"], string> = {
  sponsor: "Sponsor",
  "self-promo": "Self-Promo",
  "intro-filler": "Intro",
  "outro-cta": "Outro CTA",
};

export function SponsorSegmentsCard({
  segments,
  autoSkipAds,
  onToggleAutoSkip,
  onSeekTo,
}: SponsorSegmentsCardProps) {
  if (segments.length === 0) return null;

  const totalAdSeconds = segments.reduce(
    (sum, s) => sum + Math.max(0, s.end - s.start),
    0
  );

  return (
    <div className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.04] p-4 shadow-xl shadow-black/30">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-200">
            Ads &amp; Promos ({segments.length})
          </h2>
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-300">
            {formatTimestamp(totalAdSeconds)} skippable
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleAutoSkip}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
            autoSkipAds
              ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
              : "border-white/10 bg-white/[0.04] text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <FastForward className="h-3 w-3" />
          Auto-Skip: {autoSkipAds ? "ON" : "OFF"}
        </button>
      </div>

      <div className="space-y-2">
        {segments.map((ad) => (
          <div
            key={ad.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/15 bg-black/25 px-3 py-2 text-xs"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  {CATEGORY_LABELS[ad.category]}
                </span>
                {ad.brand && (
                  <span className="font-semibold text-zinc-100">{ad.brand}</span>
                )}
                <button
                  type="button"
                  onClick={() => onSeekTo(ad.start)}
                  className="font-mono text-[11px] text-zinc-400 hover:text-white hover:underline"
                >
                  {formatTimestamp(ad.start)}–{formatTimestamp(ad.end)}
                </button>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                {ad.summary}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onSeekTo(ad.end + 0.1)}
              title={`Jump past this segment to ${formatTimestamp(ad.end)}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-400/25 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/20"
            >
              Skip
              <SkipForward className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
