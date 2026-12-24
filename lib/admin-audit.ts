import { BlacklistTargetType, Prisma, SeriesStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AdminSession } from "@/lib/admin-auth";
import { saveSiteSettings, type SiteSettings } from "@/lib/site-settings";
import { revalidateComicCaches } from "@/lib/cache-invalidation";

export type AuditEntityType =
  | "POST"
  | "SERIES"
  | "THREAD"
  | "REPORT"
  | "BLACKLIST"
  | "SETTINGS";

export interface PostSnapshot {
  id: string;
  tweetId: string;
  tweetUrl: string;
  content: string | null;
  postedAt: string;
  mediaCount: number;
  mediaUrls: string[];
  artistId: string;
  artistHandle: string;
  conversationId: string | null;
  inReplyToTweetId: string | null;
  quotedTweetId: string | null;
  parentPostId: string | null;
  partNumber: number | null;
  seriesId: string | null;
  seriesTitle: string | null;
  seriesOrder: number | null;
  chapterLabel: string | null;
  tags: {
    tagId: string;
    slug: string;
    name: string;
    isManual: boolean;
  }[];
  translations: {
    id: string;
    tweetId: string;
    tweetUrl: string;
    language: string;
    content: string | null;
    mediaUrls: string[];
    postedAt: string;
    translatorId: string;
    translatorHandle: string;
    originalPostId: string;
    isVerified: boolean;
    viewCount: number;
    conversationId: string | null;
    inReplyToTweetId: string | null;
    parentPostId: string | null;
    partNumber: number | null;
  }[];
}

export interface SeriesSnapshot {
  id: string;
  title: string;
  jpTitle: string | null;
  slug: string;
  description: string | null;
  coverUrl: string | null;
  sourceKey: string | null;
  status: SeriesStatus;
  isVerified: boolean;
  matchPatterns: string[];
  artistId: string | null;
  chapters: {
    postId: string;
    seriesOrder: number | null;
    chapterLabel: string | null;
  }[];
}

export interface ThreadPartState {
  id: string;
  tweetId: string;
  parentPostId: string | null;
  partNumber: number | null;
}

export interface BlacklistSnapshot {
  id: string;
  handle: string;
  type: BlacklistTargetType;
  reason: string | null;
  addedBy: string | null;
}

export async function snapshotOriginalPost(
  origPostId: string
): Promise<PostSnapshot | null> {
  const row = await prisma.originalPost.findUnique({
    where: { id: origPostId },
    include: {
      artist: { select: { handle: true } },
      series: { select: { title: true } },
      tags: {
        include: {
          tag: { select: { id: true, slug: true, name: true } },
        },
      },
      translations: {
        include: {
          translator: { select: { handle: true } },
        },
      },
    },
  });

  if (!row) return null;

  return {
    id: row.id,
    tweetId: row.tweetId,
    tweetUrl: row.tweetUrl,
    content: row.content,
    postedAt: row.postedAt.toISOString(),
    mediaCount: row.mediaCount,
    mediaUrls: [...row.mediaUrls],
    artistId: row.artistId,
    artistHandle: row.artist.handle,
    conversationId: row.conversationId,
    inReplyToTweetId: row.inReplyToTweetId,
    quotedTweetId: row.quotedTweetId,
    parentPostId: row.parentPostId,
    partNumber: row.partNumber,
    seriesId: row.seriesId,
    seriesTitle: row.series?.title || null,
    seriesOrder: row.seriesOrder,
    chapterLabel: row.chapterLabel,
    tags: row.tags.map((pt) => ({
      tagId: pt.tagId,
      slug: pt.tag.slug,
      name: pt.tag.name,
      isManual: pt.isManual,
    })),
    translations: row.translations.map((t) => ({
      id: t.id,
      tweetId: t.tweetId,
      tweetUrl: t.tweetUrl,
      language: t.language,
      content: t.content,
      mediaUrls: [...t.mediaUrls],
      postedAt: t.postedAt.toISOString(),
      translatorId: t.translatorId,
      translatorHandle: t.translator.handle,
      originalPostId: t.originalPostId,
      isVerified: t.isVerified,
      viewCount: t.viewCount,
      conversationId: t.conversationId,
      inReplyToTweetId: t.inReplyToTweetId,
      parentPostId: t.parentPostId,
      partNumber: t.partNumber,
    })),
  };
}

