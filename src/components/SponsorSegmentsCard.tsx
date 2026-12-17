"use client";

import { SkipForward } from "lucide-react";
import { formatTimestamp } from "@/lib/youtube";
import type { SponsoredSegment } from "@/types/transcript";

interface SponsorSegmentsCardProps {
  segments: SponsoredSegment[];
  autoSkipAds: boolean;
  onToggleAutoSkip: () => void;
  onSeekTo: (seconds: number) => void;
}

export function SponsorSegmentsCard({ segments, autoSkipAds, onToggleAutoSkip, onSeekTo }: SponsorSegmentsCardProps) {
  if (!segments.length) return null;

  return (
    <section className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-1 px-4">
        <h3 className="py-3 text-sm font-bold">Sponsor segments</h3>
        <label className="flex min-h-12 cursor-pointer items-center gap-2 text-[13px] font-semibold text-muted">
          <input type="checkbox" className="switch-input" checked={autoSkipAds} onChange={onToggleAutoSkip} />
          Auto-skip
        </label>
      </div>
      <div className="border-t border-line px-4">
        {segments.map((segment) => (
          <div key={segment.id} className="flex items-center justify-between gap-2 border-b border-line py-2.5 last:border-0">
            <div className="min-w-0">
              <p className="text-sm font-bold">{segment.brand || segment.summary}</p>
              <button type="button" onClick={() => onSeekTo(segment.start)} className="min-h-8 rounded font-mono text-xs font-medium text-accent hover:underline">
                {formatTimestamp(segment.start)}–{formatTimestamp(segment.end)}
              </button>
            </div>
            <button type="button" onClick={() => onSeekTo(segment.end + 0.1)} className="button-quiet shrink-0">
              Skip <SkipForward size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
