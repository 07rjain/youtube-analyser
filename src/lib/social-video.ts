export type SocialPlatform = "facebook" | "x" | "instagram" | "tiktok";

export interface SocialVideo {
  platform: SocialPlatform;
  url: URL;
  short: boolean;
}

export const PLATFORM_NAMES: Record<SocialPlatform, string> = {
  facebook: "Facebook",
  x: "X",
  instagram: "Instagram",
  tiktok: "TikTok",
};

export function parseSocialVideo(input: string): SocialVideo | null {
  let source: URL;
  try {
    const text = input.trim();
    if (!text || text.length > 2048) return null;
    source = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }

  if (!["https:", "http:"].includes(source.protocol) || source.username || source.password || source.port) return null;

  const host = source.hostname.toLowerCase();
  const pathname = source.pathname.replace(/\/+$/, "");
  const make = (platform: SocialPlatform, origin: string, path: string, short = false): SocialVideo => ({
    platform, url: new URL(path, origin), short,
  });

  if (["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com", "fb.com", "www.fb.com", "fb.watch", "www.fb.watch"].includes(host)) {
    const base = "https://www.facebook.com";
    if (/^(www\.)?fb\.watch$/.test(host)) {
      return /^\/[\w-]+$/.test(pathname) ? make("facebook", "https://fb.watch", pathname, true) : null;
    }
    if (/^\/share\/[prv]\/[-\w]+$/.test(pathname)) return make("facebook", base, pathname, true);
    if (/^\/reels?\/\d+$/.test(pathname)) return make("facebook", base, pathname.replace(/^\/reels\//, "/reel/"));
    if (/^\/[\w.]+\/videos\/(?:[\w-]+\/)?\d+$/.test(pathname)) return make("facebook", base, pathname);
    if (/^\/[\w.]+\/posts\/(?:pfbid[a-zA-Z0-9]+|\d+)$/.test(pathname)) return make("facebook", base, pathname);
    if (["/watch", "/video.php", "/video/video.php"].includes(pathname)) {
      const id = source.searchParams.get("v");
      if (id && /^\d+$/.test(id)) return make("facebook", base, `/watch/?v=${id}`);
    }
    return null;
  }

  if (["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"].includes(host)) {
    const post = /^\/(?:[\w]+\/status|i\/web\/status|statuses|i\/status)\/(\d{1,24})(\/video\/[1-9]\d?)?$/.exec(pathname);
    return post ? make("x", "https://x.com", `/i/web/status/${post[1]}${post[2] ?? ""}`) : null;
  }

  if (["instagram.com", "www.instagram.com", "m.instagram.com"].includes(host)) {
    const base = "https://www.instagram.com";
    if (/^\/share\/(?:reel\/)?[\w-]+$/.test(pathname)) return make("instagram", base, pathname, true);
    const post = /^\/(?:[\w.]+\/)?(p|reels?|tv)\/([\w-]+)$/.exec(pathname);
    return post ? make("instagram", base, `/${post[1] === "reels" ? "reel" : post[1]}/${post[2]}/`) : null;
  }

  if (["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"].includes(host)) {
    const base = "https://www.tiktok.com";
    if ((host === "vm.tiktok.com" || host === "vt.tiktok.com") && /^\/[\w-]+$/.test(pathname)) {
      return make("tiktok", `https://${host}`, `${pathname}/`, true);
    }
    if (/^\/t\/[\w-]+$/.test(pathname)) return make("tiktok", base, `${pathname}/`, true);
    if (/^\/@[\w.-]+\/video\/\d+$/.test(pathname)) return make("tiktok", base, pathname);
  }

  return null;
}
