"use client";

import { Download, Link2, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PLATFORM_NAMES, parseSocialVideo } from "@/lib/social-video";

export function VideoDownloadForm() {
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [readyFile, setReadyFile] = useState<{ url: string; name: string } | null>(null);
  const pending = useRef<AbortController | null>(null);
  const savedFile = useRef<string | null>(null);

  useEffect(() => {
    try {
      const input = decodeURIComponent(window.location.hash.slice(1));
      if (parseSocialVideo(input)) setUrl(input);
    } catch {
      // Ignore an invalid fragment.
    }
    return () => {
      pending.current?.abort();
      if (savedFile.current) URL.revokeObjectURL(savedFile.current);
    };
  }, []);

  async function download(event: React.FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    const video = parseSocialVideo(url);
    if (!video) {
      setError(true);
      setMessage("Enter a public video or Reel link from Facebook, X, Instagram, or TikTok.");
      return;
    }

    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setReadyFile(null);
    setError(false);
    setMessage(`Getting your ${PLATFORM_NAMES[video.platform]} video…`);

    try {
      const response = await fetch("/api/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: video.url.href }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "The download could not be completed. Try again.");
      }

      const file = await response.blob();
      if (file.type !== "video/mp4" || file.size < 8) throw new Error("The platform did not return a playable MP4.");
      if (controller.signal.aborted) return;

      if (savedFile.current) URL.revokeObjectURL(savedFile.current);
      savedFile.current = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = savedFile.current;
      link.download = `${video.platform}-video.mp4`;
      setReadyFile({ url: link.href, name: link.download });
      document.body.append(link);
      link.click();
      link.remove();
      setMessage(response.headers.get("X-Video-Audio") === "missing"
        ? "The MP4 is ready. The public post provided no audio track."
        : "The MP4 is ready. Check your browser’s downloads.");
    } catch (problem) {
      if (controller.signal.aborted) {
        setMessage("Download cancelled.");
      } else {
        setError(true);
        setMessage(problem instanceof TypeError
          ? "The download was interrupted. Try again or choose a smaller clip."
          : problem instanceof Error ? problem.message : "The download could not be completed.");
      }
    } finally {
      pending.current = null;
      setLoading(false);
    }
  }

  return (
    <div>
      <form className="url-form" onSubmit={download}>
        <div className="relative min-w-0 flex-1">
          <Link2 aria-hidden="true" size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input
            aria-label="Public video link"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="url"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              if (!loading) {
                setMessage("");
                setReadyFile(null);
              }
            }}
            placeholder="Paste a video link"
            className="w-full rounded-lg py-3.5 pr-2 pl-10 text-base outline-none placeholder:text-muted"
            disabled={loading}
            required
          />
        </div>
        <button type="submit" className="button-primary url-submit shrink-0" disabled={loading}>
          {loading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
          {loading ? "Downloading…" : "Download MP4"}
        </button>
      </form>
      {message && (
        <p role={error ? "alert" : "status"} className={`mt-3 text-sm ${error ? "text-rose-900" : "text-muted"}`}>
          {message}
        </p>
      )}
      {readyFile && (
        <a className="button-quiet mt-2" href={readyFile.url} download={readyFile.name}>Save MP4 again</a>
      )}
      {loading && (
        <button type="button" className="button-plain mt-2" onClick={() => pending.current?.abort()}>Cancel download</button>
      )}
    </div>
  );
}
