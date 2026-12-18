# TubeScript — Gemini-Powered YouTube Conversation Transcripts

Paste any public YouTube URL to transcribe every speaker directly with **Gemini**, without downloading YouTube media or using account cookies and watch active speakers and words pop out in real time synced with the official YouTube IFrame Player.

## Features

- **Native YouTube Access via Gemini (`@google/genai`)**: Passes public YouTube URLs directly to Gemini 4 models (`gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`, plus `gemini-3.8-flash`) and dynamically loads live available models from your API key via `ai.models.list()`.
- **Multimodal Speaker Diarization**: Gemini uses both voice and on-screen cues to identify speakers and label names/roles automatically.
- **Live Word Pop-Out & Active Speaker Highlight**: Official YouTube IFrame Player API synced at 60fps (`requestAnimationFrame`), click any word to jump, smart auto-scroll with "Jump to live speaker", and keyboard shortcuts (`Space`, `←`, `→`).
- **Conversation Tools**: Inline speaker renaming, speaker speaking-time share & filtering, instant search, caching, and Markdown / timed JSON export.

## Setup

```bash
pnpm install
cp .env.example .env.local
# Add GEMINI_API_KEY=your_key to .env.local (or enter it directly in the app UI)
pnpm dev
```

Open `http://localhost:3000`.

The built-in interview demo uses synthetic Piper voices and two Unsplash studio photos ([first](https://images.unsplash.com/photo-1589903308904-1010c2294adc), [second](https://images.unsplash.com/photo-1478737270239-2f02b77fc618)).

## Hosted beta

The hosted app uses a Gemini key supplied by each user in Settings. A shared environment key is ignored on Vercel. Use the built-in demo to try synced playback, sponsor skipping, and timestamped questions without a key. Paste a public link from YouTube, Facebook, Instagram, X, or TikTok to analyze it. For social videos, TubeScript uploads the MP4 to Gemini Files using your key and returns the same MP4 for synced playback. Chat can inspect the uploaded file until it expires. Google provides [Gemini’s YouTube URL support in preview](https://ai.google.dev/gemini-api/docs/video-understanding#youtube).

Treat saved browser keys as credentials. The app forwards the key to its server to authenticate Gemini requests. See [Privacy and data use](https://ytanalyzer.subdomain.wtf/privacy) for data handling and the [issue tracker](https://github.com/07rjain/youtube-analyser/issues) for help.

The app bounds the transcript cache and request counters in memory. Those limits apply per server instance. Use Vercel’s firewall and account usage alerts for shared limits or monitoring across instances. For rollback, select the last known-good deployment in the Vercel project.

## Social video downloads

Open **Downloads** and paste a public video or Reel URL from Facebook, X, Instagram, or TikTok. The download serves an MP4 with a 64 MB limit and requires no Gemini key. Audio is included when the platform exposes it, including as a separate track. Access and available MP4 formats depend on the platform and the individual post. The downloader does not use account cookies or credentials.

The Linux production build installs and traces pinned, checksum-verified yt-dlp and FFmpeg binaries. Run `pnpm setup:downloader` for local Linux development. Other development platforms can use yt-dlp and FFmpeg on PATH or set `YTDLP_PATH` and `FFMPEG_PATH` to the executables.
