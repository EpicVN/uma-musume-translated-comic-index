import { NextRequest, NextResponse } from "next/server";
import { Prisma, ReportStatus } from "@prisma/client";
import { revalidateComicCaches } from "@/lib/cache-invalidation";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/admin-auth";
import {
  recordAdminAudit,
  snapshotOriginalPost,
  snapshotThreadStates,
  type ThreadPartState,
} from "@/lib/admin-audit";
import { getSmallThumbnailUrl, getThumbnailUrl } from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";
import { slugifySeriesTitle } from "@/lib/series-detector";
import { scrapeTweetData } from "@/lib/api-twitter-scraper";
import { scrapePixivMetadata, extractPixivId } from "@/lib/scraper-pixiv";
import { scrapeSinglePost } from "@/lib/scrape-single-api";
import charactersConfig from "@/config/characters.json";

export const maxDuration = 60;

interface CharacterConfigEntry {
  slug: string;
  name: string;
  jp?: string;
  aliases?: string[];
}

const CHARACTERS = charactersConfig as CharacterConfigEntry[];

function slugifyFallback(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w\-\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+/g, "")
    .replace(/\-\-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function resolveCharacterEntry(raw: string): CharacterConfigEntry | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  for (const c of CHARACTERS) {
    if (
      c.slug.toLowerCase() === clean ||
      c.name.toLowerCase() === clean ||
      (c.jp && c.jp.toLowerCase() === clean) ||
      (c.aliases && c.aliases.some((a) => a.toLowerCase() === clean))
    ) {
      return c;
    }
  }
  return null;
}

async function ensureTagId(rawName: string): Promise<string | null> {
  const clean = rawName.trim();
  if (!clean) return null;
  const entry = resolveCharacterEntry(clean);
  if (entry) {
    const tag = await prisma.tag.upsert({
      where: { slug: entry.slug },
      update: {},
      create: {
        slug: entry.slug,
        name: entry.name,
        jpName: entry.jp || null,
        category: "CHARACTER",
        colorCode: getCharacterColor(entry.slug, null),
      },
    });
    return tag.id;
  }

  const existing = await prisma.tag.findFirst({
    where: {
      OR: [
        { slug: { equals: clean, mode: "insensitive" } },
        { name: { equals: clean, mode: "insensitive" } },
      ],
    },
  });
  if (existing) return existing.id;

  const slug = slugifyFallback(clean) || `tag-${Date.now()}`;
  const created = await prisma.tag.upsert({
    where: { name: clean },
    update: {},
    create: {
      name: clean,
      slug,
      category: "CHARACTER",
      colorCode: getCharacterColor(slug, null),
    },
  });
  return created.id;
}

async function findTagId(rawName: string): Promise<string | null> {
  const clean = rawName.trim();
  if (!clean) return null;
  const entry = resolveCharacterEntry(clean);
  if (entry) {
    const found = await prisma.tag.findUnique({ where: { slug: entry.slug } });
    if (found) return found.id;
  }
  const found = await prisma.tag.findFirst({
    where: {
      OR: [
        { slug: { equals: clean, mode: "insensitive" } },
        { name: { equals: clean, mode: "insensitive" } },
      ],
    },
  });
  return found?.id || null;
}

export type ParsedReportSummary =
  | {
      kind: "CHARACTER_TAG";
      action: "UPDATE" | "ADD" | "REMOVE" | "REPLACE";
      added: string[];
      removed: string[];
      oldTag?: string;
      newTag?: string;
    }
  | {
      kind: "ORIGINAL_LINK";
      platform: "PIXIV" | "X" | "OTHER";
      url: string;
      refId?: string;
    }
  | {
      kind: "BROKEN_MEDIA";
      target: "ORIGINAL" | "TRANSLATED";
      url: string;
      note?: string;
    }
  | {
      kind: "SERIES_SUGGESTION";
      title?: string;
      order?: number;
      relatedUrl?: string;
    }
  | {
      kind: "MERGE_THREAD";
      rootUrl: string;
      partNumber: number;
    }
  | {
      kind: "IRRELEVANT_CONTENT";
      note: string;
    }
  | {
      kind: "COMIC_SUBMISSION";
      url: string;
      originalUrl?: string;
      language: string;
      note?: string;
    }
  | {
      kind: "OTHER";
      text: string;
    };

