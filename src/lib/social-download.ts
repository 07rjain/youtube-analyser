import { spawn } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { parseSocialVideo, type SocialPlatform, type SocialVideo } from "./social-video";

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_ACTIVE = 4;
const EXTRACTORS: Record<SocialPlatform, string> = {
  facebook: "facebook,facebook:reel",
  x: "twitter,twitter:card",
  instagram: "Instagram",
  tiktok: "TikTok",
};

let activeDownloads = 0;

export class DownloadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function resolveShortLink(video: SocialVideo, signal: AbortSignal): Promise<SocialVideo> {
  let current = video;
  for (let hop = 0; hop < 4 && current.short; hop++) {
    const response = await fetch(current.url, {
      redirect: "manual",
      signal,
      cache: "no-store",
    });
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (response.status < 300 || response.status >= 400 || !location) break;

    const destination = parseSocialVideo(new URL(location, current.url).href);
    if (!destination || destination.platform !== video.platform) break;
    current = destination;
  }
  if (current.short) {
    throw new DownloadError("Could not open this share link. Open the post in your browser and copy its full video link.", 422);
  }
  return current;
}

function downloadFailure(stderr: string, timedOut: boolean): DownloadError {
  if (timedOut) return new DownloadError("The video took too long to download. Try again or choose a shorter clip.", 504);
  if (/max-filesize|larger than/i.test(stderr)) {
    return new DownloadError("This video exceeds the 64 MB download limit.", 413);
  }
  if (/HTTP Error 429|too many requests/i.test(stderr)) {
    return new DownloadError("The platform is limiting requests. Try again later.", 503);
  }
  if (/private|login|log in|logged.in|sign in|authentication|cookies|age.restricted|geo.restrict|DRM|HTTP Error 403/i.test(stderr)) {
    return new DownloadError("The platform restricted access to this video. Try a public post that opens without signing in.", 422);
  }
  if (/format is not available|no video|no media|unsupported url|HTTP Error 404/i.test(stderr)) {
    return new DownloadError("This post did not return a downloadable MP4. Try another public video.", 422);
  }
  return new DownloadError("Could not download this video right now. Check the link or try again later.", 502);
}

export async function downloadSocialVideo(video: SocialVideo, requestSignal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  if (activeDownloads >= MAX_ACTIVE) throw new DownloadError("Downloads are busy. Try again shortly.", 503);

  activeDownloads++;
  const timeout = AbortSignal.timeout(48_000);
  const controller = new AbortController();
  const signal = AbortSignal.any([requestSignal, timeout, controller.signal]);
  let releaseOnExit = false;

  try {
    const source = video.short ? await resolveShortLink(video, signal) : video;
    const bundled = path.join(process.cwd(), ".cache", "downloader", "yt-dlp");
    const executable = process.env.VERCEL === "1"
      ? bundled
      : process.env.YTDLP_PATH || (await access(bundled, constants.X_OK).then(() => bundled, () => "yt-dlp"));

    const child = spawn(executable, [
      "--ignore-config", "--no-plugin-dirs", "--no-js-runtimes", "--no-remote-components",
      "--no-cache-dir", "--no-cookies-from-browser", "--no-cookies",
      "--no-playlist", "--playlist-items", "1",
      "--use-extractors", EXTRACTORS[source.platform],
      "--no-warnings", "--no-progress", "--socket-timeout", "10",
      "--retries", "0", "--extractor-retries", "0",
      "--max-filesize", String(MAX_BYTES),
      "--format", "b[ext=mp4][protocol=https]",
      "--format-sort", "res:1080,vcodec:h264",
      "--output", "-", "--", source.url.href,
    ], {
      signal,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        NODE_ENV: process.env.NODE_ENV,
        PATH: process.env.PATH,
        HOME: "/tmp",
        TMPDIR: "/tmp",
      },
    });

    releaseOnExit = true;
    let stderr = "";
    let spawnError: NodeJS.ErrnoException | undefined;
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4096);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      spawnError = error;
    });
    const exit = new Promise<number | null>((resolve) => {
      child.once("close", (code) => {
        activeDownloads--;
        resolve(code);
      });
    });

    const chunks = child.stdout[Symbol.asyncIterator]();
    let first = Buffer.alloc(0);
    while (first.length < 8) {
      const chunk = await chunks.next();
      if (chunk.done) break;
      first = Buffer.concat([first, chunk.value]);
    }

    if (first.length < 8) {
      await exit;
      if (spawnError && ["ENOENT", "EACCES", "ENOEXEC"].includes(spawnError.code ?? "")) {
        throw new DownloadError("The download service is unavailable.", 503);
      }
      throw downloadFailure(stderr, timeout.aborted);
    }
    if (first.toString("ascii", 4, 8) !== "ftyp") {
      throw new DownloadError("The platform did not return a playable MP4.", 422);
    }

    let total = first.length;
    return new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(first);
      },
      async pull(stream) {
        try {
          const chunk = await chunks.next();
          if (chunk.done) {
            const code = await exit;
            if (code !== 0 || signal.aborted) throw downloadFailure(stderr, timeout.aborted);
            stream.close();
            return;
          }
          total += chunk.value.length;
          if (total > MAX_BYTES) throw new DownloadError("This video exceeds the 64 MB download limit.", 413);
          stream.enqueue(chunk.value);
        } catch (error) {
          controller.abort();
          stream.error(error);
        }
      },
      cancel() {
        controller.abort();
      },
    });
  } catch (error) {
    controller.abort();
    if (error instanceof DownloadError) throw error;
    throw downloadFailure("", timeout.aborted);
  } finally {
    if (!releaseOnExit) activeDownloads--;
  }
}
