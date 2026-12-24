import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSmallThumbnailUrl } from "@/lib/image-url";
import { getCreatorHref } from "@/lib/creator-url";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const artistHandle = (searchParams.get("artistHandle") || "").trim();
    const artistName = (searchParams.get("artistName") || "").trim();
    const excludeOrigId = (searchParams.get("excludeOrigId") || "").trim();
    const tagSlug = (searchParams.get("tagSlug") || "").trim().toLowerCase();
    const tagName = (searchParams.get("tagName") || "").trim();
    const limit = Math.min(6, Math.max(1, parseInt(searchParams.get("limit") || "4", 10) || 4));

    const cleanHandle = artistHandle.replace(/^@+/, "");
    const hasRealArtist =
      Boolean(cleanHandle) && cleanHandle.toLowerCase() !== "unknown";

    let mode: "artist" | "character" = "artist";
    let label = artistName || artistHandle || "this artist";
    let filterHref = hasRealArtist
      ? getCreatorHref(artistHandle) || `/?artist=${encodeURIComponent(artistHandle)}`
      : "/";

    let rows: {
      id: string;
      tweetId: string;
      mediaUrls: string[];
      translator: { handle: string };
      originalPost: {
        id: string;
        mediaUrls: string[];
        chapterLabel: string | null;
        seriesOrder: number | null;
        artist: { name: string; handle: string };
      };
    }[] = [];

    if (hasRealArtist) {
      rows = await prisma.translatedPost.findMany({
        where: {
          parentPostId: null,
          ...(excludeOrigId ? { originalPostId: { not: excludeOrigId } } : {}),
          originalPost: {
            artist: {
              OR: [
                { handle: { equals: artistHandle, mode: "insensitive" } },
                { handle: { equals: cleanHandle, mode: "insensitive" } },
                { handle: { equals: `@${cleanHandle}`, mode: "insensitive" } },
              ],
            },
          },
        },
        orderBy: { postedAt: "desc" },
        take: limit,
        select: {
          id: true,
          tweetId: true,
          mediaUrls: true,
          translator: { select: { handle: true } },
          originalPost: {
            select: {
              id: true,
              mediaUrls: true,
              chapterLabel: true,
              seriesOrder: true,
              artist: { select: { name: true, handle: true } },
            },
          },
        },
      });
    }

    // Fallback to primary Uma character if artist has no other comics
    if (rows.length === 0 && tagSlug) {
      mode = "character";
      label = tagName || tagSlug;
      filterHref = `/?tag=${encodeURIComponent(tagSlug)}`;

      rows = await prisma.translatedPost.findMany({
        where: {
          parentPostId: null,
          ...(excludeOrigId ? { originalPostId: { not: excludeOrigId } } : {}),
          originalPost: {
            tags: {
              some: {
                tag: { slug: tagSlug },
              },
            },
          },
        },
        orderBy: { postedAt: "desc" },
        take: limit,
        select: {
          id: true,
          tweetId: true,
          mediaUrls: true,
          translator: { select: { handle: true } },
          originalPost: {
            select: {
              id: true,
              mediaUrls: true,
              chapterLabel: true,
              seriesOrder: true,
              artist: { select: { name: true, handle: true } },
            },
          },
        },
      });
    }

    const items = rows.map((r) => {
      const rawThumb = r.mediaUrls[0] || r.originalPost.mediaUrls[0] || "";
      return {
        origId: r.originalPost.id,
        transId: r.tweetId,
        artistName: r.originalPost.artist.name,
        translatorHandle: r.translator.handle,
        thumbnail: rawThumb ? getSmallThumbnailUrl(rawThumb) : "",
        pagesCount: Math.max(r.mediaUrls.length, r.originalPost.mediaUrls.length, 1),
        chapterLabel:
          r.originalPost.chapterLabel ||
          (r.originalPost.seriesOrder ? `Ch. ${r.originalPost.seriesOrder}` : null),
      };
    });

    return NextResponse.json(
      { mode, label, filterHref, items },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        },
      },
    );
  } catch (error) {
    console.error("[Related Comics API] Error:", error);
    return NextResponse.json({ items: [] }, { status: 200 });
  }
}
