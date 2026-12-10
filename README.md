# TubeScript — Gemini-Powered YouTube Conversation Transcripts

Paste any public YouTube URL to transcribe every speaker directly with **Gemini** (no video downloads, no `yt-dlp`, no cookies) and watch active speakers and words pop out in real time synced with the official YouTube IFrame Player.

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
