import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSmallThumbnailUrl } from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";

export const dynamic = "force-dynamic";

interface ForYouRequestBody {
  tagSlugs?: unknown;
  artistNames?: unknown;
  creatorHandles?: unknown;
  excludeOrigIds?: unknown;
  excludeTransIds?: unknown;
  offset?: unknown;
  limit?: unknown;
}

function sanitizeStringList(val: unknown, maxItems: number, maxLen = 80): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ForYouRequestBody;

    const tagSlugs = sanitizeStringList(body.tagSlugs, 6, 60).filter(
      (s) => s.toLowerCase() !== "umamusume",
    );
    const artistNames = sanitizeStringList(body.artistNames, 6, 80);
    const rawHandles = sanitizeStringList(body.creatorHandles, 8, 60);
    const excludeOrigIds = sanitizeStringList(body.excludeOrigIds, 120, 60);
    const excludeTransIds = sanitizeStringList(body.excludeTransIds, 120, 60);

    const limit = Math.min(8, Math.max(1, Number(body.limit) || 4));
    const offset = Math.max(0, Math.min(40, Number(body.offset) || 0));

    if (
      tagSlugs.length === 0 &&
      artistNames.length === 0 &&
      rawHandles.length === 0
    ) {
      return NextResponse.json({ items: [], favoriteTags: [] });
    }

    const handleVariants = Array.from(
      new Set(
        rawHandles.flatMap((h) => {
          const clean = h.replace(/^@+/, "");
          return clean ? [clean, `@${clean}`] : [];
        }),
      ),
    );

    const orClauses: Prisma.TranslatedPostWhereInput[] = [];
    if (tagSlugs.length > 0) {
      orClauses.push({
        originalPost: {
          tags: { some: { tag: { slug: { in: tagSlugs } } } },
        },
      });
    }
    if (artistNames.length > 0) {
      orClauses.push({
        originalPost: {
          artist: { name: { in: artistNames } },
        },
      });
    }
    if (handleVariants.length > 0) {
      orClauses.push({
        originalPost: {
          artist: { handle: { in: handleVariants } },
        },
      });
      orClauses.push({
        translator: { handle: { in: handleVariants } },
      });
    }

    const andFilters: Prisma.TranslatedPostWhereInput[] = [{ OR: orClauses }];
    if (excludeOrigIds.length > 0) {
      andFilters.push({ originalPostId: { notIn: excludeOrigIds } });
    }
    if (excludeTransIds.length > 0) {
      andFilters.push({ tweetId: { notIn: excludeTransIds } });
    }

    const [candidates, favoriteTagRows] = await Promise.all([
      prisma.translatedPost.findMany({
        where: {
          parentPostId: null,
          AND: andFilters,
        },
        orderBy: [{ viewCount: "desc" }, { postedAt: "desc" }],
        take: 36,
        select: {
          id: true,
          tweetId: true,
          mediaUrls: true,
          viewCount: true,
          translator: { select: { handle: true } },
          originalPost: {
            select: {
              id: true,
              mediaUrls: true,
              chapterLabel: true,
              seriesOrder: true,
              artist: { select: { name: true, handle: true } },
              tags: {
                select: {
                  tag: {
                    select: {
                      slug: true,
                      name: true,
                      category: true,
                      colorCode: true,
                    },
                  },
                },
              },
            },
          },
        },
      }),
      tagSlugs.length > 0
        ? prisma.tag.findMany({
            where: { slug: { in: tagSlugs } },
            select: { slug: true, name: true, colorCode: true },
          })
        : Promise.resolve([]),
    ]);

    const tagSlugSet = new Set(tagSlugs.map((s) => s.toLowerCase()));
    const artistNameSet = new Set(artistNames.map((n) => n.toLowerCase()));
    const cleanHandleSet = new Set(
      rawHandles.map((h) => h.replace(/^@+/, "").toLowerCase()),
    );

    // Score & diversify candidates so a single artist doesn't flood all 4 picks
    const scored = candidates.map((c) => {
      const matchedTag = c.originalPost.tags
        .map((pt) => pt.tag)
        .find((t) => tagSlugSet.has(t.slug.toLowerCase()));
      const cleanArtistHandle = c.originalPost.artist.handle
        .replace(/^@+/, "")
        .toLowerCase();
      const cleanTlHandle = c.translator.handle
        .replace(/^@+/, "")
        .toLowerCase();

      const matchedArtist =
        artistNameSet.has(c.originalPost.artist.name.toLowerCase()) ||
        cleanHandleSet.has(cleanArtistHandle);
      const matchedTranslator = cleanHandleSet.has(cleanTlHandle);

      let score = 0;
      if (matchedTag) score += 4;
      if (matchedArtist) score += 3;
      if (matchedTranslator) score += 1.5;
      score += Math.min(2, (c.viewCount || 0) * 0.15);

      let reasonLabel = "Picked for you";
      let reasonColor = "#3db4f2";

      if (matchedTag) {
        reasonLabel = `✨ ${matchedTag.name}`;
        reasonColor = getCharacterColor(matchedTag.slug, matchedTag.colorCode);
      } else if (matchedArtist) {
        reasonLabel = `🎨 By ${c.originalPost.artist.name}`;
        reasonColor = "#f43f5e";
      } else if (matchedTranslator) {
        const cleanTl = c.translator.handle.startsWith("@")
          ? c.translator.handle
          : `@${c.translator.handle}`;
        reasonLabel = `💬 TL ${cleanTl}`;
        reasonColor = "#eab308";
      }

      return {
        c,
        score,
        reasonLabel,
        reasonColor,
        artistKey: cleanArtistHandle || c.originalPost.artist.name.toLowerCase(),
      };
    });

    scored.sort((a, b) => b.score - a.score);

    // Deduplicate by originalPostId and cap max 2 per artist
    const diversified: typeof scored = [];
    const seenOrig = new Set<string>();
    const artistCounts = new Map<string, number>();

    for (const entry of scored) {
      if (seenOrig.has(entry.c.originalPost.id)) continue;
      const count = artistCounts.get(entry.artistKey) || 0;
      if (count >= 2) continue;
      seenOrig.add(entry.c.originalPost.id);
      artistCounts.set(entry.artistKey, count + 1);
      diversified.push(entry);
    }

    const totalPool = diversified.length;
    const picked: typeof scored = [];
    if (totalPool > 0) {
      const start = (offset * limit) % totalPool;
      for (let i = 0; i < Math.min(limit, totalPool); i++) {
        picked.push(diversified[(start + i) % totalPool]);
      }
    }

    const items = picked.map(({ c, reasonLabel, reasonColor }) => {
      const rawCover = c.mediaUrls[0] || c.originalPost.mediaUrls[0] || "";
      return {
        id: c.id,
        origId: c.originalPost.id,
        transId: c.tweetId,
        artistName: c.originalPost.artist.name,
        translatorHandle: c.translator.handle,
        coverUrl: rawCover ? getSmallThumbnailUrl(rawCover) : null,
        pagesCount: Math.max(
          c.mediaUrls.length,
          c.originalPost.mediaUrls.length,
          1,
        ),
        chapterLabel:
          c.originalPost.chapterLabel ||
          (c.originalPost.seriesOrder ? `Ch. ${c.originalPost.seriesOrder}` : null),
        reasonLabel,
        reasonColor,
      };
    });

    const favoriteTagMap = new Map(favoriteTagRows.map((t) => [t.slug, t]));
    const favoriteTags = tagSlugs
      .map((s) => favoriteTagMap.get(s))
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .slice(0, 4)
      .map((t) => ({
        slug: t.slug,
        name: t.name,
        colorCode: getCharacterColor(t.slug, t.colorCode),
      }));

    return NextResponse.json({
      items,
      favoriteTags,
      hasMore: totalPool > limit,
    });
  } catch (err) {
    console.error("[For You API] Error:", err);
    return NextResponse.json({ items: [], favoriteTags: [] });
  }
}
