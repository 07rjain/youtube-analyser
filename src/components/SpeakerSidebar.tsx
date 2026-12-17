"use client";

import { useState } from "react";
import { Check, Pencil } from "lucide-react";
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

export function SpeakerSidebar({ speakers, activeSpeakerId, filteredSpeakerId, onSelectFilter, onRenameSpeaker }: SpeakerSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const totalTime = speakers.reduce((sum, speaker) => sum + speaker.speakingTime, 0);

  return (
    <div className="border-t border-line px-4 py-1">
      {speakers.map((speaker) => {
        const theme = SPEAKER_THEMES[speaker.colorKey];
        const selected = filteredSpeakerId === speaker.id;
        const percent = totalTime ? Math.round((speaker.speakingTime / totalTime) * 100) : 0;
        return (
          <div key={speaker.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2.5 last:border-0">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold ${theme.avatarBg} ${theme.avatarText}`} aria-hidden="true">
                {getSpeakerInitials(speaker.label)}
              </span>
              <div className="min-w-0 flex-1">
                {editingId === speaker.id ? (
                  <form className="flex items-center gap-2" onSubmit={(event) => {
                    event.preventDefault();
                    if (draft.trim()) onRenameSpeaker(speaker.id, draft.trim());
                    setEditingId(null);
                  }} onKeyDown={(event) => {
                    if (event.key === "Escape") setEditingId(null);
                  }}>
                    <input type="text" autoFocus aria-label="Speaker name" value={draft} onChange={(event) => setDraft(event.target.value)}
                      className="w-full min-w-0 max-w-48 rounded border border-line px-2 py-1 text-sm" />
                    <button className="button-plain" type="submit" aria-label="Save speaker name"><Check size={16} aria-hidden="true" /></button>
                  </form>
                ) : (
                  <span className="flex items-center gap-2 text-sm font-bold">
                    <span className="truncate">{speaker.label}</span>
                    {activeSpeakerId === speaker.id && <span className={`size-2 shrink-0 rounded-full ${theme.dot}`} aria-label="Current speaker" />}
                  </span>
                )}
                <p className="text-xs text-muted"><span className="font-mono">{formatTimestamp(speaker.speakingTime)}</span>{" speaking · "}{percent}%</p>
              </div>
            </div>
            {editingId !== speaker.id && (
              <div className="flex shrink-0 gap-1">
                <button className="speaker-filter button-quiet" type="button" aria-label={selected ? "Show all speakers" : `Filter to ${speaker.label}`} aria-pressed={selected}
                  onClick={() => onSelectFilter(selected ? null : speaker.id)}>
                  {selected ? "Show all" : "Filter"}
                </button>
                <button className="button-plain" type="button" aria-label={`Rename ${speaker.label}`}
                  onClick={() => { setEditingId(speaker.id); setDraft(speaker.label); }}>
                  <Pencil size={15} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
