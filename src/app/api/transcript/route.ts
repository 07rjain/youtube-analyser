import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { limitRequests, missingGeminiKey, readJsonObject, requestGeminiKey } from "@/lib/api-request";
import { getCachedTranscript, setCachedTranscript } from "@/lib/cache";
import { getDemoTranscript } from "@/lib/demo";
import { geminiErrorResponse, transcribeSocialVideoWithGemini, transcribeYouTubeWithGemini } from "@/lib/gemini";
import { DEFAULT_MODEL_ID, isValidGeminiModelId } from "@/lib/models";
import { downloadSocialVideo, DownloadError, streamSocialMedia } from "@/lib/social-download";
import { parseSocialVideo } from "@/lib/social-video";
import { extractVideoId } from "@/lib/youtube";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Start the analysis from TubeScript." }, { status: 403 });
  }

  const body = await readJsonObject(request, 8_192);
  if (body instanceof NextResponse) return body;

  if (body.demo === true) return NextResponse.json(getDemoTranscript());

  const videoId = typeof body.url === "string" ? extractVideoId(body.url) : null;
  const socialVideo = !videoId && typeof body.url === "string" ? parseSocialVideo(body.url) : null;
  if (!videoId && !socialVideo) {
    return NextResponse.json({ error: "Enter a public video link from YouTube, Facebook, Instagram, X, or TikTok." }, { status: 400 });
  }

  const model = isValidGeminiModelId(body.model) ? body.model.trim() : DEFAULT_MODEL_ID;
  const apiKey = requestGeminiKey(body.geminiApiKey);
  if (apiKey instanceof NextResponse) return apiKey;
  if (!apiKey) return missingGeminiKey();

  if (videoId && body.forceRefresh !== true) {
    const cached = getCachedTranscript(videoId, model);
    if (cached) return NextResponse.json(cached);
  }
  const limited = limitRequests(request, "transcript");
  if (limited) return limited;

  const requestId = randomUUID().slice(0, 8);
  try {
    if (videoId) {
      const transcript = await transcribeYouTubeWithGemini(videoId, model, apiKey);
      setCachedTranscript(videoId, model, transcript);
      return NextResponse.json(transcript);
    }
    if (socialVideo) {
      const file = await downloadSocialVideo(socialVideo, request.signal);
      let streaming = false;
      try {
        const transcript = await transcribeSocialVideoWithGemini(socialVideo, file, model, apiKey, request.signal);
        const headers = { "Cache-Control": "private, no-store" };
        if (request.headers.get("accept") !== "multipart/form-data") {
          return NextResponse.json(transcript, { headers });
        }

        // Send the exact MP4 Gemini analyzed alongside the transcript.
        const boundary = randomUUID();
        const header = [
          `--${boundary}`,
          'Content-Disposition: form-data; name="transcript"',
          "Content-Type: application/json",
          "",
          JSON.stringify(transcript),
          `--${boundary}`,
          'Content-Disposition: form-data; name="video"; filename="video.mp4"',
          "Content-Type: video/mp4",
          "",
          "",
        ].join("\r\n");
        const response = new Response(streamSocialMedia(file, request.signal, {
          header,
          footer: `\r\n--${boundary}--\r\n`,
        }), { headers: { ...headers, "Content-Type": `multipart/form-data; boundary=${boundary}` } });
        streaming = true;
        return response;
      } finally {
        if (!streaming) await file.dispose();
      }
    }
    return NextResponse.json({ error: "Invalid video source." }, { status: 400 });
  } catch (error) {
    if (error instanceof DownloadError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const { message, code, status } = geminiErrorResponse(error, "Could not transcribe this video.");
    console.error(`[transcript][${requestId}] ${code}`);
    return NextResponse.json({ error: message, code, requestId }, { status });
  }
}
