import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { revalidateComicCaches } from "@/lib/cache-invalidation";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/admin-auth";
import { recordAdminAudit, snapshotOriginalPost } from "@/lib/admin-audit";
import { getSmallThumbnailUrl, getThumbnailUrl } from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";
import { scrapeTweetData } from "@/lib/api-twitter-scraper";
import { scrapePixivMetadata, extractPixivId } from "@/lib/scraper-pixiv";
import charactersConfig from "@/config/characters.json";
import themesConfig from "@/config/themes.json";

export const maxDuration = 60;

interface CharacterConfigEntry {
  slug: string;
  name: string;
  jp?: string;
  aliases?: string[];
}

interface ThemeConfigEntry {
  slug: string;
  name: string;
  jp?: string;
  category: "THEME" | "EVENT";
  colorCode: string;
}

const CHARACTER_MAP = new Map<string, CharacterConfigEntry>(
  (charactersConfig as CharacterConfigEntry[]).map((c) => [c.slug, c])
);
const THEME_MAP = new Map<string, ThemeConfigEntry>(
  (themesConfig as ThemeConfigEntry[]).map((t) => [t.slug, t])
);

export async function GET(request: NextRequest) {
  if (!(await getAdminSession())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim();
    const filter = (searchParams.get("filter") || "all").toLowerCase();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.TranslatedPostWhereInput = {
      parentPostId: null,
    };

    const andConditions: Prisma.TranslatedPostWhereInput[] = [];

    if (filter === "untagged") {
      andConditions.push({
        originalPost: {
          tags: { none: {} },
        },
      });
    } else if (filter === "noseries") {
      andConditions.push({
        originalPost: {
          seriesId: null,
        },
      });
    } else if (filter === "multipart") {
      andConditions.push({
        childParts: { some: {} },
      });
    }

    if (q) {
      const cleanQ = q.replace(/^@+/, "");
      andConditions.push({
        OR: [
          { id: { equals: q } },
          { tweetId: { contains: cleanQ, mode: "insensitive" } },
          { content: { contains: q, mode: "insensitive" } },
          { translator: { handle: { contains: cleanQ, mode: "insensitive" } } },
          { translator: { name: { contains: q, mode: "insensitive" } } },
          { originalPost: { id: { equals: q } } },
          { originalPost: { tweetId: { contains: cleanQ, mode: "insensitive" } } },
          { originalPost: { content: { contains: q, mode: "insensitive" } } },
          { originalPost: { artist: { handle: { contains: cleanQ, mode: "insensitive" } } } },
          { originalPost: { artist: { name: { contains: q, mode: "insensitive" } } } },
          { originalPost: { series: { title: { contains: q, mode: "insensitive" } } } },
          {
            originalPost: {
              tags: {
                some: {
                  tag: {
                    OR: [
                      { name: { contains: q, mode: "insensitive" } },
                      { jpName: { contains: q, mode: "insensitive" } },
                      { slug: { contains: cleanQ, mode: "insensitive" } },
                    ],
                  },
                },
              },
            },
          },
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const [total, rows] = await Promise.all([
      prisma.translatedPost.count({ where }),
      prisma.translatedPost.findMany({
        where,
        orderBy: { postedAt: "desc" },
        skip,
        take: limit,
        include: {
          translator: { select: { id: true, handle: true, name: true } },
          _count: { select: { childParts: true } },
          originalPost: {
            include: {
              artist: { select: { id: true, handle: true, name: true } },
              series: { select: { id: true, title: true, slug: true, isVerified: true } },
              tags: {
                include: {
                  tag: { select: { id: true, slug: true, name: true, jpName: true, colorCode: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    const items = rows.map((row) => {
      const rawThumb = row.mediaUrls[0] || row.originalPost.mediaUrls[0] || "";
      return {
        transId: row.id,
        transTweetId: row.tweetId,
        transTweetUrl: row.tweetUrl,
        transContent: row.content || "",
        postedAt: row.postedAt.toISOString(),
        mediaCount: row.mediaUrls.length,
        mediaUrls: row.mediaUrls.map((u) => getThumbnailUrl(u)),
        origMediaUrls: row.originalPost.mediaUrls.map((u) => getThumbnailUrl(u)),
        thumbnail: rawThumb ? getSmallThumbnailUrl(rawThumb) : "",
        childPartsCount: row._count.childParts,
        translator: row.translator,
        origId: row.originalPost.id,
        origTweetId: row.originalPost.tweetId,
        origTweetUrl: row.originalPost.tweetUrl,
        origContent: row.originalPost.content || "",
        artist: row.originalPost.artist,
        series: row.originalPost.series,
        seriesOrder: row.originalPost.seriesOrder,
        chapterLabel: row.originalPost.chapterLabel,
        tags: row.originalPost.tags.map((pt) => ({
          id: pt.tag.id,
          slug: pt.tag.slug,
          name: pt.tag.name,
          jpName: pt.tag.jpName,
          colorCode: getCharacterColor(pt.tag.slug, pt.tag.colorCode),
          isManual: pt.isManual,
        })),
      };
    });

    return NextResponse.json({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error("[Admin Posts GET] Error:", error);
    return NextResponse.json({ error: "Failed to load posts" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = typeof body?.action === "string" ? body.action.toUpperCase() : "UPDATE_POST";
    const origPostId = typeof body?.origPostId === "string" ? body.origPostId.trim() : "";
    const transPostId = typeof body?.transPostId === "string" ? body.transPostId.trim() : "";

    if (!origPostId) {
      return NextResponse.json({ error: "Missing origPostId" }, { status: 400 });
    }

    const existing = await prisma.originalPost.findUnique({
      where: { id: origPostId },
      include: { tags: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "OriginalPost not found" }, { status: 404 });
    }

    const beforeSnap = await snapshotOriginalPost(origPostId);

    // -----------------------------------------------------------------
    // ACTION A: UPDATE_ORIGINAL_LINK (Discord Bot parity: Pixiv + X auto-fetch)
    // -----------------------------------------------------------------
    if (action === "UPDATE_ORIGINAL_LINK") {
      const sourceUrl =
        typeof body?.sourceUrl === "string" ? body.sourceUrl.trim() : "";
      const autoFetch = body?.autoFetch !== false;

      if (!sourceUrl) {
        return NextResponse.json(
          { error: "Please enter a valid X/Twitter or Pixiv URL." },
          { status: 400 }
        );
      }

      if (!autoFetch) {
        await prisma.originalPost.update({
          where: { id: origPostId },
          data: { tweetUrl: sourceUrl },
        });
        revalidateComicCaches({ postIds: [origPostId, transPostId] });
        await recordAdminAudit({
          session,
          entityType: "POST",
          entityId: origPostId,
          action: "UPDATE_ORIGINAL_LINK",
          summary: `Updated original link for ${beforeSnap?.artistHandle || origPostId} -> ${sourceUrl}`,
          beforeSnapshot: beforeSnap,
          afterSnapshot: await snapshotOriginalPost(origPostId),
        });
        return NextResponse.json({ ok: true, note: "Updated original URL" });
      }

      const pixivId = extractPixivId(sourceUrl);
      const tweetIdMatch = sourceUrl.match(/status\/(\d+)/);

      if (pixivId) {
        const pixivData = await scrapePixivMetadata(sourceUrl);
        if (!pixivData || pixivData.mediaUrls.length === 0) {
          return NextResponse.json(
            { error: "Could not fetch images from this Pixiv artwork (private/deleted/R-18)." },
            { status: 400 }
          );
        }

        const artistHandle = `@${pixivData.artistAccount}`;
        const creator = await prisma.creator.upsert({
          where: { handle: artistHandle },
          update: { name: pixivData.artistName, profileUrl: pixivData.profileUrl },
          create: {
            handle: artistHandle,
            name: pixivData.artistName,
            profileUrl: pixivData.profileUrl,
            role: "ARTIST",
          },
        });

        const pixivUniqueId = `pixiv-${pixivId}`;
        const duplicateOrig = await prisma.originalPost.findUnique({
          where: { tweetId: pixivUniqueId },
        });

        if (duplicateOrig && duplicateOrig.id !== origPostId) {
          await prisma.translatedPost.updateMany({
            where: {
              OR: [
                ...(transPostId ? [{ id: transPostId }] : []),
                { originalPostId: origPostId },
              ],
            },
            data: { originalPostId: duplicateOrig.id },
          });

          await prisma.originalPost.update({
            where: { id: duplicateOrig.id },
            data: {
              mediaUrls: pixivData.mediaUrls,
              mediaCount: pixivData.mediaUrls.length,
              content: pixivData.title || undefined,
              postedAt: new Date(pixivData.postedAt),
              artistId: creator.id,
            },
          });

          const remaining = await prisma.translatedPost.count({
            where: { originalPostId: origPostId },
          });
          if (remaining === 0) {
            await prisma.postTag.deleteMany({ where: { postId: origPostId } });
            await prisma.originalPost.delete({ where: { id: origPostId } }).catch(() => {});
          }
        } else {
          await prisma.originalPost.update({
            where: { id: origPostId },
            data: {
              tweetId: pixivUniqueId,
              tweetUrl: `https://www.pixiv.net/artworks/${pixivId}`,
              content: pixivData.title || "",
              mediaUrls: pixivData.mediaUrls,
              mediaCount: pixivData.mediaUrls.length,
              postedAt: new Date(pixivData.postedAt),
              artist: { connect: { id: creator.id } },
            },
          });
        }

        revalidateComicCaches({
          postIds: [origPostId, transPostId, duplicateOrig?.id],
          creatorHandles: [beforeSnap?.artistHandle, artistHandle],
        });
        await recordAdminAudit({
          session,
          entityType: "POST",
          entityId: origPostId,
          action: "UPDATE_ORIGINAL_LINK",
          summary: `Linked Pixiv #${pixivId} by ${pixivData.artistName} (${pixivData.mediaUrls.length} raw pages)`,
          beforeSnapshot: beforeSnap,
          afterSnapshot: await snapshotOriginalPost(origPostId),
        });
        return NextResponse.json({
          ok: true,
          note: `Linked Pixiv #${pixivId} by ${pixivData.artistName} (${pixivData.mediaUrls.length} raw pages)`,
        });
      }

      if (tweetIdMatch) {
        const tweetId = tweetIdMatch[1];
        const tweetUrl = `https://x.com/i/status/${tweetId}`;
        const scraped = await scrapeTweetData(tweetUrl);

        let artistId: string | undefined;
        let artistLabel = "";

        if (scraped?.artistHandle) {
          const cleanHandle = scraped.artistHandle.replace(/^@+/, "").trim();
          const dbArtistHandle = `@${cleanHandle}`;
          const artistName = scraped.artistName || cleanHandle;
          const profileUrl = `https://x.com/${cleanHandle}`;
          const existingCreator = await prisma.creator.findFirst({
            where: {
              OR: [
                { handle: { equals: dbArtistHandle, mode: "insensitive" } },
                { handle: { equals: cleanHandle, mode: "insensitive" } },
              ],
            },
          });
          const creator = existingCreator
            ? await prisma.creator.update({
                where: { id: existingCreator.id },
                data: { name: artistName, profileUrl },
              })
            : await prisma.creator.create({
                data: {
                  handle: dbArtistHandle,
                  name: artistName,
                  profileUrl,
                  role: "ARTIST",
                },
              });
          artistId = creator.id;
          artistLabel = ` by @${cleanHandle}`;
        }

        const duplicateOrig = await prisma.originalPost.findUnique({
          where: { tweetId },
        });

        if (duplicateOrig && duplicateOrig.id !== origPostId) {
          await prisma.translatedPost.updateMany({
            where: {
              OR: [
                ...(transPostId ? [{ id: transPostId }] : []),
                { originalPostId: origPostId },
              ],
            },
            data: { originalPostId: duplicateOrig.id },
          });

          if (scraped && scraped.mediaUrls.length > 0) {
            await prisma.originalPost.update({
              where: { id: duplicateOrig.id },
              data: {
                mediaUrls: scraped.mediaUrls,
                mediaCount: scraped.mediaUrls.length,
                ...(scraped.text ? { content: scraped.text } : {}),
                ...(scraped.postedAt ? { postedAt: scraped.postedAt } : {}),
                ...(artistId ? { artistId } : {}),
              },
            });
          }

          const remaining = await prisma.translatedPost.count({
            where: { originalPostId: origPostId },
          });
          if (remaining === 0) {
            await prisma.postTag.deleteMany({ where: { postId: origPostId } });
            await prisma.originalPost.delete({ where: { id: origPostId } }).catch(() => {});
          }
        } else {
          const updateData: Prisma.OriginalPostUpdateInput = {
            tweetId,
            tweetUrl,
            ...(artistId ? { artist: { connect: { id: artistId } } } : {}),
          };
          if (scraped && scraped.mediaUrls.length > 0) {
            updateData.mediaUrls = scraped.mediaUrls;
            updateData.mediaCount = scraped.mediaUrls.length;
            if (scraped.text) updateData.content = scraped.text;
            if (scraped.postedAt) updateData.postedAt = scraped.postedAt;
          }
          await prisma.originalPost.update({
            where: { id: origPostId },
            data: updateData,
          });
        }

        revalidateComicCaches({
          postIds: [origPostId, transPostId, duplicateOrig?.id],
          creatorHandles: [beforeSnap?.artistHandle, scraped?.artistHandle],
        });
        await recordAdminAudit({
          session,
          entityType: "POST",
          entityId: origPostId,
          action: "UPDATE_ORIGINAL_LINK",
          summary: `Updated X original source${artistLabel} (${scraped?.mediaUrls.length || 0} raw pages)`,
          beforeSnapshot: beforeSnap,
          afterSnapshot: await snapshotOriginalPost(origPostId),
        });
        return NextResponse.json({
          ok: true,
          note: `Updated X original source${artistLabel} (${scraped?.mediaUrls.length || 0} raw pages)`,
        });
      }

      return NextResponse.json(
        { error: "Link must be a valid X/Twitter status URL or Pixiv artwork URL." },
        { status: 400 }
      );
    }

    // -----------------------------------------------------------------
    // ACTION B: FIX_BROKEN_MEDIA (Discord Bot parity: Re-scrape Raw / TL images)
    // -----------------------------------------------------------------
    if (action === "FIX_BROKEN_MEDIA") {
      const target = body?.target === "ORIGINAL" ? "ORIGINAL" : "TRANSLATED";
      const sourceUrl =
        typeof body?.sourceUrl === "string" ? body.sourceUrl.trim() : "";

      if (!sourceUrl) {
        return NextResponse.json(
          { error: "Missing source URL to fetch images from." },
          { status: 400 }
        );
      }

      let mediaUrls: string[] = [];
      let textContent: string | undefined;

      const pixivId = extractPixivId(sourceUrl);
      if (pixivId) {
        const pixivScraped = await scrapePixivMetadata(sourceUrl);
        if (!pixivScraped || pixivScraped.mediaUrls.length === 0) {
          return NextResponse.json(
            { error: "No images found in that Pixiv artwork." },
            { status: 400 }
          );
        }
        mediaUrls = pixivScraped.mediaUrls;
        textContent = pixivScraped.title;
      } else {
        const scraped = await scrapeTweetData(sourceUrl);
        if (!scraped || scraped.mediaUrls.length === 0) {
          return NextResponse.json(
            { error: "No images found in that Twitter/X post." },
            { status: 400 }
          );
        }
        mediaUrls = scraped.mediaUrls;
        textContent = scraped.text;
      }

      if (target === "ORIGINAL") {
        await prisma.originalPost.update({
          where: { id: origPostId },
          data: {
            mediaUrls,
            mediaCount: mediaUrls.length,
            ...(textContent ? { content: textContent } : {}),
          },
        });
      } else {
        const trans = await prisma.translatedPost.findFirst({
          where: transPostId ? { id: transPostId } : { originalPostId: origPostId },
        });
        if (!trans) {
          return NextResponse.json(
            { error: "Translated post record not found." },
            { status: 404 }
          );
        }
        await prisma.translatedPost.update({
          where: { id: trans.id },
          data: { mediaUrls },
        });
      }

      revalidateComicCaches({ postIds: [origPostId, transPostId] });

      await recordAdminAudit({
        session,
        entityType: "POST",
        entityId: origPostId,
        action: "FIX_BROKEN_MEDIA",
        summary: `Restored ${mediaUrls.length} ${target === "ORIGINAL" ? "raw" : "translated"} image(s) for ${beforeSnap?.artistHandle || origPostId}`,
        beforeSnapshot: beforeSnap,
        afterSnapshot: await snapshotOriginalPost(origPostId),
      });

      return NextResponse.json({
        ok: true,
        mediaUrls: mediaUrls.map((u) => getThumbnailUrl(u)),
        note: `Restored ${mediaUrls.length} ${target === "ORIGINAL" ? "raw" : "translated"} image(s)`,
      });
    }

    // -----------------------------------------------------------------
    // ACTION C: UPDATE_POST (Tags + Series + optional raw URL)
    // -----------------------------------------------------------------
    if (Array.isArray(body.tagSlugs)) {
      const uniqueSlugs = Array.from(
        new Set(
          (body.tagSlugs as unknown[])
            .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
            .map((s) => s.trim().toLowerCase())
        )
      );

      const resolvedTagIds: string[] = [];
      for (const slug of uniqueSlugs) {
        let tag = await prisma.tag.findUnique({ where: { slug } });
        if (!tag) {
          const cfg = CHARACTER_MAP.get(slug);
          const themeCfg = THEME_MAP.get(slug);
          if (cfg) {
            tag = await prisma.tag.upsert({
              where: { slug: cfg.slug },
              update: {},
              create: {
                slug: cfg.slug,
                name: cfg.name,
                jpName: cfg.jp || null,
                category: "CHARACTER",
                colorCode: getCharacterColor(cfg.slug, null),
              },
            });
          } else if (themeCfg) {
            tag = await prisma.tag.upsert({
              where: { slug: themeCfg.slug },
              update: {},
              create: {
                slug: themeCfg.slug,
                name: themeCfg.name,
                jpName: themeCfg.jp || null,
                category: themeCfg.category,
                colorCode: themeCfg.colorCode,
              },
            });
          }
        }
        if (tag) {
          resolvedTagIds.push(tag.id);
        }
      }

      const desiredSet = new Set(resolvedTagIds);
      const currentIds = existing.tags.map((t) => t.tagId);

      const toRemove = currentIds.filter((id) => !desiredSet.has(id));
      if (toRemove.length > 0) {
        await prisma.postTag.deleteMany({
          where: {
            postId: origPostId,
            tagId: { in: toRemove },
          },
        });
      }

      for (const tagId of resolvedTagIds) {
        await prisma.postTag.upsert({
          where: { postId_tagId: { postId: origPostId, tagId } },
          update: { isManual: true },
          create: { postId: origPostId, tagId, isManual: true },
        });
      }
    }

    const postUpdate: Prisma.OriginalPostUpdateInput = {};
    let touchedSeriesId: string | null = null;

    if ("seriesId" in body) {
      const nextSeriesId =
        typeof body.seriesId === "string" && body.seriesId.trim()
          ? body.seriesId.trim()
          : null;

      if (nextSeriesId) {
        postUpdate.series = { connect: { id: nextSeriesId } };
        touchedSeriesId = nextSeriesId;
      } else {
        postUpdate.series = { disconnect: true };
        postUpdate.seriesOrder = null;
        postUpdate.chapterLabel = null;
      }
    }

    if ("seriesOrder" in body) {
      const parsed =
        body.seriesOrder === null || body.seriesOrder === ""
          ? null
          : Number(body.seriesOrder);
      postUpdate.seriesOrder =
        parsed !== null && Number.isFinite(parsed) ? parsed : null;
    }

    if ("chapterLabel" in body) {
      postUpdate.chapterLabel =
        typeof body.chapterLabel === "string" && body.chapterLabel.trim()
          ? body.chapterLabel.trim()
          : null;
    }

    if (typeof body.origTweetUrl === "string" && body.origTweetUrl.trim()) {
      postUpdate.tweetUrl = body.origTweetUrl.trim();
    }

    if (Object.keys(postUpdate).length > 0) {
      await prisma.originalPost.update({
        where: { id: origPostId },
        data: postUpdate,
      });
    }

    if (touchedSeriesId) {
      await prisma.series.update({
        where: { id: touchedSeriesId },
        data: { updatedAt: new Date() },
      });
    }

    revalidateComicCaches({
      postIds: [origPostId, transPostId],
      creatorHandles: [beforeSnap?.artistHandle],
    });

    const afterSnap = await snapshotOriginalPost(origPostId);
    const beforeTagNames = (beforeSnap?.tags || []).map((t) => t.name).join(", ") || "none";
    const afterTagNames = (afterSnap?.tags || []).map((t) => t.name).join(", ") || "none";
    await recordAdminAudit({
      session,
      entityType: "POST",
      entityId: origPostId,
      action: "UPDATE_POST",
      summary: `Edited comic by ${beforeSnap?.artistHandle || "unknown"} (Tags: ${beforeTagNames} -> ${afterTagNames}${afterSnap?.seriesTitle ? ` | Series: ${afterSnap.seriesTitle}` : ""})`,
      beforeSnapshot: beforeSnap,
      afterSnapshot: afterSnap,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Admin Posts PATCH] Error:", error);
    return NextResponse.json({ error: "Failed to update post" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    let origPostId = searchParams.get("origPostId") || "";

    if (!origPostId) {
      try {
        const body = await request.json();
        origPostId = typeof body?.origPostId === "string" ? body.origPostId.trim() : "";
      } catch {
        // ignore
      }
    }

    if (!origPostId) {
      return NextResponse.json({ error: "Missing origPostId" }, { status: 400 });
    }

    const beforeSnap = await snapshotOriginalPost(origPostId);

    await prisma.postTag.deleteMany({ where: { postId: origPostId } });
    await prisma.translatedPost.deleteMany({ where: { originalPostId: origPostId } });
    await prisma.originalPost.delete({ where: { id: origPostId } });

    await recordAdminAudit({
      session,
      entityType: "POST",
      entityId: origPostId,
      action: "DELETE_POST",
      summary: `Deleted comic by ${beforeSnap?.artistHandle || origPostId} (${beforeSnap?.translations.length || 0} translation(s))`,
      beforeSnapshot: beforeSnap,
      afterSnapshot: null,
    });

    revalidateComicCaches({
      postIds: [origPostId],
      creatorHandles: [beforeSnap?.artistHandle],
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Admin Posts DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete post" }, { status: 500 });
  }
}
