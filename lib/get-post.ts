import { cache } from "react";
import { unstable_cache } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export interface PostFilterParams {
  q?: string;
  tag?: string;
  artist?: string;
  translator?: string;
  sort?: string;
  type?: string; // 'all' | 'series' | 'oneshot' | 'multipart'
  tl?: string;
}

export interface ThreadPartItem {
  partNumber: number;
  tweetId: string;
  tweetUrl: string;
  mediaUrls: string[];
}

export interface AlternativeTranslationItem {
  id: string;
  tweetId: string;
  language: string;
  translatorHandle: string;
  translatorName: string;
}

export interface SeriesChapterNavItem {
  origId: string;
  tlTweetId?: string;
  order: number;
  label: string;
}

export interface PostSeriesInfo {
  id: string;
  slug: string;
  title: string;
  jpTitle?: string | null;
  isVerified: boolean;
  currentOrder?: number | null;
  currentLabel: string;
  currentIndex: number;
  totalChapters: number;
  prevChapter: SeriesChapterNavItem | null;
  nextChapter: SeriesChapterNavItem | null;
  chapters: SeriesChapterNavItem[];
}

const POST_DETAIL_SELECT = {
  id: true,
  tweetId: true,
  tweetUrl: true,
  language: true,
  postedAt: true,
  mediaUrls: true,
  viewCount: true,
  parentPostId: true,
  originalPostId: true,
  translator: {
    select: {
      name: true,
      handle: true,
    },
  },
  childParts: {
    orderBy: [
      { partNumber: "asc" as const },
      { postedAt: "asc" as const },
    ],
    take: 20,
    select: {
      id: true,
      tweetId: true,
      tweetUrl: true,
      partNumber: true,
      mediaUrls: true,
    },
  },
  originalPost: {
    select: {
      id: true,
      tweetId: true,
      tweetUrl: true,
      postedAt: true,
      mediaUrls: true,
      seriesId: true,
      seriesOrder: true,
      chapterLabel: true,
      artist: {
        select: {
          name: true,
          handle: true,
        },
      },
      tags: {
        select: {
          tag: {
            select: {
              id: true,
              name: true,
              slug: true,
              jpName: true,
              colorCode: true,
            },
          },
        },
      },
      translations: {
        where: { parentPostId: null },
        orderBy: { postedAt: "desc" as const },
        take: 6,
        select: {
          id: true,
          tweetId: true,
          language: true,
          translator: { select: { name: true, handle: true } },
        },
      },
    },
  },
} satisfies Prisma.TranslatedPostSelect;

// Fetch Series chapters lazily & cached ONLY when the post actually belongs to a series!
// Eliminates 2 deep Prisma join round-trips on ~85%+ of standalone one-shot & multi-part comics.
const getCachedSeriesNav = (seriesId: string) =>
  unstable_cache(
    async () => {
      return prisma.series.findUnique({
        where: { id: seriesId },
        select: {
          id: true,
          slug: true,
          title: true,
          jpTitle: true,
          isVerified: true,
          posts: {
            where: {
              parentPostId: null,
              translations: { some: { parentPostId: null } },
            },
            orderBy: [
              { seriesOrder: "asc" as const },
              { postedAt: "asc" as const },
            ],
            select: {
              id: true,
              tweetId: true,
              seriesOrder: true,
              chapterLabel: true,
              translations: {
                where: { parentPostId: null },
                orderBy: { postedAt: "desc" as const },
                take: 1,
                select: { tweetId: true },
              },
            },
          },
        },
      });
    },
    [`post-series-nav-v1-${seriesId}`],
    { revalidate: 120, tags: ["comics-feed", "series-hub"] },
  )();

