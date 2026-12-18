import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy and data use | TubeScript",
  description: "How TubeScript handles your Gemini key, video links, and questions.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <main className="shell max-w-3xl py-10 sm:py-14">
      <Link href="/" className="text-sm font-bold text-accent underline underline-offset-4">Back to TubeScript</Link>
      <h1 className="mt-4 text-4xl font-bold tracking-tight">Privacy and data use</h1>
      <div className="mt-6 grid gap-6 text-base leading-relaxed text-muted">
        <section>
          <h2 className="mb-1 text-lg font-bold text-ink">Your Gemini key</h2>
          <p>TubeScript saves your key in this browser so it works across visits. When you use Gemini features, the key is sent to TubeScript’s server and used to authenticate requests to Google. Your Gemini project’s limits and billing apply. Select <strong>Remove key</strong> in Settings to clear the saved copy. You can revoke the key in Google AI Studio.</p>
        </section>
        <section>
          <h2 className="mb-1 text-lg font-bold text-ink">Video links and questions</h2>
          <p>TubeScript sends the public YouTube video link to Gemini for transcription or frame inspection. For chat, Gemini receives your question, relevant video context, and recent messages. YouTube’s embedded player connects to YouTube for playback. Review the <a href="https://ai.google.dev/gemini-api/terms" className="text-accent underline">Gemini API terms</a> and <a href="https://policies.google.com/privacy" className="text-accent underline">Google privacy policy</a> for information about Google’s handling of these requests.</p>
        </section>
        <section>
          <h2 className="mb-1 text-lg font-bold text-ink">Social videos</h2>
          <p>TubeScript retrieves the public MP4 from the platform and temporarily stages it for playback or download. When you choose to analyze a social video, TubeScript uploads the MP4 to the Gemini Files API using your key. Google retains the file for up to 48 hours so chat can inspect frames. Downloads from the Downloads page use the platform only.</p>
        </section>
        <section>
          <h2 className="mb-1 text-lg font-bold text-ink">What TubeScript keeps</h2>
          <p>TubeScript has no accounts. Chat history stays in the open workspace. A generated YouTube transcript may be reused from server memory for up to one hour. The app uses a short-lived network identifier to limit requests, and records error codes and request IDs for troubleshooting.</p>
        </section>
        <section>
          <h2 className="mb-1 text-lg font-bold text-ink">Get help</h2>
          <p>Report a problem through the <a href="https://github.com/07rjain/youtube-analyser/issues" className="text-accent underline">TubeScript issue tracker</a>. Issues are public. Keep keys, private questions, and sensitive transcript content out of your report.</p>
        </section>
      </div>
    </main>
  );
}