export async function snapshotSeries(
  seriesId: string
): Promise<SeriesSnapshot | null> {
  const s = await prisma.series.findUnique({
    where: { id: seriesId },
    include: {
      posts: {
        orderBy: [{ seriesOrder: "asc" }, { postedAt: "asc" }],
        select: { id: true, seriesOrder: true, chapterLabel: true },
      },
    },
  });

  if (!s) return null;

  return {
    id: s.id,
    title: s.title,
    jpTitle: s.jpTitle,
    slug: s.slug,
    description: s.description,
    coverUrl: s.coverUrl,
    sourceKey: s.sourceKey,
    status: s.status,
    isVerified: s.isVerified,
    matchPatterns: [...s.matchPatterns],
    artistId: s.artistId,
    chapters: s.posts.map((p) => ({
      postId: p.id,
      seriesOrder: p.seriesOrder,
      chapterLabel: p.chapterLabel,
    })),
  };
}

export async function snapshotThreadStates(
  postIds: string[]
): Promise<ThreadPartState[]> {
  const uniqueIds = Array.from(new Set(postIds.filter(Boolean)));
  if (uniqueIds.length === 0) return [];
  const rows = await prisma.translatedPost.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, tweetId: true, parentPostId: true, partNumber: true },
  });
  return rows.map((r) => ({
    id: r.id,
    tweetId: r.tweetId,
    parentPostId: r.parentPostId,
    partNumber: r.partNumber,
  }));
}

export async function recordAdminAudit(params: {
  session: AdminSession | null;
  entityType: AuditEntityType;
  entityId: string;
  action: string;
  summary: string;
  beforeSnapshot?: unknown;
  afterSnapshot?: unknown;
}): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: {
        actorName: params.session?.actorName || "Admin",
        actorRole: params.session?.role || "mod",
        entityType: params.entityType,
        entityId: params.entityId,
        action: params.action,
        summary: params.summary,
        beforeSnapshot:
          params.beforeSnapshot !== undefined
            ? (params.beforeSnapshot as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        afterSnapshot:
          params.afterSnapshot !== undefined
            ? (params.afterSnapshot as Prisma.InputJsonValue)
            : Prisma.JsonNull,
      },
    });
  } catch (err) {
    console.error("[AdminAuditLog] Failed to record audit entry:", err);
  }
}

