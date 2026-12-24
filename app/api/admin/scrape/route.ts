import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { scrapeSinglePost } from "@/lib/scrape-single-api";
import { revalidateComicCaches } from "@/lib/cache-invalidation";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    const originalUrl =
      typeof body?.originalUrl === "string" && body.originalUrl.trim()
        ? body.originalUrl.trim()
        : undefined;
    const language = "en";

    if (!url) {
      return NextResponse.json(
        { error: "Please enter a Twitter/X translated post URL." },
        { status: 400 }
      );
    }

    const result = await scrapeSinglePost({
      inputUrl: url,
      explicitOriginalUrl: originalUrl,
      targetLanguage: language,
    });

    revalidateComicCaches({
      postIds: [result.originalPostId, result.transTweetId],
    });

    return NextResponse.json({
      ok: true,
      result: {
        ...result,
        comicPath: `/post/${result.originalPostId}?tl=${result.transTweetId}`,
      },
    });
  } catch (error) {
    console.error("[Admin Scrape POST] Error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to scrape comic URL.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