export function buildFeedWhereClause(filters?: PostFilterParams): {
  filterWhere: Prisma.TranslatedPostWhereInput;
  originalPostWhere: Prisma.OriginalPostWhereInput;
} {
  // Always display only root tweets (hide child thread continuations from feed & feed nav)
  const filterWhere: Prisma.TranslatedPostWhereInput = {
    parentPostId: null,
  };
  const originalPostWhere: Prisma.OriginalPostWhereInput = {};
  const cleanQuery = filters?.q?.trim() || "";

  if (cleanQuery.length >= 2) {
    filterWhere.OR = [
      { id: cleanQuery },
      { tweetId: cleanQuery },
      { originalPostId: cleanQuery },
      { originalPost: { id: cleanQuery } },
      { originalPost: { tweetId: cleanQuery } },
      { content: { contains: cleanQuery, mode: "insensitive" } },
      {
        originalPost: {
          content: { contains: cleanQuery, mode: "insensitive" },
        },
      },
      {
        originalPost: {
          series: {
            OR: [
              { title: { contains: cleanQuery, mode: "insensitive" } },
              { jpTitle: { contains: cleanQuery, mode: "insensitive" } },
            ],
          },
        },
      },
      {
        originalPost: {
          artist: {
            OR: [
              { name: { contains: cleanQuery, mode: "insensitive" } },
              { handle: { contains: cleanQuery, mode: "insensitive" } },
            ],
          },
        },
      },
      {
        translator: {
          OR: [
            { name: { contains: cleanQuery, mode: "insensitive" } },
            { handle: { contains: cleanQuery, mode: "insensitive" } },
          ],
        },
      },
      {
        originalPost: {
          tags: {
            some: {
              tag: {
                OR: [
                  { name: { contains: cleanQuery, mode: "insensitive" } },
                  { jpName: { contains: cleanQuery, mode: "insensitive" } },
                ],
              },
            },
          },
        },
      },
    ];
  }

  if (filters?.translator && filters.translator !== "all") {
    filterWhere.translator = { handle: filters.translator };
  }

  if (filters?.artist && filters.artist !== "all") {
    originalPostWhere.artist = { handle: filters.artist };
  }

  // Support both single tag slug and comma-separated multi-character AND filtering
  if (filters?.tag && filters.tag !== "all") {
    if (filters.tag === "untagged") {
      originalPostWhere.tags = {
        none: {
          tag: { category: "CHARACTER", slug: { not: "umamusume" } },
        },
      };
    } else {
      const slugs = filters.tag
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (slugs.length === 1) {
        originalPostWhere.tags = { some: { tag: { slug: slugs[0] } } };
      } else if (slugs.length > 1) {
        originalPostWhere.AND = [
          ...(Array.isArray(originalPostWhere.AND)
            ? originalPostWhere.AND
            : []),
          ...slugs.map((slug) => ({
            tags: { some: { tag: { slug } } },
          })),
        ];
      }
    }
  }

  // Filter by comic format type ('series' | 'oneshot' | 'multipart')
  if (filters?.type === "series") {
    originalPostWhere.seriesId = { not: null };
  } else if (filters?.type === "oneshot") {
    originalPostWhere.seriesId = null;
  } else if (filters?.type === "multipart") {
    filterWhere.childParts = { some: {} };
  }

  if (filters?.sort === "trending") {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    filterWhere.postedAt = { gte: thirtyDaysAgo };
  }

  if (Object.keys(originalPostWhere).length > 0) {
    filterWhere.originalPost = originalPostWhere;
  }

  return { filterWhere, originalPostWhere };
}

