import type { Metadata } from "next";
import { Bricolage_Grotesque, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const displayFont = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const title = "TubeScript — Video, at your pace";
const description = "Read synced transcripts for YouTube and social videos, skip sponsor breaks, and ask questions with timestamped answers.";

export const metadata: Metadata = {
  metadataBase: new URL("https://ytanalyzer.subdomain.wtf"),
  title,
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title,
    description,
    url: "/",
    siteName: "TubeScript",
    type: "website",
    images: [{ url: "/share.jpg", width: 1200, height: 630, alt: "TubeScript video and synchronized transcript workspace" }],
  },
  twitter: { card: "summary_large_image", title, description, images: ["/share.jpg"] },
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
      className={`${plusJakarta.variable} ${jetbrainsMono.variable} ${displayFont.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-canvas font-sans text-ink antialiased selection:bg-accent-soft selection:text-accent"
      >
        {children}
        <footer className="shell flex flex-wrap items-center justify-between gap-3 border-t border-line py-4 text-sm text-muted">
          <span>TubeScript</span>
          <nav aria-label="Product information" className="flex items-center gap-4">
            <a href="/privacy" className="rounded-sm hover:text-accent hover:underline">Privacy</a>
            <a href="https://github.com/07rjain/youtube-analyser/issues" className="rounded-sm hover:text-accent hover:underline">Help &amp; feedback</a>
          </nav>
        </footer>
      </body>
    </html>
  );
}
