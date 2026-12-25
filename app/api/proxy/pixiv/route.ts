// app/api/proxy/pixiv/route.ts
import { NextRequest, NextResponse } from "next/server";

const ALLOWED_PIXIV_IMAGE_HOSTS = new Set([
  "i.pximg.net",
  "s.pximg.net",
  "i-f.pximg.net",
  "i.pixiv.cat",
]);

function parseAllowedPixivImageUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      ALLOWED_PIXIV_IMAGE_HOSTS.has(host) ||
      host.endsWith(".pximg.net")
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const rawImageUrl = req.nextUrl.searchParams.get("url");

  if (!rawImageUrl) {
    return new NextResponse("Missing url parameter", { status: 400 });
  }

  const targetUrl = parseAllowedPixivImageUrl(rawImageUrl);
  if (!targetUrl) {
    return new NextResponse("Forbidden image host", { status: 403 });
  }

  try {
    const res = await fetch(targetUrl.toString(), {
      headers: {
        Referer: "https://www.pixiv.net/",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return new NextResponse(`Upstream Pixiv error: ${res.status}`, {
        status: res.status,
      });
    }

    const contentType = res.headers.get("content-type") || "image/png";
    if (!contentType.toLowerCase().startsWith("image/")) {
      return new NextResponse("Upstream resource is not an image", {
        status: 415,
      });
    }

    const buffer = await res.arrayBuffer();

    return new NextResponse(buffer, {
      headers: {
        "Content-Type": contentType,
        // Cache aggressively on Browser & Cloudflare Edge (1 year) to protect Render bandwidth
        "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
        "CDN-Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Proxy Pixiv error:", error);
    return new NextResponse("Failed to proxy image", { status: 500 });
  }
}