async function fetchCorePostUncached(
  id: string,
  tl?: string,
  translator?: string,
) {
  let post = null;

  // Fast Path 1: Direct unique index lookup on ?tl=<tweetId> (99% of modal clicks!)
  if (tl) {
    const byTweetId = await prisma.translatedPost.findUnique({
      where: { tweetId: tl },
      select: POST_DETAIL_SELECT,
    });
    if (
      byTweetId &&
      (byTweetId.originalPostId === id ||
        byTweetId.id === id ||
        byTweetId.tweetId === id ||
        byTweetId.originalPost.tweetId === id)
    ) {
      post = byTweetId;
    }

    if (!post) {
      post = await prisma.translatedPost.findFirst({
        where: {
          AND: [
            { OR: [{ id: tl }, { tweetId: tl }] },
            {
              OR: [
                { id },
                { tweetId: id },
                { originalPostId: id },
                { originalPost: { tweetId: id } },
              ],
            },
          ],
        },
        select: POST_DETAIL_SELECT,
      });
    }
  }

  // Fast Path 2: Direct indexed lookup by originalPostId
  if (!post) {
    post = await prisma.translatedPost.findFirst({
      where: {
        originalPostId: id,
        parentPostId: null,
        ...(translator && translator !== "all"
          ? { translator: { handle: translator } }
          : {}),
      },
      orderBy: { postedAt: "desc" },
      select: POST_DETAIL_SELECT,
    });
  }

  // Fallback for legacy tweetId / translatedPost.id URLs
  if (!post) {
    post = await prisma.translatedPost.findFirst({
      where: {
        AND: [
          {
            OR: [
              { id },
              { tweetId: id },
              { originalPost: { tweetId: id } },
            ],
          },
          ...(translator && translator !== "all"
            ? [{ translator: { handle: translator } }]
            : []),
        ],
      },
      orderBy: [{ parentPostId: "asc" }, { postedAt: "desc" }],
      select: POST_DETAIL_SELECT,
    });
  }

  if (!post) return null;

  // Transparently promote child thread parts (Part 2, 3...) to Part 1 root
  if (post.parentPostId) {
    const rootPost = await prisma.translatedPost.findUnique({
      where: { id: post.parentPostId },
      select: POST_DETAIL_SELECT,
    });
    if (rootPost) {
      post = rootPost;
    }
  }

  return post;
}

// Per-request React.cache (deduplicates generateMetadata + Page into 1 indexed DB lookup,
// while always serving real-time fresh post data immediately after Discord bot / Admin edits!)
const getCachedCorePost = cache(
  async (id: string, tl: string, translator: string) => {
    return fetchCorePostUncached(id, tl || undefined, translator || undefined);
  },
);

