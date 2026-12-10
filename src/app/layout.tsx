import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TubeScript — Gemini-Powered YouTube Conversation Transcripts",
  description:
    "Paste any public YouTube URL to transcribe speakers with Gemini and watch active speakers and words pop out in real time as the video plays.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${jetbrainsMono.variable} dark`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#080a0f] font-sans text-zinc-100 antialiased selection:bg-indigo-500/30 selection:text-indigo-100"
      >
        {children}
      </body>
    </html>
  );
}
