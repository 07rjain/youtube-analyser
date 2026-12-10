"use client";

import { useState } from "react";
import { Check, Pencil, Sparkles, Users } from "lucide-react";
import { getSpeakerInitials, SPEAKER_THEMES } from "@/lib/speaker-theme";
import { formatTimestamp } from "@/lib/youtube";
import type { SpeakerInfo } from "@/types/transcript";

interface SpeakerSidebarProps {
  speakers: SpeakerInfo[];
  activeSpeakerId: string | null;
  filteredSpeakerId: string | null;
  onSelectFilter: (speakerId: string | null) => void;
  onRenameSpeaker: (speakerId: string, newLabel: string) => void;
}

export function SpeakerSidebar({
  speakers,
  activeSpeakerId,
  filteredSpeakerId,
  onSelectFilter,
  onRenameSpeaker,
}: SpeakerSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const totalSpeakingTime = speakers.reduce(
    (sum, s) => sum + Math.max(s.speakingTime, 0.1),
    0
  );

  const commit = (id: string) => {
    const trimmed = draft.trim();
    if (trimmed) onRenameSpeaker(id, trimmed);
    setEditingId(null);
  };

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#10141d] p-4 shadow-xl shadow-black/30">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-zinc-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Speakers ({speakers.length})
          </h2>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
          <Sparkles className="h-2.5 w-2.5" />
          Gemini Diarized
        </span>
      </div>

      <div className="space-y-2">
        {speakers.map((speaker) => {
          const theme = SPEAKER_THEMES[speaker.colorKey];
          const isActive = speaker.id === activeSpeakerId;
          const isFiltered = speaker.id === filteredSpeakerId;
          const pct = Math.round(
            (Math.max(speaker.speakingTime, 0.1) / totalSpeakingTime) * 100
          );

          return (
            <div
              key={speaker.id}
              onClick={() => {
                if (editingId === speaker.id) return;
                onSelectFilter(isFiltered ? null : speaker.id);
              }}
              className={`group cursor-pointer rounded-xl border p-2.5 transition ${
                isFiltered
                  ? `${theme.activeCardBg} ${theme.activeCardBorder}`
                  : isActive
                    ? "border-white/15 bg-white/[0.05]"
                    : "border-white/[0.05] bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.04]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ring-1 ${
                      theme.avatarBg
                    } ${theme.avatarText} ${
                      isActive ? `${theme.avatarRing} ring-2` : "ring-white/10"
                    }`}
                  >
                    {getSpeakerInitials(speaker.label)}
                  </div>

                  {editingId === speaker.id ? (
                    <div
                      className="flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onBlur={() => commit(speaker.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commit(speaker.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="w-32 rounded border border-indigo-400/50 bg-zinc-900 px-2 py-0.5 text-xs text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => commit(speaker.id)}
                        className="rounded p-1 text-emerald-400 hover:bg-white/10"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-zinc-100">
                          {speaker.label}
                        </span>
                        {speaker.role && (
                          <span className="truncate rounded bg-white/[0.06] px-1.5 py-0.2 text-[10px] text-zinc-400">
                            {speaker.role}
                          </span>
                        )}
                        {isActive && (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${theme.dot} animate-pulse`}
                          />
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        {speaker.wordCount.toLocaleString()} words ·{" "}
                        {formatTimestamp(speaker.speakingTime)}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] text-zinc-400">
                    {pct}%
                  </span>
                  {editingId !== speaker.id && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingId(speaker.id);
                        setDraft(speaker.label);
                      }}
                      title="Rename speaker"
                      className="rounded p-1 text-zinc-500 opacity-0 transition hover:bg-white/10 hover:text-zinc-200 group-hover:opacity-100"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={`h-full rounded-full ${theme.barFill} transition-all duration-300`}
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