async function fetchAdjacentIds(
  origPostId: string,
  tlPostedAtIso: string,
  origPostedAtIso: string,
  viewCount: number,
  filters?: PostFilterParams,
): Promise<{ prevId: string | null; nextId: string | null }> {
  const { filterWhere, originalPostWhere } = buildFeedWhereClause(filters);
  const tlPostedAt = new Date(tlPostedAtIso);
  const origPostedAt = new Date(origPostedAtIso);

  const excludeCurrentOriginalPost: Prisma.TranslatedPostWhereInput = {
    originalPostId: { not: origPostId },
  };

  const sort = filters?.sort || "newest";
  let prevWhere: Prisma.TranslatedPostWhereInput = {};
  let nextWhere: Prisma.TranslatedPostWhereInput = {};
  let prevOrderBy:
    | Prisma.TranslatedPostOrderByWithRelationInput
    | Prisma.TranslatedPostOrderByWithRelationInput[] = {};
  let nextOrderBy:
    | Prisma.TranslatedPostOrderByWithRelationInput
    | Prisma.TranslatedPostOrderByWithRelationInput[] = {};

  if (sort === "popular" || sort === "trending") {
    prevWhere = {
      AND: [
        filterWhere,
        excludeCurrentOriginalPost,
        {
          OR: [
            { viewCount: { gt: viewCount } },
            { AND: [{ viewCount }, { postedAt: { gt: tlPostedAt } }] },
          ],
        },
      ],
    };
    prevOrderBy = [{ viewCount: "asc" }, { postedAt: "asc" }];
    nextWhere = {
      AND: [
        filterWhere,
        excludeCurrentOriginalPost,
        {
          OR: [
            { viewCount: { lt: viewCount } },
            { AND: [{ viewCount }, { postedAt: { lt: tlPostedAt } }] },
          ],
        },
      ],
    };
    nextOrderBy = [{ viewCount: "desc" }, { postedAt: "desc" }];
  } else if (sort === "oldest") {
    prevWhere = {
      ...filterWhere,
      ...excludeCurrentOriginalPost,
      postedAt: { lt: tlPostedAt },
    };
    prevOrderBy = { postedAt: "desc" };
    nextWhere = {
      ...filterWhere,
      ...excludeCurrentOriginalPost,
      postedAt: { gt: tlPostedAt },
    };
    nextOrderBy = { postedAt: "asc" };
  } else if (sort === "orig_newest") {
    prevWhere = {
      ...filterWhere,
      ...excludeCurrentOriginalPost,
      originalPost: {
        ...originalPostWhere,
        postedAt: { gt: origPostedAt },
      },
    };
    prevOrderBy = { originalPost: { postedAt: "asc" } };
    nextWhere = {
      ...filterWhere,
      ...excludeCurrentOriginalPost,
      originalPost: {
        ...originalPostWhere,
        postedAt: { lt: origPostedAt },
      },
    };
    nextOrderBy = { originalPost: { postedAt: "desc" } };
  } else if (sort === "orig_oldest") {
    prevWhere = {
      ...filterWhere,
      ...excludeCurrentOriginalPost,
      originalPost: {
        ...originalPostWhere,
        postedAt: { lt: origPostedAt },
      },
    };
    prevOrderBy = { originalPost: { postedAt: "desc" } };
    nextWhere = {
      ...filterWhere,
      ...excludeCurrentOriginalPost,
      originalPost: {
        ...originalPostWhere,
        postedAt: { gt: origPostedAt },
      },
    };
    nextOrderBy = { originalPost: { postedAt: "asc" } };
  } else {
    prevWhere = {
      ...filterWhere,
      ...excludeCurrentOriginalPost,
      postedAt: { gt: tlPostedAt },
    };
    prevOrderBy = { postedAt: "asc" };
    nextWhere = {
      ...filterWhere,
      ...excludeCurrentOriginalPost,
      postedAt: { lt: tlPostedAt },
    };
    nextOrderBy = { postedAt: "desc" };
  }

  const [prevPost, nextPost] = await Promise.all([
    prisma.translatedPost.findFirst({
      where: prevWhere,
      orderBy: prevOrderBy,
      select: { originalPostId: true },
    }),
    prisma.translatedPost.findFirst({
      where: nextWhere,
      orderBy: nextOrderBy,
      select: { originalPostId: true },
    }),
  ]);

  return {
    prevId: prevPost?.originalPostId || null,
    nextId: nextPost?.originalPostId || null,
  };
}

