import { Captions, SkipForward } from "lucide-react";
import { getDemoTranscript } from "@/lib/demo";
import { formatTimestamp } from "@/lib/youtube";

const sample = getDemoTranscript();

export function TranscriptPreview() {
  return (
    <section className="preview-sheet" aria-label="Transcript preview">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-7">
        <div className="flex items-center gap-2.5 text-sm font-bold">
          <Captions aria-hidden="true" size={20} className="text-accent" />
          Sample transcript
        </div>
        <span className="font-mono text-sm font-semibold text-ink" aria-label="32-second demo">{formatTimestamp(sample.duration)}</span>
      </div>
      <div className="grid gap-3 p-4 sm:p-6">
        {sample.turns.slice(0, 3).map((turn, index) => {
          const speaker = sample.speakers.find(({ id }) => id === turn.speakerId);
          if (index === 2) {
            return (
              <div key={turn.id} className="flex items-center gap-2 px-3 py-1 text-xs text-muted sm:px-4">
                <SkipForward aria-hidden="true" size={14} className="text-accent" />
                <span>Sponsor segment detected</span>
                <span className="ml-auto font-mono">{formatTimestamp(turn.start)}</span>
              </div>
            );
          }
          return (
            <div key={turn.id} className={index === 0 ? "preview-turn preview-turn-active" : "preview-turn"}>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-sm font-bold">
                <span>{speaker?.label} <span className="ml-1 text-xs font-medium text-muted">{speaker?.role}</span></span>
                <span className="font-mono text-xs font-medium text-muted">{formatTimestamp(turn.start)}</span>
              </div>
              <p className="text-sm leading-[1.65] text-ink">
                {index === 0 ? <>Start with a <mark>real story.</mark> Ask someone to walk you through the last time the problem came up.</> :
                  turn.words.map(({ text }) => text).join(" ")}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
