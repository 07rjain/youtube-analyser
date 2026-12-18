import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, rename, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const binaries = {
  x64: [
    ["yt-dlp", "yt-dlp/yt-dlp", "2026.12.12", "yt-dlp_linux", "57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a"],
    ["ffmpeg", "eugeneware/ffmpeg-static", "b6.1.1", "ffmpeg-linux-x64", "e7e7fb30477f717e6f55f9180a70386c62677ef8a4d4d1a5d948f4098aa3eb99"],
  ],
  arm64: [
    ["yt-dlp", "yt-dlp/yt-dlp", "2026.12.12", "yt-dlp_linux_aarch64", "13bfe554bc33a4c476a57f95484ddc3003a67d57381002ce2193005b84cbb81a"],
    ["ffmpeg", "eugeneware/ffmpeg-static", "b6.1.1", "ffmpeg-linux-arm64", "6bb182d0d75d23028db82e9e4f723ca69b853d055698486e6984ddb2c06fb8ce"],
  ],
};
const targets = binaries[process.arch];
const directory = new URL("../.cache/downloader/", import.meta.url);

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

if (process.platform !== "linux" || !targets) {
  console.log("Use locally installed yt-dlp and FFmpeg for social downloads on this platform.");
  process.exit(0);
}

await mkdir(directory, { recursive: true });
await Promise.all(targets.map(async ([name, repository, release, asset, expected]) => {
  const binary = new URL(name, directory);
  if (await sha256(binary).catch(() => null) === expected) {
    await chmod(binary, 0o755);
    return;
  }

  console.log(`Installing ${name} ${release} for Linux ${process.arch}`);
  const temporary = new URL(`${name}.part-${process.pid}`, directory);
  try {
    const response = await fetch(`https://github.com/${repository}/releases/download/${release}/${asset}`, {
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok || !response.body) throw new Error(`${name} download failed (${response.status})`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: "wx" }));
    if (await sha256(temporary) !== expected) throw new Error(`${name} checksum mismatch`);
    await chmod(temporary, 0o755);
    await rename(temporary, binary);
  } finally {
    await rm(temporary, { force: true });
  }
}));