async function restorePostSnapshot(snap: PostSnapshot): Promise<void> {
  // Ensure series still exists before re-connecting
  let validSeriesId: string | null = snap.seriesId;
  if (validSeriesId) {
    const exists = await prisma.series.findUnique({
      where: { id: validSeriesId },
      select: { id: true },
    });
    if (!exists) validSeriesId = null;
  }

  const existingOrig = await prisma.originalPost.findUnique({
    where: { id: snap.id },
    select: { id: true },
  });

  if (existingOrig) {
    await prisma.originalPost.update({
      where: { id: snap.id },
      data: {
        tweetId: snap.tweetId,
        tweetUrl: snap.tweetUrl,
        content: snap.content,
        postedAt: new Date(snap.postedAt),
        mediaCount: snap.mediaCount,
        mediaUrls: snap.mediaUrls,
        artistId: snap.artistId,
        conversationId: snap.conversationId,
        inReplyToTweetId: snap.inReplyToTweetId,
        quotedTweetId: snap.quotedTweetId,
        parentPostId: snap.parentPostId,
        partNumber: snap.partNumber,
        seriesId: validSeriesId,
        seriesOrder: validSeriesId ? snap.seriesOrder : null,
        chapterLabel: validSeriesId ? snap.chapterLabel : null,
      },
    });
  } else {
    // Full resurrection of a deleted OriginalPost!
    await prisma.originalPost.create({
      data: {
        id: snap.id,
        tweetId: snap.tweetId,
        tweetUrl: snap.tweetUrl,
        content: snap.content,
        postedAt: new Date(snap.postedAt),
        mediaCount: snap.mediaCount,
        mediaUrls: snap.mediaUrls,
        artistId: snap.artistId,
        conversationId: snap.conversationId,
        inReplyToTweetId: snap.inReplyToTweetId,
        quotedTweetId: snap.quotedTweetId,
        parentPostId: snap.parentPostId,
        partNumber: snap.partNumber,
        seriesId: validSeriesId,
        seriesOrder: validSeriesId ? snap.seriesOrder : null,
        chapterLabel: validSeriesId ? snap.chapterLabel : null,
      },
    });
  }

  // Restore exact PostTag rows
  await prisma.postTag.deleteMany({ where: { postId: snap.id } });
  for (const tag of snap.tags) {
    const tagExists = await prisma.tag.findUnique({
      where: { id: tag.tagId },
      select: { id: true },
    });
    if (tagExists) {
      await prisma.postTag.upsert({
        where: { postId_tagId: { postId: snap.id, tagId: tag.tagId } },
        update: { isManual: tag.isManual },
        create: { postId: snap.id, tagId: tag.tagId, isManual: tag.isManual },
      });
    }
  }

  // Restore all TranslatedPost rows (first pass without parentPostId to avoid FK ordering issues, then parentPostId)
  for (const t of snap.translations) {
    const existsT = await prisma.translatedPost.findUnique({
      where: { id: t.id },
      select: { id: true },
    });
    if (existsT) {
      await prisma.translatedPost.update({
        where: { id: t.id },
        data: {
          tweetUrl: t.tweetUrl,
          language: t.language,
          content: t.content,
          mediaUrls: t.mediaUrls,
          postedAt: new Date(t.postedAt),
          originalPostId: t.originalPostId,
          isVerified: t.isVerified,
          partNumber: t.partNumber,
        },
      });
    } else {
      await prisma.translatedPost.create({
        data: {
          id: t.id,
          tweetId: t.tweetId,
          tweetUrl: t.tweetUrl,
          language: t.language,
          content: t.content,
          mediaUrls: t.mediaUrls,
          postedAt: new Date(t.postedAt),
          translatorId: t.translatorId,
          originalPostId: t.originalPostId,
          isVerified: t.isVerified,
          viewCount: t.viewCount,
          conversationId: t.conversationId,
          inReplyToTweetId: t.inReplyToTweetId,
          partNumber: t.partNumber,
        },
      });
    }
  }

  for (const t of snap.translations) {
    if (t.parentPostId) {
      const parentExists = await prisma.translatedPost.findUnique({
        where: { id: t.parentPostId },
        select: { id: true },
      });
      if (parentExists) {
        await prisma.translatedPost.update({
          where: { id: t.id },
          data: { parentPostId: t.parentPostId, partNumber: t.partNumber },
        });
      }
    } else {
      await prisma.translatedPost.update({
        where: { id: t.id },
        data: { parentPostId: null, partNumber: t.partNumber },
      });
    }
  }
}

async function restoreSeriesSnapshot(
  snap: SeriesSnapshot,
  restoreChapters: boolean
): Promise<void> {
  const existing = await prisma.series.findUnique({
    where: { id: snap.id },
    select: { id: true },
  });

  if (existing) {
    await prisma.series.update({
      where: { id: snap.id },
      data: {
        title: snap.title,
        jpTitle: snap.jpTitle,
        description: snap.description,
        coverUrl: snap.coverUrl,
        status: snap.status,
        isVerified: snap.isVerified,
        matchPatterns: snap.matchPatterns,
        artistId: snap.artistId,
      },
    });
  } else {
    // Re-create deleted Series with unique slug/sourceKey check
    let slug = snap.slug;
    const slugTaken = await prisma.series.findUnique({ where: { slug } });
    if (slugTaken) slug = `${snap.slug}-restored-${Date.now().toString(36).slice(-4)}`;

    let sourceKey = snap.sourceKey;
    if (sourceKey) {
      const keyTaken = await prisma.series.findUnique({ where: { sourceKey } });
      if (keyTaken) sourceKey = null;
    }

    await prisma.series.create({
      data: {
        id: snap.id,
        title: snap.title,
        jpTitle: snap.jpTitle,
        slug,
        description: snap.description,
        coverUrl: snap.coverUrl,
        sourceKey,
        status: snap.status,
        isVerified: snap.isVerified,
        matchPatterns: snap.matchPatterns,
        artistId: snap.artistId,
      },
    });
  }

  if (restoreChapters) {
    for (const ch of snap.chapters) {
      const postExists = await prisma.originalPost.findUnique({
        where: { id: ch.postId },
        select: { id: true },
      });
      if (postExists) {
        await prisma.originalPost.update({
          where: { id: ch.postId },
          data: {
            seriesId: snap.id,
            seriesOrder: ch.seriesOrder,
            chapterLabel: ch.chapterLabel,
          },
        });
      }
    }
  }
}

