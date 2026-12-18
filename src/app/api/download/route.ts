import { NextResponse } from "next/server";
import { limitRequests, readJsonObject } from "@/lib/api-request";
import { downloadSocialVideo, DownloadError, streamSocialMedia } from "@/lib/social-download";
import { parseSocialVideo } from "@/lib/social-video";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Start the download from TubeScript." }, { status: 403 });
  }

  const body = await readJsonObject(request, 8_192);
  if (body instanceof NextResponse) return body;
  const video = typeof body.url === "string" ? parseSocialVideo(body.url) : null;
  if (!video) {
    return NextResponse.json(
      { error: "Enter a public video or Reel link from Facebook, X, Instagram, or TikTok." },
      { status: 400 }
    );
  }

  const limited = limitRequests(request, "download");
  if (limited) return limited;

  try {
    const file = await downloadSocialVideo(video, request.signal);
    return new Response(streamSocialMedia(file, request.signal), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="${video.platform}-video.mp4"`,
        "Cache-Control": "private, no-store",
        ...(file.hasAudio === undefined ? {} : { "X-Video-Audio": file.hasAudio ? "present" : "missing" }),
      },
    });
  } catch (error) {
    if (error instanceof DownloadError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "The download could not be completed. Try again." }, { status: 502 });
  }
}
