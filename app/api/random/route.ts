import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildFeedWhereClause } from "@/lib/get-post";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const filters = {
      q: sp.get("q") || undefined,
      tag: sp.get("tag") || undefined,
      artist: sp.get("artist") || undefined,
      translator: sp.get("translator") || undefined,
      type: sp.get("type") || undefined,
    };

    const { filterWhere } = buildFeedWhereClause(filters);
    const total = await prisma.translatedPost.count({ where: filterWhere });

    if (total === 0) {
      return NextResponse.json(
        { error: "No matching comics found for current filters." },
        { status: 404 },
      );
    }

    const randomOffset = Math.floor(Math.random() * total);
    const picked = await prisma.translatedPost.findFirst({
      where: filterWhere,
      skip: randomOffset,
      orderBy: { postedAt: "desc" },
      select: {
        tweetId: true,
        originalPostId: true,
      },
    });

    if (!picked) {
      return NextResponse.json(
        { error: "Could not pick a random comic." },
        { status: 404 },
      );
    }

    return NextResponse.json({
      origId: picked.originalPostId,
      tlTweetId: picked.tweetId,
    });
  } catch (err) {
    console.error("Random comic API error:", err);
    return NextResponse.json(
      { error: "Internal server error." },
      { status: 500 },
    );
  }
}
