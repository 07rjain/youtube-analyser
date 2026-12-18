import { execFile, spawn } from "node:child_process";
import { constants, createReadStream, readdirSync, statSync } from "node:fs";
import { access, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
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

const FORMATS = [
  "bv[ext=mp4][protocol=https]+ba[ext=m4a][protocol=https]",
  "b[ext=mp4][protocol=https][acodec!=none]",
  "bv[ext=mp4][protocol=https]+ba[ext=mp4][protocol=https]",
  "b[ext=mp4][protocol=https]",
  "bv[ext=mp4][protocol=https]",
].join("/");

interface MediaInfo {
  title?: string;
  uploader?: string;
  duration?: number;
}

export interface SocialMediaFile {
  path: string;
  info: MediaInfo;
  hasAudio?: boolean;
  dispose: () => Promise<void>;
}

export async function downloadSocialVideo(video: SocialVideo, requestSignal: AbortSignal): Promise<SocialMediaFile> {
  if (activeDownloads >= MAX_ACTIVE) throw new DownloadError("Downloads are busy. Try again shortly.", 503);

  activeDownloads++;
  const timeout = AbortSignal.timeout(48_000);
  const sizeLimit = new AbortController();
  const signal = AbortSignal.any([requestSignal, timeout, sizeLimit.signal]);
  let directory: string | undefined;
  let keepFile = false;

  try {
    const source = video.short ? await resolveShortLink(video, signal) : video;
    const bundled = path.join(process.cwd(), ".cache", "downloader");
    const executable = await findExecutable(bundled, "yt-dlp", process.env.YTDLP_PATH);
    const ffmpeg = await findExecutable(bundled, "ffmpeg", process.env.FFMPEG_PATH);
    const workDir = directory = await mkdtemp(path.join(tmpdir(), "tubescript-"));
    const output = path.join(workDir, "video.mp4");

    const detached = process.platform !== "win32";
    const child = spawn(/* turbopackIgnore: true */ executable, [
      "--ignore-config", "--no-plugin-dirs", "--no-js-runtimes", "--no-remote-components",
      "--no-cache-dir", "--no-cookies-from-browser", "--no-cookies",
      "--no-playlist", "--playlist-items", "1",
      "--use-extractors", EXTRACTORS[source.platform],
      // Instagram can omit Reel audio from the public formats it returns over IPv6.
      ...(source.platform === "instagram" ? ["--force-ipv4"] : []),
      "--no-warnings", "--no-progress", "--socket-timeout", "10",
      "--retries", "0", "--extractor-retries", "0",
      "--max-filesize", String(MAX_BYTES),
      "--format", FORMATS,
      "--format-sort", "codec:h264:aac,res:1080",
      "--merge-output-format", "mp4",
      ...(ffmpeg === "ffmpeg" ? [] : ["--ffmpeg-location", ffmpeg]),
      "--print", "after_move:%(.{title,uploader,duration})j",
      "--output", output, "--", source.url.href,
    ], {
      detached,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        NODE_ENV: process.env.NODE_ENV,
        PATH: process.env.PATH,
        HOME: tmpdir(),
        TMPDIR: workDir,
      },
    });

    let stderr = "";
    let metadata = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4096);
    });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      metadata = (metadata + chunk).slice(-16_384);
    });

    // yt-dlp may write both input tracks and a second copy while FFmpeg muxes.
    // The final MP4 has its own exact byte limit below.
    const checkSize = setInterval(() => {
      let total = 0;
      for (const file of readdirSync(workDir)) {
        const size = statSync(path.join(workDir, file), { throwIfNoEntry: false })?.size ?? 0;
        total += size;
        if (size > MAX_BYTES || total > 2 * MAX_BYTES) {
          sizeLimit.abort();
          break;
        }
      }
    }, 250);

    const abort = () => {
      // Cancel the entire process group so FFmpeg cannot outlive this request.
      if (detached && child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      } else {
        child.kill("SIGKILL");
      }
    };
    let failedToStart = false;
    child.once("error", () => { failedToStart = true; });
    const exit = new Promise<number | null>((resolve) => child.once("close", resolve));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();

    const code = await exit;
    clearInterval(checkSize);
    signal.removeEventListener("abort", abort);

    if (failedToStart) throw new DownloadError("The download service is unavailable.", 503);
    if (sizeLimit.signal.aborted) throw downloadFailure("max-filesize", false);
    if (code !== 0 || signal.aborted) throw downloadFailure(stderr, timeout.aborted);

    const file = await open(output, "r").catch(() => {
      throw downloadFailure(stderr, timeout.aborted);
    });
    try {
      if ((await file.stat()).size > MAX_BYTES) throw downloadFailure("max-filesize", false);
      const header = Buffer.alloc(8);
      await file.read(header);
      if (header.toString("ascii", 4, 8) !== "ftyp") {
        throw new DownloadError("The platform did not return a playable MP4.", 422);
      }
    } finally {
      await file.close();
    }

    let info: MediaInfo = {};
    try {
      const data = JSON.parse(metadata.trim());
      info = {
        title: typeof data?.title === "string" ? data.title : undefined,
        uploader: typeof data?.uploader === "string" ? data.uploader : undefined,
        duration: typeof data?.duration === "number" && Number.isFinite(data.duration) ? data.duration : undefined,
      };
    } catch {
      // A playable file can still be returned without the post metadata.
    }
    const hasAudio = await checkAudioTrack(ffmpeg, output, signal);
    keepFile = true;
    let cleanup: Promise<void> | undefined;
    return {
      path: output, info, hasAudio,
      dispose: () => cleanup ??= rm(workDir, { recursive: true, force: true }).finally(() => { activeDownloads--; }),
    };
  } catch (error) {
    if (error instanceof DownloadError) throw error;
    throw downloadFailure("", timeout.aborted);
  } finally {
    if (!keepFile) {
      activeDownloads--;
      if (directory) await rm(directory, { recursive: true, force: true });
    }
  }
}

