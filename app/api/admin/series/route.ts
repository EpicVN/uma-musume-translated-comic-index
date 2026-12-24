import { NextRequest, NextResponse } from "next/server";
import { Prisma, SeriesStatus } from "@prisma/client";
import { revalidateComicCaches } from "@/lib/cache-invalidation";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/admin-auth";
import { recordAdminAudit, snapshotSeries } from "@/lib/admin-audit";
import { getSmallThumbnailUrl } from "@/lib/image-url";
import { slugifySeriesTitle } from "@/lib/series-detector";

function extractPostLookupToken(raw: string): string {
  const trimmed = raw.trim();
  const statusMatch = trimmed.match(/status\/(\d{10,25})/);
  if (statusMatch) return statusMatch[1];
  const postMatch = trimmed.match(/\/post\/([a-zA-Z0-9_-]+)/);
  if (postMatch) return postMatch[1];
  return trimmed;
}

export async function GET(request: NextRequest) {
  if (!(await getAdminSession())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const compact = searchParams.get("compact") === "1";

    if (compact) {
      const list = await prisma.series.findMany({
        orderBy: [{ isVerified: "desc" }, { title: "asc" }],
        select: {
          id: true,
          title: true,
          slug: true,
          isVerified: true,
          _count: { select: { posts: true } },
        },
        take: 500,
      });
      return NextResponse.json({
        items: list.map((s) => ({
          id: s.id,
          title: s.title,
          slug: s.slug,
          isVerified: s.isVerified,
          chaptersCount: s._count.posts,
        })),
      });
    }

    const q = (searchParams.get("q") || "").trim();
    const verified = (searchParams.get("verified") || "all").toLowerCase();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.SeriesWhereInput = {};
    const andConditions: Prisma.SeriesWhereInput[] = [];

    if (verified === "verified") {
      andConditions.push({ isVerified: true });
    } else if (verified === "unverified") {
      andConditions.push({ isVerified: false });
    }

    if (q) {
      const cleanQ = q.replace(/^@/, "");
      andConditions.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { jpTitle: { contains: q, mode: "insensitive" } },
          { slug: { contains: cleanQ, mode: "insensitive" } },
          { artist: { handle: { contains: cleanQ, mode: "insensitive" } } },
          { artist: { name: { contains: q, mode: "insensitive" } } },
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const [total, rows] = await Promise.all([
      prisma.series.count({ where }),
      prisma.series.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }],
        skip,
        take: limit,
        include: {
          artist: { select: { id: true, handle: true, name: true } },
          posts: {
            orderBy: [{ seriesOrder: "asc" }, { postedAt: "asc" }],
            include: {
              translations: {
                where: { parentPostId: null },
                take: 1,
                orderBy: { postedAt: "desc" },
                select: {
                  id: true,
                  tweetId: true,
                  mediaUrls: true,
                  translator: { select: { handle: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    const items = rows.map((s) => {
      const chapters = s.posts.map((p) => {
        const trans = p.translations[0] || null;
        const rawThumb = trans?.mediaUrls[0] || p.mediaUrls[0] || "";
        return {
          origId: p.id,
          origTweetId: p.tweetId,
          transId: trans?.id || null,
          translatorHandle: trans?.translator.handle || null,
          seriesOrder: p.seriesOrder,
          chapterLabel: p.chapterLabel,
          postedAt: p.postedAt.toISOString(),
          thumbnail: rawThumb ? getSmallThumbnailUrl(rawThumb) : "",
        };
      });

      const coverRaw =
        s.coverUrl ||
        s.posts[0]?.translations[0]?.mediaUrls[0] ||
        s.posts[0]?.mediaUrls[0] ||
        "";

      return {
        id: s.id,
        title: s.title,
        jpTitle: s.jpTitle,
        slug: s.slug,
        description: s.description,
        coverUrl: s.coverUrl,
        coverThumb: coverRaw ? getSmallThumbnailUrl(coverRaw) : "",
        status: s.status,
        isVerified: s.isVerified,
        matchPatterns: s.matchPatterns,
        artist: s.artist,
        updatedAt: s.updatedAt.toISOString(),
        chaptersCount: chapters.length,
        chapters,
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
    console.error("[Admin Series GET] Error:", error);
    return NextResponse.json({ error: "Failed to load series" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const jpTitle =
      typeof body?.jpTitle === "string" && body.jpTitle.trim()
        ? body.jpTitle.trim()
        : null;
    const description =
      typeof body?.description === "string" && body.description.trim()
        ? body.description.trim()
        : null;
    const rawStatus =
      typeof body?.status === "string" ? body.status.toUpperCase() : "ONGOING";
    const status = (["ONGOING", "COMPLETED", "ONESHOT_COLLECTION"].includes(rawStatus)
      ? rawStatus
      : "ONGOING") as SeriesStatus;
    const isVerified = body?.isVerified !== false;
    const matchPatterns = Array.isArray(body?.matchPatterns)
      ? (body.matchPatterns as unknown[])
          .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
          .map((p) => p.trim())
      : [];

    let artistId: string | null = null;
    if (typeof body?.artistHandle === "string" && body.artistHandle.trim()) {
      const handle = body.artistHandle.trim().replace(/^@/, "");
      const creator = await prisma.creator.findFirst({
        where: { handle: { equals: handle, mode: "insensitive" } },
        select: { id: true },
      });
      if (creator) artistId = creator.id;
    }

    const baseSlug = slugifySeriesTitle(
      title,
      Date.now().toString(36).slice(-5)
    );
    let slug = baseSlug;
    let suffix = 2;
    while (await prisma.series.findUnique({ where: { slug }, select: { id: true } })) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const created = await prisma.series.create({
      data: {
        title,
        jpTitle,
        slug,
        description,
        status,
        isVerified,
        matchPatterns,
        artistId,
      },
    });

    await recordAdminAudit({
      session,
      entityType: "SERIES",
      entityId: created.id,
      action: "CREATE_SERIES",
      summary: `Created series "${created.title}"`,
      beforeSnapshot: null,
      afterSnapshot: await snapshotSeries(created.id),
    });

    revalidateComicCaches({ seriesSlugs: [created.slug] });

    return NextResponse.json({ ok: true, series: created });
  } catch (error) {
    console.error("[Admin Series POST] Error:", error);
    return NextResponse.json({ error: "Failed to create series" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = typeof body?.action === "string" ? body.action.toUpperCase() : "UPDATE_META";

    if (action === "UPDATE_META") {
      const id = typeof body?.id === "string" ? body.id.trim() : "";
      if (!id) return NextResponse.json({ error: "Missing series id" }, { status: 400 });

      const beforeSnap = await snapshotSeries(id);

      const data: Prisma.SeriesUpdateInput = {};
      if (typeof body.title === "string" && body.title.trim()) {
        data.title = body.title.trim();
      }
      if ("jpTitle" in body) {
        data.jpTitle =
          typeof body.jpTitle === "string" && body.jpTitle.trim()
            ? body.jpTitle.trim()
            : null;
      }
      if ("description" in body) {
        data.description =
          typeof body.description === "string" && body.description.trim()
            ? body.description.trim()
            : null;
      }
      if ("coverUrl" in body) {
        data.coverUrl =
          typeof body.coverUrl === "string" && body.coverUrl.trim()
            ? body.coverUrl.trim()
            : null;
      }
      if (typeof body.status === "string") {
        const st = body.status.toUpperCase();
        if (["ONGOING", "COMPLETED", "ONESHOT_COLLECTION"].includes(st)) {
          data.status = st as SeriesStatus;
        }
      }
      if (typeof body.isVerified === "boolean") {
        data.isVerified = body.isVerified;
      }
      if (Array.isArray(body.matchPatterns)) {
        data.matchPatterns = (body.matchPatterns as unknown[])
          .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
          .map((p) => p.trim());
      }

      const updated = await prisma.series.update({
        where: { id },
        data,
      });

      await recordAdminAudit({
        session,
        entityType: "SERIES",
        entityId: id,
        action: "UPDATE_SERIES",
        summary: `Updated series "${updated.title}"${typeof body.isVerified === "boolean" ? (updated.isVerified ? " (Verified)" : " (Unverified)") : ""}`,
        beforeSnapshot: beforeSnap,
        afterSnapshot: await snapshotSeries(id),
      });

      revalidateComicCaches({ seriesSlugs: [updated.slug] });

      return NextResponse.json({ ok: true, series: updated });
    }

    if (action === "MERGE") {
      const sourceSeriesId =
        typeof body?.sourceSeriesId === "string" ? body.sourceSeriesId.trim() : "";
      const targetSeriesId =
        typeof body?.targetSeriesId === "string" ? body.targetSeriesId.trim() : "";

      if (!sourceSeriesId || !targetSeriesId || sourceSeriesId === targetSeriesId) {
        return NextResponse.json(
          { error: "Source and target series must be distinct" },
          { status: 400 }
        );
      }

      const [source, target] = await Promise.all([
        prisma.series.findUnique({
          where: { id: sourceSeriesId },
          include: {
            posts: { orderBy: [{ seriesOrder: "asc" }, { postedAt: "asc" }] },
          },
        }),
        prisma.series.findUnique({
          where: { id: targetSeriesId },
          include: {
            posts: { orderBy: [{ seriesOrder: "desc" }], take: 1 },
          },
        }),
      ]);

      if (!source || !target) {
        return NextResponse.json({ error: "Series not found" }, { status: 404 });
      }

      const [sourceSnap, targetSnap] = await Promise.all([
        snapshotSeries(source.id),
        snapshotSeries(target.id),
      ]);

      let nextOrder = Math.floor(target.posts[0]?.seriesOrder ?? 0) + 1;
      for (const post of source.posts) {
        await prisma.originalPost.update({
          where: { id: post.id },
          data: {
            seriesId: target.id,
            seriesOrder: post.seriesOrder ?? nextOrder++,
          },
        });
      }

      const mergedPatterns = Array.from(
        new Set([...(target.matchPatterns || []), ...(source.matchPatterns || [])])
      );

      await prisma.series.update({
        where: { id: target.id },
        data: {
          matchPatterns: mergedPatterns,
          updatedAt: new Date(),
        },
      });

      await prisma.series.delete({ where: { id: source.id } });

      await recordAdminAudit({
        session,
        entityType: "SERIES",
        entityId: target.id,
        action: "MERGE_SERIES",
        summary: `Merged "${source.title}" (${source.posts.length} ch) into "${target.title}"`,
        beforeSnapshot: { source: sourceSnap, target: targetSnap },
        afterSnapshot: await snapshotSeries(target.id),
      });

      revalidateComicCaches({ seriesSlugs: [target.slug, source.slug] });

      return NextResponse.json({
        ok: true,
        movedCount: source.posts.length,
        targetTitle: target.title,
      });
    }

    if (action === "REORDER_CHAPTERS") {
      const seriesId = typeof body?.seriesId === "string" ? body.seriesId.trim() : "";
      const chapters = Array.isArray(body?.chapters) ? body.chapters : [];

      if (!seriesId || chapters.length === 0) {
        return NextResponse.json({ error: "Missing seriesId or chapters" }, { status: 400 });
      }

      const beforeSnap = await snapshotSeries(seriesId);

      for (const ch of chapters) {
        if (!ch || typeof ch.postId !== "string") continue;
        const orderVal =
          ch.seriesOrder === null || ch.seriesOrder === ""
            ? null
            : Number(ch.seriesOrder);
        await prisma.originalPost.update({
          where: { id: ch.postId },
          data: {
            seriesOrder: orderVal !== null && Number.isFinite(orderVal) ? orderVal : null,
            chapterLabel:
              typeof ch.chapterLabel === "string" && ch.chapterLabel.trim()
                ? ch.chapterLabel.trim()
                : null,
          },
        });
      }

      const s = await prisma.series.update({
        where: { id: seriesId },
        data: { updatedAt: new Date() },
      });

      await recordAdminAudit({
        session,
        entityType: "SERIES",
        entityId: seriesId,
        action: "REORDER_CHAPTERS",
        summary: `Reordered ${chapters.length} chapter(s) in "${s.title}"`,
        beforeSnapshot: beforeSnap,
        afterSnapshot: await snapshotSeries(seriesId),
      });

      revalidateComicCaches({ seriesSlugs: [s.slug] });

      return NextResponse.json({ ok: true });
    }

    if (action === "ADD_CHAPTER") {
      const seriesId = typeof body?.seriesId === "string" ? body.seriesId.trim() : "";
      const rawQuery = typeof body?.query === "string" ? body.query.trim() : "";
      if (!seriesId || !rawQuery) {
        return NextResponse.json({ error: "Missing seriesId or post query" }, { status: 400 });
      }

      const token = extractPostLookupToken(rawQuery);
      let origPost = await prisma.originalPost.findFirst({
        where: { OR: [{ id: token }, { tweetId: token }] },
      });

      if (!origPost) {
        const trans = await prisma.translatedPost.findFirst({
          where: { OR: [{ id: token }, { tweetId: token }] },
          select: { originalPostId: true },
        });
        if (trans) {
          origPost = await prisma.originalPost.findUnique({
            where: { id: trans.originalPostId },
          });
        }
      }

      if (!origPost) {
        return NextResponse.json(
          { error: "Comic not found for that ID or URL" },
          { status: 404 }
        );
      }

      const beforeChapter = {
        postId: origPost.id,
        seriesId: origPost.seriesId,
        seriesOrder: origPost.seriesOrder,
        chapterLabel: origPost.chapterLabel,
      };

      const maxRow = await prisma.originalPost.findFirst({
        where: { seriesId },
        orderBy: { seriesOrder: "desc" },
        select: { seriesOrder: true },
      });

      const orderNum =
        body.seriesOrder !== undefined && body.seriesOrder !== "" && body.seriesOrder !== null
          ? Number(body.seriesOrder)
          : Math.floor(maxRow?.seriesOrder ?? 0) + 1;

      await prisma.originalPost.update({
        where: { id: origPost.id },
        data: {
          seriesId,
          seriesOrder: Number.isFinite(orderNum) ? orderNum : null,
          chapterLabel:
            typeof body.chapterLabel === "string" && body.chapterLabel.trim()
              ? body.chapterLabel.trim()
              : null,
        },
      });

      const s = await prisma.series.update({
        where: { id: seriesId },
        data: { updatedAt: new Date() },
      });

      await recordAdminAudit({
        session,
        entityType: "SERIES",
        entityId: seriesId,
        action: "ADD_CHAPTER",
        summary: `Added chapter #${Number.isFinite(orderNum) ? orderNum : "?"} to "${s.title}"`,
        beforeSnapshot: beforeChapter,
        afterSnapshot: {
          postId: origPost.id,
          seriesId,
          seriesOrder: Number.isFinite(orderNum) ? orderNum : null,
          chapterLabel:
            typeof body.chapterLabel === "string" && body.chapterLabel.trim()
              ? body.chapterLabel.trim()
              : null,
        },
      });

      revalidateComicCaches({ postIds: [origPost.id], seriesSlugs: [s.slug] });

      return NextResponse.json({ ok: true });
    }

    if (action === "REMOVE_CHAPTER") {
      const postId = typeof body?.postId === "string" ? body.postId.trim() : "";
      if (!postId) return NextResponse.json({ error: "Missing postId" }, { status: 400 });

      const prevPost = await prisma.originalPost.findUnique({
        where: { id: postId },
        select: {
          id: true,
          seriesId: true,
          seriesOrder: true,
          chapterLabel: true,
          series: { select: { title: true } },
        },
      });

      await prisma.originalPost.update({
        where: { id: postId },
        data: {
          seriesId: null,
          seriesOrder: null,
          chapterLabel: null,
        },
      });

      if (prevPost) {
        await recordAdminAudit({
          session,
          entityType: "SERIES",
          entityId: prevPost.seriesId || postId,
          action: "REMOVE_CHAPTER",
          summary: `Detached chapter from "${prevPost.series?.title || "series"}"`,
          beforeSnapshot: {
            postId: prevPost.id,
            seriesId: prevPost.seriesId,
            seriesOrder: prevPost.seriesOrder,
            chapterLabel: prevPost.chapterLabel,
          },
          afterSnapshot: { postId: prevPost.id, seriesId: null, seriesOrder: null, chapterLabel: null },
        });
      }

      revalidateComicCaches({ postIds: [postId] });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error) {
    console.error("[Admin Series PATCH] Error:", error);
    return NextResponse.json({ error: "Failed to update series" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    let id = searchParams.get("id") || "";

    if (!id) {
      try {
        const body = await request.json();
        id = typeof body?.id === "string" ? body.id.trim() : "";
      } catch {
        // ignore
      }
    }

    if (!id) {
      return NextResponse.json({ error: "Missing series id" }, { status: 400 });
    }

    const beforeSnap = await snapshotSeries(id);

    await prisma.originalPost.updateMany({
      where: { seriesId: id },
      data: { seriesId: null, seriesOrder: null, chapterLabel: null },
    });

    await prisma.series.delete({ where: { id } });

    if (beforeSnap) {
      await recordAdminAudit({
        session,
        entityType: "SERIES",
        entityId: id,
        action: "DELETE_SERIES",
        summary: `Deleted series "${beforeSnap.title}" (${beforeSnap.chapters.length} chapter(s) kept standalone)`,
        beforeSnapshot: beforeSnap,
        afterSnapshot: null,
      });
    }

    revalidateComicCaches({ seriesSlugs: [beforeSnap?.slug] });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Admin Series DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete series" }, { status: 500 });
  }
}
