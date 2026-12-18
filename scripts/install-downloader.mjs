import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, rename, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const release = "2026.12.12";
const binaries = {
  x64: ["yt-dlp_linux", "57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a"],
  arm64: ["yt-dlp_linux_aarch64", "13bfe554bc33a4c476a57f95484ddc3003a67d57381002ce2193005b84cbb81a"],
};
const target = binaries[process.arch];
const directory = new URL("../.cache/downloader/", import.meta.url);

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

if (process.platform !== "linux" || !target) {
  console.log("Use an installed yt-dlp for local social downloads on this platform.");
  process.exit(0);
}

const [asset, expected] = target;
const binary = new URL("yt-dlp", directory);
const installedHash = await sha256(binary).catch(() => null);
if (installedHash === expected) {
  await chmod(binary, 0o755);
} else {
  console.log(`Installing yt-dlp ${release} for Linux ${process.arch}`);
  await mkdir(directory, { recursive: true });
  const temporary = new URL(`yt-dlp.part-${process.pid}`, directory);
  try {
    const response = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/download/${release}/${asset}`, {
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok || !response.body) throw new Error(`yt-dlp download failed (${response.status})`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: "wx" }));
    if (await sha256(temporary) !== expected) throw new Error("yt-dlp checksum mismatch");
    await chmod(temporary, 0o755);
    await rename(temporary, binary);
  } finally {
    await rm(temporary, { force: true });
  }
}
