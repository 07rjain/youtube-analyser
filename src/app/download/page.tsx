import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { VideoDownloadForm } from "@/components/VideoDownloadForm";

export const metadata: Metadata = {
  title: "Download social videos | TubeScript",
  description: "Save public Facebook Reels, X videos, Instagram Reels, and TikToks as MP4.",
  alternates: { canonical: "/download" },
  openGraph: { url: "/download" },
};

export default function DownloadPage() {
  return (
    <main className="shell max-w-3xl py-10 sm:py-16">
      <Link href="/" className="inline-flex items-center gap-2 rounded-sm text-sm font-bold text-accent hover:underline">
        <ArrowLeft size={16} aria-hidden="true" /> Back to TubeScript
      </Link>
      <h1 className="mt-5 font-[family-name:var(--font-display)] text-[clamp(2.5rem,5vw,4rem)] leading-tight font-bold tracking-tight">
        Download social videos
      </h1>
      <p className="mt-3 max-w-xl text-base leading-relaxed text-muted">
        Paste a public video link from Facebook, X, Instagram, or TikTok to save it as an MP4. No Gemini key required.
      </p>
      <div className="mt-7">
        <VideoDownloadForm />
      </div>
      <p className="mt-5 text-sm leading-relaxed text-muted">
        Up to 64 MB per video. Audio is included when the platform makes it available. Use this for videos you own or have permission to save. The post must open without signing in.
      </p>
    </main>
  );
}
