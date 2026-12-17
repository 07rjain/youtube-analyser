"use client";

import { ArrowRight, Link2, Loader2 } from "lucide-react";

interface UrlInputBarProps {
  url: string;
  loading: boolean;
  onUrlChange: (url: string) => void;
  onSubmit: () => void;
}

export function UrlInputBar({ url, loading, onUrlChange, onSubmit }: UrlInputBarProps) {
  return (
    <form
      className="url-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="relative min-w-0 flex-1">
        <Link2 aria-hidden="true" size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <input
          type="text"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-label="YouTube link"
          value={url}
          onChange={(event) => onUrlChange(event.target.value)}
          placeholder="Paste a YouTube link"
          className="w-full rounded-lg py-3.5 pr-2 pl-10 text-base outline-none placeholder:text-muted"
        />
      </div>
      <button className="button-primary url-submit" type="submit" disabled={loading}>
        {loading ? "Transcribing…" : "Transcribe"}
        {loading ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
      </button>
    </form>
  );
}