async function restoreThreadStates(states: ThreadPartState[]): Promise<void> {
  for (const st of states) {
    const exists = await prisma.translatedPost.findUnique({
      where: { id: st.id },
      select: { id: true },
    });
    if (!exists) continue;
    let validParent: string | null = st.parentPostId;
    if (validParent) {
      const parentExists = await prisma.translatedPost.findUnique({
        where: { id: validParent },
        select: { id: true },
      });
      if (!parentExists) validParent = null;
    }
    await prisma.translatedPost.update({
      where: { id: st.id },
      data: {
        parentPostId: validParent,
        partNumber: st.partNumber,
      },
    });
  }
}

export async function revertAuditLog(
  auditId: string,
  revertedBy: string
): Promise<{ note: string }> {
  const entry = await prisma.adminAuditLog.findUnique({
    where: { id: auditId },
  });

  if (!entry) {
    throw new Error("Audit log entry not found.");
  }
  if (entry.isReverted) {
    throw new Error("This change has already been restored.");
  }

  const before = entry.beforeSnapshot as Record<string, unknown> | null;
  let note = "Restored previous state";

  if (entry.entityType === "POST") {
    if (!before) {
      throw new Error("No previous snapshot available for this post change.");
    }
    await restorePostSnapshot(before as unknown as PostSnapshot);
    note =
      entry.action === "DELETE_POST"
        ? "Restored deleted comic & all translations"
        : "Restored comic to previous state";
  } else if (entry.entityType === "SERIES") {
    if (entry.action === "CREATE_SERIES") {
      await prisma.originalPost.updateMany({
        where: { seriesId: entry.entityId },
        data: { seriesId: null, seriesOrder: null, chapterLabel: null },
      });
      await prisma.series.delete({ where: { id: entry.entityId } }).catch(() => {});
      note = "Removed created series";
    } else if (entry.action === "MERGE_SERIES") {
      const mergeBefore = before as {
        source?: SeriesSnapshot;
        target?: SeriesSnapshot;
      } | null;
      if (!mergeBefore?.source || !mergeBefore?.target) {
        throw new Error("Missing merge snapshot.");
      }
      await restoreSeriesSnapshot(mergeBefore.source, true);
      await restoreSeriesSnapshot(mergeBefore.target, false);
      note = `Un-merged "${mergeBefore.source.title}" (${mergeBefore.source.chapters.length} chapters restored)`;
    } else if (entry.action === "DELETE_SERIES") {
      if (!before) throw new Error("Missing series snapshot.");
      const snap = before as unknown as SeriesSnapshot;
      await restoreSeriesSnapshot(snap, true);
      note = `Restored deleted series "${snap.title}" (${snap.chapters.length} chapters)`;
    } else if (entry.action === "ADD_CHAPTER" || entry.action === "REMOVE_CHAPTER") {
      const chBefore = before as {
        postId: string;
        seriesId: string | null;
        seriesOrder: number | null;
        chapterLabel: string | null;
      } | null;
      if (!chBefore?.postId) throw new Error("Missing chapter snapshot.");
      await prisma.originalPost.update({
        where: { id: chBefore.postId },
        data: {
          seriesId: chBefore.seriesId,
          seriesOrder: chBefore.seriesOrder,
          chapterLabel: chBefore.chapterLabel,
        },
      });
      note = "Restored previous chapter assignment";
    } else if (entry.action === "REORDER_CHAPTERS" || entry.action === "UPDATE_SERIES") {
      if (!before) throw new Error("Missing series snapshot.");
      const snap = before as unknown as SeriesSnapshot;
      await restoreSeriesSnapshot(snap, entry.action === "REORDER_CHAPTERS");
      note = `Restored "${snap.title}"`;
    }
  } else if (entry.entityType === "THREAD") {
    const threadBefore = before as { parts?: ThreadPartState[] } | null;
    if (!threadBefore?.parts?.length) {
      throw new Error("Missing thread snapshot.");
    }
    await restoreThreadStates(threadBefore.parts);
    note = "Restored previous thread structure";
  } else if (entry.entityType === "BLACKLIST") {
    if (entry.action === "ADD_BLACKLIST") {
      const prev = before as BlacklistSnapshot | null;
      if (prev?.id) {
        await prisma.blacklistedAccount.upsert({
          where: { handle: prev.handle },
          update: { type: prev.type, reason: prev.reason, addedBy: prev.addedBy },
          create: {
            id: prev.id,
            handle: prev.handle,
            type: prev.type,
            reason: prev.reason,
            addedBy: prev.addedBy,
          },
        });
        note = `Restored previous blacklist rule for @${prev.handle}`;
      } else {
        await prisma.blacklistedAccount
          .delete({ where: { id: entry.entityId } })
          .catch(() => {});
        note = "Removed added blacklist entry";
      }
    } else if (entry.action === "REMOVE_BLACKLIST") {
      const prev = before as BlacklistSnapshot | null;
      if (!prev) throw new Error("Missing blacklist snapshot.");
      await prisma.blacklistedAccount.upsert({
        where: { handle: prev.handle },
        update: { type: prev.type, reason: prev.reason, addedBy: prev.addedBy },
        create: {
          id: prev.id,
          handle: prev.handle,
          type: prev.type,
          reason: prev.reason,
          addedBy: prev.addedBy,
        },
      });
      note = `Restored @${prev.handle} to blacklist`;
    }
  } else if (entry.entityType === "REPORT") {
    const repBefore = before as {
      reportStatus?: string;
      reportHandledBy?: string | null;
      postSnapshot?: PostSnapshot | null;
      threadParts?: ThreadPartState[] | null;
      createdSeriesId?: string | null;
      scrapedOrigId?: string | null;
    } | null;

    if (repBefore?.scrapedOrigId) {
      await prisma.postTag.deleteMany({ where: { postId: repBefore.scrapedOrigId } });
      await prisma.translatedPost.deleteMany({
        where: { originalPostId: repBefore.scrapedOrigId },
      });
      await prisma.originalPost
        .delete({ where: { id: repBefore.scrapedOrigId } })
        .catch(() => {});
    }
    if (repBefore?.postSnapshot) {
      await restorePostSnapshot(repBefore.postSnapshot);
    }
    if (repBefore?.threadParts && repBefore.threadParts.length > 0) {
      await restoreThreadStates(repBefore.threadParts);
    }
    if (repBefore?.createdSeriesId) {
      const remaining = await prisma.originalPost.count({
        where: { seriesId: repBefore.createdSeriesId },
      });
      if (remaining === 0) {
        await prisma.series
          .delete({ where: { id: repBefore.createdSeriesId } })
          .catch(() => {});
      }
    }

    await prisma.comicReport
      .update({
        where: { id: entry.entityId },
        data: { status: "PENDING", handledBy: null },
      })
      .catch(() => {});

    note = "Reverted report changes & returned report to Pending";
  } else if (entry.entityType === "SETTINGS") {
    if (!before) {
      throw new Error("Missing site settings snapshot.");
    }
    const prevSettings = before as unknown as Partial<SiteSettings>;
    await saveSiteSettings(
      {
        theme: prevSettings.theme,
        snowIntensity: prevSettings.snowIntensity,
        festiveBannerEnabled: prevSettings.festiveBannerEnabled,
        festiveBannerTitle: prevSettings.festiveBannerTitle,
        festiveBannerSubtitle: prevSettings.festiveBannerSubtitle,
        maintenanceEnabled: prevSettings.maintenanceEnabled,
        maintenanceTitle: prevSettings.maintenanceTitle,
        maintenanceMessage: prevSettings.maintenanceMessage,
      },
      revertedBy,
    );
    note = `Restored site settings (theme: ${prevSettings.theme || "default"})`;
  }

  await prisma.adminAuditLog.update({
    where: { id: auditId },
    data: {
      isReverted: true,
      revertedAt: new Date(),
      revertedBy,
    },
  });

  revalidateComicCaches({
    postIds: [entry.entityId],
  });

  return { note };
}