function checkAudioTrack(ffmpeg: string, file: string, signal: AbortSignal): Promise<boolean | undefined> {
  return new Promise((resolve) => {
    execFile(/* turbopackIgnore: true */ ffmpeg, [
      "-nostdin", "-v", "error", "-i", file, "-map", "0:a:0", "-c", "copy", "-t", "0", "-f", "null", "-",
    ], { signal, timeout: 2000, maxBuffer: 4096 }, (error, _, stderr) => {
      if (!error) resolve(true);
      else resolve(/matches no streams/.test(stderr) ? false : undefined);
    });
  });
}

export function streamSocialMedia(file: SocialMediaFile, signal: AbortSignal, envelope?: { header: string; footer: string }) {
  const stream = envelope ? Readable.from((async function* () {
    yield Buffer.from(envelope.header);
    yield* createReadStream(file.path, { signal });
    yield Buffer.from(envelope.footer);
  })(), { objectMode: false }) : createReadStream(file.path, { signal });

  stream.once("close", () => {
    void file.dispose().catch(() => console.error("[social-media] TEMP_CLEANUP_FAILED"));
  });
  return Readable.toWeb(stream, {
    strategy: { highWaterMark: 128 * 1024, size: (chunk: Uint8Array) => chunk.byteLength },
  }) as ReadableStream<Uint8Array>;
}

async function findExecutable(directory: string, name: string, configuredPath?: string) {
  const bundled = path.join(directory, name);
  if (process.env.VERCEL === "1") {
    await access(bundled, constants.X_OK).catch(() => {
      throw new DownloadError("The download service is unavailable.", 503);
    });
    return bundled;
  }
  return configuredPath || await access(bundled, constants.X_OK).then(() => bundled, () => name);
}