function parseReportSummary(type: string, rawContent: string): ParsedReportSummary {
  const content = (rawContent || "").trim();

  if (type === "CHARACTER_TAG") {
    try {
      const parsed = JSON.parse(content);
      const tagsList: string[] = Array.isArray(parsed.tags)
        ? parsed.tags.map((s: unknown) => String(s).trim()).filter(Boolean)
        : typeof parsed.tag === "string"
          ? parsed.tag
              .split(",")
              .map((s: string) => s.trim())
              .filter(Boolean)
          : [];

      const action = String(parsed.action || "ADD").toUpperCase();

      if (action === "UPDATE") {
        const added: string[] = [];
        const removed: string[] = [];
        for (let t of tagsList) {
          t = t.replace(/^(REMOVE::)+/, "REMOVE::");
          if (t.startsWith("REMOVE::")) {
            const name = t.replace("REMOVE::", "").trim();
            if (name) removed.push(name);
          } else if (t) {
            added.push(t);
          }
        }
        return { kind: "CHARACTER_TAG", action: "UPDATE", added, removed };
      }

      if (action === "REMOVE") {
        return {
          kind: "CHARACTER_TAG",
          action: "REMOVE",
          added: [],
          removed: tagsList,
        };
      }

      if (action === "REPLACE" && parsed.oldTag && parsed.newTag) {
        return {
          kind: "CHARACTER_TAG",
          action: "REPLACE",
          added: [String(parsed.newTag)],
          removed: [String(parsed.oldTag)],
          oldTag: String(parsed.oldTag),
          newTag: String(parsed.newTag),
        };
      }

      return {
        kind: "CHARACTER_TAG",
        action: "ADD",
        added: tagsList,
        removed: [],
      };
    } catch {
      const tokens = content
        .replace(/^(ADD|REMOVE|UPDATE|REPLACE)\s*:/i, "")
        .split(/[,;\n/|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const isRemove = /^REMOVE\s*:/i.test(content);
      return {
        kind: "CHARACTER_TAG",
        action: isRemove ? "REMOVE" : "ADD",
        added: isRemove ? [] : tokens,
        removed: isRemove ? tokens : [],
      };
    }
  }

  if (type === "ORIGINAL_LINK") {
    const isPixiv = /pixiv\.net/i.test(content);
    if (isPixiv) {
      const m = content.match(/artworks\/(\d+)/i) || content.match(/illust_id=(\d+)/i);
      return {
        kind: "ORIGINAL_LINK",
        platform: "PIXIV",
        url: content,
        refId: m ? m[1] : undefined,
      };
    }
    const m = content.match(/status\/(\d+)/i);
    return {
      kind: "ORIGINAL_LINK",
      platform: m ? "X" : "OTHER",
      url: content,
      refId: m ? m[1] : undefined,
    };
  }

  if (type === "BROKEN_MEDIA") {
    try {
      const parsed = JSON.parse(content);
      return {
        kind: "BROKEN_MEDIA",
        target: parsed.target === "ORIGINAL" ? "ORIGINAL" : "TRANSLATED",
        url: String(parsed.tweetUrl || "").trim(),
        note: parsed.note ? String(parsed.note).trim() : undefined,
      };
    } catch {
      return {
        kind: "BROKEN_MEDIA",
        target: "TRANSLATED",
        url: content,
      };
    }
  }

  if (type === "SERIES_SUGGESTION") {
    try {
      const parsed = JSON.parse(content);
      return {
        kind: "SERIES_SUGGESTION",
        title: parsed.title ? String(parsed.title).trim() : undefined,
        order:
          parsed.order !== undefined && Number.isFinite(Number(parsed.order))
            ? Number(parsed.order)
            : undefined,
        relatedUrl: parsed.relatedUrl ? String(parsed.relatedUrl).trim() : undefined,
      };
    } catch {
      return {
        kind: "SERIES_SUGGESTION",
        title: content,
      };
    }
  }

  if (type === "MERGE_THREAD") {
    try {
      const parsed = JSON.parse(content);
      return {
        kind: "MERGE_THREAD",
        rootUrl: String(parsed.rootUrl || "").trim(),
        partNumber: Number(parsed.partNumber) || 2,
      };
    } catch {
      return {
        kind: "MERGE_THREAD",
        rootUrl: content,
        partNumber: 2,
      };
    }
  }

  if (type === "IRRELEVANT_CONTENT") {
    return {
      kind: "IRRELEVANT_CONTENT",
      note: content || "Marked as non-Umamusume / irrelevant content",
    };
  }

  if (type === "COMIC_SUBMISSION") {
    try {
      const parsed = JSON.parse(content);
      return {
        kind: "COMIC_SUBMISSION",
        url: String(parsed.url || "").trim(),
        originalUrl: parsed.originalUrl
          ? String(parsed.originalUrl).trim()
          : undefined,
        language: String(parsed.language || "en").toLowerCase(),
        note: parsed.note ? String(parsed.note).trim() : undefined,
      };
    } catch {
      return {
        kind: "COMIC_SUBMISSION",
        url: content,
        language: "en",
      };
    }
  }

  return { kind: "OTHER", text: content };
}

async function resolveTargetPost(postId: string) {
  return prisma.translatedPost.findFirst({
    where: {
      OR: [
        { id: postId },
        { tweetId: postId },
        { originalPostId: postId },
        { originalPost: { tweetId: postId } },
      ],
    },
    include: {
      translator: { select: { id: true, handle: true, name: true } },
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
  });
}

export async function GET(request: NextRequest) {
  if (!(await getAdminSession())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const statusParam = (searchParams.get("status") || "PENDING").toUpperCase();
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10) || 50));

    const where =
      statusParam === "ALL"
        ? {}
        : {
            status: (["PENDING", "APPROVED", "REJECTED"].includes(statusParam)
              ? statusParam
              : "PENDING") as ReportStatus,
          };

    const reports = await prisma.comicReport.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    const postIds = Array.from(new Set(reports.map((r) => r.postId)));
    const matchedTrans =
      postIds.length > 0
        ? await prisma.translatedPost.findMany({
            where: {
              OR: [
                { id: { in: postIds } },
                { tweetId: { in: postIds } },
                { originalPostId: { in: postIds } },
                { originalPost: { tweetId: { in: postIds } } },
              ],
            },
            include: {
              translator: { select: { id: true, handle: true, name: true } },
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
          })
        : [];

    const lookup = new Map<string, (typeof matchedTrans)[number]>();
    for (const t of matchedTrans) {
      lookup.set(t.id, t);
      lookup.set(t.tweetId, t);
      lookup.set(t.originalPostId, t);
      lookup.set(t.originalPost.tweetId, t);
    }

    const items = reports.map((r) => {
      const post = lookup.get(r.postId);
      const rawThumb = post?.mediaUrls[0] || post?.originalPost.mediaUrls[0] || "";

      return {
        id: r.id,
        postId: r.postId,
        type: r.type,
        content: r.content,
        summary: parseReportSummary(r.type, r.content),
        status: r.status,
        handledBy: r.handledBy,
        createdAt: r.createdAt.toISOString(),
        preview: post
          ? {
              transId: post.id,
              transTweetId: post.tweetId,
              transTweetUrl: post.tweetUrl,
              origId: post.originalPostId,
              origTweetId: post.originalPost.tweetId,
              origTweetUrl: post.originalPost.tweetUrl,
              thumbnail: rawThumb ? getSmallThumbnailUrl(rawThumb) : "",
              mediaUrls: post.mediaUrls.map((u) => getThumbnailUrl(u)),
              origMediaUrls: post.originalPost.mediaUrls.map((u) => getThumbnailUrl(u)),
              artistHandle: post.originalPost.artist.handle,
              artistName: post.originalPost.artist.name,
              translatorHandle: post.translator.handle,
              translatorName: post.translator.name,
              series: post.originalPost.series,
              seriesOrder: post.originalPost.seriesOrder,
              chapterLabel: post.originalPost.chapterLabel,
              tags: post.originalPost.tags.map((pt) => ({
                id: pt.tag.id,
                slug: pt.tag.slug,
                name: pt.tag.name,
                jpName: pt.tag.jpName,
                colorCode: getCharacterColor(pt.tag.slug, pt.tag.colorCode),
                isManual: pt.isManual,
              })),
            }
          : null,
      };
    });

    return NextResponse.json({ items });
  } catch (error) {
    console.error("[Admin Reports GET] Error:", error);
    return NextResponse.json({ error: "Failed to load reports" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const reportId = typeof body?.reportId === "string" ? body.reportId.trim() : "";
    const action = typeof body?.action === "string" ? body.action.toUpperCase() : "";
    const handledBy =
      typeof body?.handledBy === "string" && body.handledBy.trim()
        ? body.handledBy.trim()
        : session.actorName;

    if (!reportId || !["APPROVE", "REJECT"].includes(action)) {
      return NextResponse.json(
        { error: "Missing reportId or invalid action (APPROVE | REJECT)" },
        { status: 400 }
      );
    }

    const report = await prisma.comicReport.findUnique({ where: { id: reportId } });
    if (!report) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }

    if (action === "REJECT") {
      await prisma.comicReport.update({
        where: { id: reportId },
        data: { status: "REJECTED", handledBy },
      });
      await recordAdminAudit({
        session,
        entityType: "REPORT",
        entityId: reportId,
        action: "REJECT_REPORT",
        summary: `Rejected ${report.type} report`,
        beforeSnapshot: { reportStatus: report.status, reportHandledBy: report.handledBy },
        afterSnapshot: { reportStatus: "REJECTED", reportHandledBy: handledBy },
      });
      return NextResponse.json({ ok: true, status: "REJECTED" });
    }

    // APPROVE flow — 100% parity with Discord Bot (app/api/discord/interactions/route.ts)
    const summary = parseReportSummary(report.type, report.content);

    // Special case: COMIC_SUBMISSION creates a brand-new comic via scrapeSinglePost
    if (summary.kind === "COMIC_SUBMISSION") {
      if (!summary.url) {
        return NextResponse.json(
          { error: "Submission is missing a valid X/Twitter URL." },
          { status: 400 }
        );
      }

      const scrapeResult = await scrapeSinglePost({
        inputUrl: summary.url,
        explicitOriginalUrl: summary.originalUrl,
        targetLanguage: summary.language || "en",
      });

      const note = `Scraped & indexed comic by ${scrapeResult.artistName} (${scrapeResult.translatedImagesCount} pages)!`;

      await prisma.comicReport.update({
        where: { id: reportId },
        data: { status: "APPROVED", handledBy },
      });

      await recordAdminAudit({
        session,
        entityType: "REPORT",
        entityId: reportId,
        action: "APPROVE_REPORT",
        summary: `Approved COMIC_SUBMISSION — ${note}`,
        beforeSnapshot: {
          reportStatus: report.status,
          reportHandledBy: report.handledBy,
          scrapedOrigId: scrapeResult.originalPostId,
        },
        afterSnapshot: {
          reportStatus: "APPROVED",
          reportHandledBy: handledBy,
          note,
        },
      });

      revalidateComicCaches({
        postIds: [scrapeResult.originalPostId, scrapeResult.transTweetId],
      });

      return NextResponse.json({ ok: true, status: "APPROVED", note });
    }

    const target = await resolveTargetPost(report.postId);
    if (!target) {
      return NextResponse.json(
        { error: `Target comic not found for ID ${report.postId}. You can safely reject this report.` },
        { status: 404 }
      );
    }

    const targetOriginalPostId = target.originalPostId;
    const beforePostSnap = await snapshotOriginalPost(targetOriginalPostId);
    let beforeThreadParts: ThreadPartState[] | null = null;
    let createdSeriesId: string | null = null;
    let note = "Approved & applied";

    if (summary.kind === "CHARACTER_TAG") {
      if (summary.action === "UPDATE") {
        let addedCount = 0;
        let removedCount = 0;

        for (const tagName of summary.added) {
          const tagId = await ensureTagId(tagName);
          if (tagId) {
            await prisma.postTag.upsert({
              where: { postId_tagId: { postId: targetOriginalPostId, tagId } },
              update: { isManual: true },
              create: { postId: targetOriginalPostId, tagId, isManual: true },
            });
            addedCount++;
          }
        }

        for (const tagName of summary.removed) {
          const tagId = await findTagId(tagName);
          if (tagId) {
            await prisma.postTag.deleteMany({
              where: { postId: targetOriginalPostId, tagId },
            });
            removedCount++;
          }
        }

        const parts: string[] = [];
        if (addedCount > 0) parts.push(`+${addedCount} tag`);
        if (removedCount > 0) parts.push(`-${removedCount} tag`);
        note = parts.length > 0 ? `Updated tags (${parts.join(", ")})` : "Updated tags";
      } else if (summary.action === "ADD") {
        let addedCount = 0;
        for (const tagName of summary.added) {
          const tagId = await ensureTagId(tagName);
          if (tagId) {
            await prisma.postTag.upsert({
              where: { postId_tagId: { postId: targetOriginalPostId, tagId } },
              update: { isManual: true },
              create: { postId: targetOriginalPostId, tagId, isManual: true },
            });
            addedCount++;
          }
        }
        note = `Added ${addedCount} character tag(s)`;
      } else if (summary.action === "REMOVE") {
        let removedCount = 0;
        for (const tagName of summary.removed) {
          const tagId = await findTagId(tagName);
          if (tagId) {
            await prisma.postTag.deleteMany({
              where: { postId: targetOriginalPostId, tagId },
            });
            removedCount++;
          }
        }
        note = `Removed ${removedCount} character tag(s)`;
      } else if (summary.action === "REPLACE" && summary.oldTag && summary.newTag) {
        const oldTagId = await findTagId(summary.oldTag);
        if (oldTagId) {
          await prisma.postTag.deleteMany({
            where: { postId: targetOriginalPostId, tagId: oldTagId },
          });
        }
        const newTagId = await ensureTagId(summary.newTag);
        if (newTagId) {
          await prisma.postTag.upsert({
            where: { postId_tagId: { postId: targetOriginalPostId, tagId: newTagId } },
            update: { isManual: true },
            create: { postId: targetOriginalPostId, tagId: newTagId, isManual: true },
          });
        }
        note = `Replaced "${summary.oldTag}" → "${summary.newTag}"`;
      }
    } else if (summary.kind === "ORIGINAL_LINK") {
      const pixivId = extractPixivId(summary.url);
      const tweetIdMatch = summary.url.match(/status\/(\d+)/);

      if (pixivId) {
        const pixivData = await scrapePixivMetadata(summary.url);
        if (!pixivData || pixivData.mediaUrls.length === 0) {
          return NextResponse.json(
            { error: "Failed to fetch Pixiv artwork metadata or no images found." },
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
        const existingOrig = await prisma.originalPost.findUnique({
          where: { tweetId: pixivUniqueId },
        });

        if (existingOrig && existingOrig.id !== targetOriginalPostId) {
          await prisma.translatedPost.updateMany({
            where: {
              OR: [{ id: report.postId }, { originalPostId: targetOriginalPostId }],
            },
            data: { originalPostId: existingOrig.id },
          });
          await prisma.originalPost.update({
            where: { id: existingOrig.id },
            data: {
              mediaUrls: pixivData.mediaUrls,
              mediaCount: pixivData.mediaUrls.length,
              content: pixivData.title || undefined,
              postedAt: new Date(pixivData.postedAt),
              artistId: creator.id,
            },
          });
          const remaining = await prisma.translatedPost.count({
            where: { originalPostId: targetOriginalPostId },
          });
          if (remaining === 0) {
            await prisma.postTag.deleteMany({ where: { postId: targetOriginalPostId } });
            await prisma.originalPost
              .delete({ where: { id: targetOriginalPostId } })
              .catch(() => {});
          }
        } else {
          await prisma.originalPost.update({
            where: { id: targetOriginalPostId },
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
        note = `Linked Pixiv #${pixivId} (${pixivData.mediaUrls.length} raw pages)`;
      } else if (tweetIdMatch) {
        const tweetId = tweetIdMatch[1];
        const tweetUrl = `https://x.com/i/status/${tweetId}`;
        const scraped = await scrapeTweetData(tweetUrl);

        let artistId: string | undefined;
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
        }

        const existingOrig = await prisma.originalPost.findUnique({ where: { tweetId } });
        if (existingOrig && existingOrig.id !== targetOriginalPostId) {
          await prisma.translatedPost.updateMany({
            where: {
              OR: [{ id: report.postId }, { originalPostId: targetOriginalPostId }],
            },
            data: { originalPostId: existingOrig.id },
          });
          if (scraped && scraped.mediaUrls.length > 0) {
            await prisma.originalPost.update({
              where: { id: existingOrig.id },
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
            where: { originalPostId: targetOriginalPostId },
          });
          if (remaining === 0) {
            await prisma.postTag.deleteMany({ where: { postId: targetOriginalPostId } });
            await prisma.originalPost
              .delete({ where: { id: targetOriginalPostId } })
              .catch(() => {});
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
            where: { id: targetOriginalPostId },
            data: updateData,
          });
        }
        note = `Linked X original source (${scraped?.mediaUrls.length || 0} raw pages)`;
      } else {
        return NextResponse.json(
          { error: "Invalid link: must be an X/Twitter or Pixiv URL." },
          { status: 400 }
        );
      }
    } else if (summary.kind === "BROKEN_MEDIA") {
      if (!summary.url) {
        return NextResponse.json(
          { error: "Report is missing source URL to restore images." },
          { status: 400 }
        );
      }

      let mediaUrls: string[] = [];
      let textContent: string | undefined;
      const pixivId = extractPixivId(summary.url);

      if (pixivId) {
        const pixivScraped = await scrapePixivMetadata(summary.url);
        if (!pixivScraped || pixivScraped.mediaUrls.length === 0) {
          return NextResponse.json(
            { error: "No images found in that Pixiv artwork." },
            { status: 400 }
          );
        }
        mediaUrls = pixivScraped.mediaUrls;
        textContent = pixivScraped.title;
      } else {
        const scraped = await scrapeTweetData(summary.url);
        if (!scraped || scraped.mediaUrls.length === 0) {
          return NextResponse.json(
            { error: "No images found in that X/Twitter post." },
            { status: 400 }
          );
        }
        mediaUrls = scraped.mediaUrls;
        textContent = scraped.text;
      }

      if (summary.target === "ORIGINAL") {
        await prisma.originalPost.update({
          where: { id: targetOriginalPostId },
          data: {
            mediaUrls,
            mediaCount: mediaUrls.length,
            ...(textContent ? { content: textContent } : {}),
          },
        });
        note = `Restored ${mediaUrls.length} raw image(s)`;
      } else {
        await prisma.translatedPost.update({
          where: { id: target.id },
          data: { mediaUrls },
        });
        note = `Restored ${mediaUrls.length} translated image(s)`;
      }
    } else if (summary.kind === "SERIES_SUGGESTION") {
      let targetSeries = null;

      if (summary.relatedUrl) {
        const seriesSlugMatch = summary.relatedUrl.match(/\/series\/([^/?#]+)/i);
        const postMatch =
          summary.relatedUrl.match(/\/post\/([^/?#]+)/i) ||
          summary.relatedUrl.match(/\/status\/(\d+)/i);

        if (seriesSlugMatch) {
          targetSeries = await prisma.series.findUnique({
            where: { slug: decodeURIComponent(seriesSlugMatch[1]) },
          });
        } else if (postMatch) {
          const refId = postMatch[1];
          const refOrig = await prisma.originalPost.findFirst({
            where: {
              OR: [
                { id: refId },
                { tweetId: refId },
                { translations: { some: { OR: [{ id: refId }, { tweetId: refId }] } } },
              ],
            },
            include: { series: true },
          });
          if (refOrig?.series) targetSeries = refOrig.series;
        }
      }

      if (!targetSeries && summary.title) {
        targetSeries = await prisma.series.findFirst({
          where: {
            artistId: target.originalPost.artistId,
            title: { equals: summary.title, mode: "insensitive" },
          },
        });

        if (!targetSeries) {
          const slug = slugifySeriesTitle(
            summary.title,
            targetOriginalPostId.slice(-5)
          );
          targetSeries = await prisma.series.create({
            data: {
              title: summary.title,
              slug,
              artistId: target.originalPost.artistId,
              coverUrl:
                target.mediaUrls[0] || target.originalPost.mediaUrls[0] || null,
              isVerified: true,
              status: "ONGOING",
            },
          });
          createdSeriesId = targetSeries.id;
        } else if (!targetSeries.isVerified) {
          targetSeries = await prisma.series.update({
            where: { id: targetSeries.id },
            data: { isVerified: true },
          });
        }
      }

      if (!targetSeries) {
        return NextResponse.json(
          { error: "Missing series title or valid series link." },
          { status: 400 }
        );
      }

      const existingMax = await prisma.originalPost.aggregate({
        where: { seriesId: targetSeries.id },
        _max: { seriesOrder: true },
      });
      const finalOrder =
        summary.order ?? Math.floor(existingMax._max.seriesOrder || 0) + 1;

      await prisma.originalPost.update({
        where: { id: targetOriginalPostId },
        data: {
          seriesId: targetSeries.id,
          seriesOrder: finalOrder,
          chapterLabel: `Ch. ${finalOrder}`,
        },
      });
      revalidateComicCaches({
        postIds: [targetOriginalPostId, report.postId],
        seriesSlugs: [targetSeries.slug],
      });
      note = `Assigned to "${targetSeries.title}" (Ch. ${finalOrder})`;
    } else if (summary.kind === "MERGE_THREAD") {
      if (!summary.rootUrl) {
        return NextResponse.json(
          { error: "Missing Part 1 root URL in report." },
          { status: 400 }
        );
      }

      const refToken =
        summary.rootUrl.match(/\/status\/(\d+)/i)?.[1] ||
        summary.rootUrl.match(/\/post\/([^/?#]+)/i)?.[1] ||
        summary.rootUrl.trim();

      const rootTrans = await prisma.translatedPost.findFirst({
        where: {
          OR: [{ id: refToken }, { tweetId: refToken }, { originalPostId: refToken }],
        },
        orderBy: [{ parentPostId: "asc" }, { postedAt: "asc" }],
      });

      if (!rootTrans) {
        return NextResponse.json(
          { error: "Could not find Part 1 comic for that URL." },
          { status: 404 }
        );
      }

      const finalRootId = rootTrans.parentPostId || rootTrans.id;
      if (target.id === finalRootId) {
        return NextResponse.json(
          { error: "Cannot merge a comic into itself." },
          { status: 400 }
        );
      }

      beforeThreadParts = await snapshotThreadStates([finalRootId, target.id]);

      await prisma.translatedPost.update({
        where: { id: finalRootId },
        data: { partNumber: 1, parentPostId: null },
      });
      await prisma.translatedPost.update({
        where: { id: target.id },
        data: { parentPostId: finalRootId, partNumber: summary.partNumber || 2 },
      });
      note = `Merged as Part ${summary.partNumber || 2}`;
    } else if (summary.kind === "IRRELEVANT_CONTENT") {
      await prisma.postTag.deleteMany({ where: { postId: targetOriginalPostId } });
      await prisma.translatedPost.deleteMany({ where: { originalPostId: targetOriginalPostId } });
      await prisma.originalPost
        .delete({ where: { id: targetOriginalPostId } })
        .catch(() => {});
      note = "Deleted irrelevant comic";
    }

    await prisma.comicReport.update({
      where: { id: reportId },
      data: { status: "APPROVED", handledBy },
    });

    await recordAdminAudit({
      session,
      entityType: "REPORT",
      entityId: reportId,
      action: "APPROVE_REPORT",
      summary: `Approved ${report.type} report — ${note}`,
      beforeSnapshot: {
        reportStatus: report.status,
        reportHandledBy: report.handledBy,
        postSnapshot: beforePostSnap,
        threadParts: beforeThreadParts,
        createdSeriesId,
      },
      afterSnapshot: {
        reportStatus: "APPROVED",
        reportHandledBy: handledBy,
        note,
      },
    });

    revalidateComicCaches({
      postIds: [targetOriginalPostId, report.postId],
      creatorHandles: [beforePostSnap?.artistHandle],
    });

    return NextResponse.json({ ok: true, status: "APPROVED", note });
  } catch (error) {
    console.error("[Admin Reports PATCH] Error:", error);
    const msg = error instanceof Error ? error.message : "Failed to process report";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