export async function getPostById(
  id: string,
  filters?: PostFilterParams,
  options?: { skipAdjacent?: boolean },
) {
  const tlKey = filters?.tl || "";
  const translatorKey =
    filters?.translator && filters.translator !== "all"
      ? filters.translator
      : "";

  const post = await getCachedCorePost(id, tlKey, translatorKey);
  if (!post) return null;

  let prevId: string | null = null;
  let nextId: string | null = null;

  const adjacentPromise = !options?.skipAdjacent
    ? (() => {
        const filterKey = [
          filters?.q || "",
          filters?.tag || "",
          filters?.artist || "",
          filters?.translator || "",
          filters?.sort || "newest",
          filters?.type || "all",
        ].join("|");

        const tlIso = new Date(post.postedAt).toISOString();
        const origIso = new Date(post.originalPost.postedAt).toISOString();
        const views = post.viewCount ?? 0;

        return unstable_cache(
          () =>
            fetchAdjacentIds(post.originalPostId, tlIso, origIso, views, filters),
          [`post-adj-v2-${post.originalPostId}-${tlIso}-${views}-${filterKey}`],
          { revalidate: 60, tags: ["comics-feed"] },
        )();
      })()
    : Promise.resolve(null);

  const seriesPromise = post.originalPost.seriesId
    ? getCachedSeriesNav(post.originalPost.seriesId)
    : Promise.resolve(null);

  const [adjacent, rawSeries] = await Promise.all([
    adjacentPromise,
    seriesPromise,
  ]);

  if (adjacent) {
    prevId = adjacent.prevId;
    nextId = adjacent.nextId;
  }

  // 3. Stitch multi-part thread media seamlessly
  const threadParts: ThreadPartItem[] = [
    {
      partNumber: 1,
      tweetId: post.tweetId,
      tweetUrl: post.tweetUrl || `https://x.com/i/status/${post.tweetId}`,
      mediaUrls: post.mediaUrls,
    },
    ...post.childParts
      .filter((cp) => cp.mediaUrls && cp.mediaUrls.length > 0)
      .map((cp, idx) => ({
        partNumber: cp.partNumber || idx + 2,
        tweetId: cp.tweetId,
        tweetUrl: cp.tweetUrl || `https://x.com/i/status/${cp.tweetId}`,
        mediaUrls: cp.mediaUrls,
      })),
  ];

  const stitchedTransMediaUrls = threadParts.flatMap((tp) => tp.mediaUrls);

  // 4. Build Series chapter navigation if part of a Series
  let seriesInfo: PostSeriesInfo | null = null;
  if (rawSeries && rawSeries.posts.length > 0) {
    const chapters: SeriesChapterNavItem[] = rawSeries.posts.map((sp, idx) => {
      const ord = sp.seriesOrder ?? idx + 1;
      return {
        origId: sp.id,
        tlTweetId: sp.translations[0]?.tweetId,
        order: ord,
        label: sp.chapterLabel || `Ch. ${ord}`,
      };
    });

    const currIdx = chapters.findIndex(
      (ch) => ch.origId === post.originalPost.id,
    );
    const safeIdx = currIdx >= 0 ? currIdx : 0;

    seriesInfo = {
      id: rawSeries.id,
      slug: rawSeries.slug,
      title: rawSeries.title,
      jpTitle: rawSeries.jpTitle,
      isVerified: rawSeries.isVerified,
      currentOrder: post.originalPost.seriesOrder,
      currentLabel:
        post.originalPost.chapterLabel ||
        chapters[safeIdx]?.label ||
        `Ch. ${safeIdx + 1}`,
      currentIndex: safeIdx,
      totalChapters: chapters.length,
      prevChapter: safeIdx > 0 ? chapters[safeIdx - 1] : null,
      nextChapter:
        safeIdx < chapters.length - 1 ? chapters[safeIdx + 1] : null,
      chapters,
    };
  }

  const alternativeTranslations: AlternativeTranslationItem[] =
    post.originalPost.translations.map((tr) => ({
      id: tr.id,
      tweetId: tr.tweetId,
      language: tr.language,
      translatorHandle: tr.translator.handle,
      translatorName: tr.translator.name,
    }));

  return {
    post: {
      id: post.id,
      origId: post.originalPost.id,
      origTweetId: post.originalPost.tweetId,
      origTweetUrl: post.originalPost.tweetUrl,
      transId: post.tweetId,
      artistName: post.originalPost.artist.name,
      artistHandle: post.originalPost.artist.handle,
      translatorName: post.translator.handle,
      translatorDisplayName: post.translator.name,
      language: post.language,
      viewCount: post.viewCount ?? 0,
      tags: post.originalPost.tags.map((pt) => pt.tag),
      postedAt: post.postedAt ?? new Date(),
      origMediaUrls: post.originalPost.mediaUrls,
      transMediaUrls: stitchedTransMediaUrls,
      threadParts,
      alternativeTranslations,
      series: seriesInfo,
    },
    prevId,
    nextId,
  };
}
