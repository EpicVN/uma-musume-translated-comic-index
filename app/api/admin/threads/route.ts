import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { revalidateComicCaches } from "@/lib/cache-invalidation";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/admin-auth";
import { recordAdminAudit, snapshotThreadStates } from "@/lib/admin-audit";
import { getSmallThumbnailUrl } from "@/lib/image-url";

function extractToken(raw: string): string {
  const trimmed = raw.trim();
  const statusMatch = trimmed.match(/status\/(\d{10,25})/);
  if (statusMatch) return statusMatch[1];
  const postMatch = trimmed.match(/\/post\/([a-zA-Z0-9_-]+)/);
  if (postMatch) return postMatch[1];
  return trimmed;
}

async function findTranslatedPostByQuery(raw: string) {
  const token = extractToken(raw);
  if (!token) return null;
  return prisma.translatedPost.findFirst({
    where: {
      OR: [
        { id: token },
        { tweetId: token },
        { originalPostId: token },
        { originalPost: { tweetId: token } },
      ],
    },
  });
}

export async function GET(request: NextRequest) {
  if (!(await getAdminSession())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(40, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.TranslatedPostWhereInput = {
      parentPostId: null,
      childParts: { some: {} },
    };

    if (q) {
      const cleanQ = q.replace(/^@/, "");
      where.AND = [
        {
          OR: [
            { id: { equals: q } },
            { tweetId: { contains: cleanQ, mode: "insensitive" } },
            { content: { contains: q, mode: "insensitive" } },
            { translator: { handle: { contains: cleanQ, mode: "insensitive" } } },
            { originalPost: { artist: { handle: { contains: cleanQ, mode: "insensitive" } } } },
            { originalPost: { artist: { name: { contains: q, mode: "insensitive" } } } },
          ],
        },
      ];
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
          originalPost: {
            include: {
              artist: { select: { id: true, handle: true, name: true } },
            },
          },
          childParts: {
            orderBy: [{ partNumber: "asc" }, { postedAt: "asc" }],
            select: {
              id: true,
              tweetId: true,
              tweetUrl: true,
              partNumber: true,
              mediaUrls: true,
              postedAt: true,
            },
          },
        },
      }),
    ]);

    const items = rows.map((root) => {
      const rootThumb = root.mediaUrls[0] || root.originalPost.mediaUrls[0] || "";
      return {
        rootId: root.id,
        rootTweetId: root.tweetId,
        rootTweetUrl: root.tweetUrl,
        rootThumbnail: rootThumb ? getSmallThumbnailUrl(rootThumb) : "",
        rootMediaCount: root.mediaUrls.length,
        postedAt: root.postedAt.toISOString(),
        translator: root.translator,
        artist: root.originalPost.artist,
        totalPagesCount:
          root.mediaUrls.length +
          root.childParts.reduce((acc, c) => acc + c.mediaUrls.length, 0),
        childParts: root.childParts.map((c) => ({
          id: c.id,
          tweetId: c.tweetId,
          tweetUrl: c.tweetUrl,
          partNumber: c.partNumber ?? 2,
          mediaCount: c.mediaUrls.length,
          thumbnail: c.mediaUrls[0] ? getSmallThumbnailUrl(c.mediaUrls[0]) : "",
          postedAt: c.postedAt.toISOString(),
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
    console.error("[Admin Threads GET] Error:", error);
    return NextResponse.json({ error: "Failed to load threads" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const rootQuery = typeof body?.rootQuery === "string" ? body.rootQuery.trim() : "";
    const childQuery = typeof body?.childQuery === "string" ? body.childQuery.trim() : "";

    if (!rootQuery || !childQuery) {
      return NextResponse.json(
        { error: "Both Part 1 (root) and Child tweet ID/URL are required" },
        { status: 400 }
      );
    }

    const [rootPost, childPost] = await Promise.all([
      findTranslatedPostByQuery(rootQuery),
      findTranslatedPostByQuery(childQuery),
    ]);

    if (!rootPost) {
      return NextResponse.json({ error: "Part 1 (root) tweet not found" }, { status: 404 });
    }
    if (!childPost) {
      return NextResponse.json({ error: "Child part tweet not found" }, { status: 404 });
    }

    const effectiveRootId = rootPost.parentPostId || rootPost.id;
    if (effectiveRootId === childPost.id) {
      return NextResponse.json(
        { error: "Cannot merge a tweet into itself" },
        { status: 400 }
      );
    }

    const existingChildren = await prisma.translatedPost.findMany({
      where: { parentPostId: effectiveRootId },
      orderBy: [{ partNumber: "desc" }],
      take: 1,
      select: { partNumber: true },
    });

    const requestedPart =
      body?.partNumber !== undefined && body?.partNumber !== "" && body?.partNumber !== null
        ? parseInt(String(body.partNumber), 10)
        : (existingChildren[0]?.partNumber ?? 1) + 1;

    const finalPart =
      Number.isFinite(requestedPart) && requestedPart >= 2
        ? requestedPart
        : (existingChildren[0]?.partNumber ?? 1) + 1;

    // Flatten any grandchildren attached to childPost onto effectiveRootId
    const grandChildren = await prisma.translatedPost.findMany({
      where: { parentPostId: childPost.id },
      orderBy: [{ partNumber: "asc" }, { postedAt: "asc" }],
      select: { id: true },
    });

    const affectedIds = [effectiveRootId, childPost.id, ...grandChildren.map((g) => g.id)];
    const beforeParts = await snapshotThreadStates(affectedIds);

    // Ensure root has partNumber = 1
    await prisma.translatedPost.update({
      where: { id: effectiveRootId },
      data: { partNumber: 1 },
    });

    await prisma.translatedPost.update({
      where: { id: childPost.id },
      data: {
        parentPostId: effectiveRootId,
        partNumber: finalPart,
      },
    });

    let nextPart = finalPart + 1;
    for (const gc of grandChildren) {
      await prisma.translatedPost.update({
        where: { id: gc.id },
        data: {
          parentPostId: effectiveRootId,
          partNumber: nextPart++,
        },
      });
    }

    const afterParts = await snapshotThreadStates(affectedIds);
    await recordAdminAudit({
      session,
      entityType: "THREAD",
      entityId: effectiveRootId,
      action: "STITCH_THREAD",
      summary: `Stitched tweet ${childPost.tweetId} as Part ${finalPart} under ${rootPost.tweetId}`,
      beforeSnapshot: { parts: beforeParts },
      afterSnapshot: { parts: afterParts },
    });

    revalidateComicCaches({ postIds: [effectiveRootId] });

    return NextResponse.json({ ok: true, rootId: effectiveRootId, partNumber: finalPart });
  } catch (error) {
    console.error("[Admin Threads POST] Error:", error);
    return NextResponse.json({ error: "Failed to merge thread" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = typeof body?.action === "string" ? body.action.toUpperCase() : "";

    if (action === "DETACH") {
      const childId = typeof body?.childId === "string" ? body.childId.trim() : "";
      if (!childId) {
        return NextResponse.json({ error: "Missing childId" }, { status: 400 });
      }

      const child = await prisma.translatedPost.findUnique({
        where: { id: childId },
        select: { id: true, tweetId: true, parentPostId: true, partNumber: true },
      });
      if (!child) {
        return NextResponse.json({ error: "Child part not found" }, { status: 404 });
      }

      const oldRootId = child.parentPostId;
      const affectedIds = [childId, ...(oldRootId ? [oldRootId] : [])];
      const beforeParts = await snapshotThreadStates(affectedIds);

      await prisma.translatedPost.update({
        where: { id: childId },
        data: { parentPostId: null, partNumber: null },
      });

      if (oldRootId) {
        const remaining = await prisma.translatedPost.count({
          where: { parentPostId: oldRootId },
        });
        if (remaining === 0) {
          await prisma.translatedPost.update({
            where: { id: oldRootId },
            data: { partNumber: null },
          });
        }
      }

      const afterParts = await snapshotThreadStates(affectedIds);
      await recordAdminAudit({
        session,
        entityType: "THREAD",
        entityId: oldRootId || childId,
        action: "DETACH_THREAD",
        summary: `Detached Part ${child.partNumber ?? "?"} (${child.tweetId}) back to standalone comic`,
        beforeSnapshot: { parts: beforeParts },
        afterSnapshot: { parts: afterParts },
      });

      revalidateComicCaches({ postIds: [oldRootId, childId] });
      return NextResponse.json({ ok: true });
    }

    if (action === "REORDER") {
      const rootId = typeof body?.rootId === "string" ? body.rootId.trim() : "";
      const parts = Array.isArray(body?.parts) ? body.parts : [];
      if (!rootId || parts.length === 0) {
        return NextResponse.json({ error: "Missing rootId or parts" }, { status: 400 });
      }

      const partIds = parts
        .filter((p: { id?: unknown }) => typeof p?.id === "string")
        .map((p: { id: string }) => p.id);
      const beforeParts = await snapshotThreadStates([rootId, ...partIds]);

      for (const p of parts) {
        if (!p || typeof p.id !== "string") continue;
        const num = parseInt(String(p.partNumber), 10);
        if (!Number.isFinite(num) || num < 2) continue;
        await prisma.translatedPost.update({
          where: { id: p.id },
          data: { partNumber: num },
        });
      }

      const afterParts = await snapshotThreadStates([rootId, ...partIds]);
      await recordAdminAudit({
        session,
        entityType: "THREAD",
        entityId: rootId,
        action: "REORDER_THREAD",
        summary: `Reordered ${partIds.length} part(s) in thread ${rootId}`,
        beforeSnapshot: { parts: beforeParts },
        afterSnapshot: { parts: afterParts },
      });

      revalidateComicCaches({ postIds: [rootId] });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error) {
    console.error("[Admin Threads PATCH] Error:", error);
    return NextResponse.json({ error: "Failed to update thread" }, { status: 500 });
  }
}
