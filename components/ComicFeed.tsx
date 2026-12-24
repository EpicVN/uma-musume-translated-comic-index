import { unstable_cache } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import Pagination from "@/components/Pagination";
import {
  getReaderFiles,
  toCubariCardSummary,
  type CubariData,
} from "@/lib/reader";
import { buildFeedWhereClause } from "@/lib/get-post";
import CubariGridCard from "./CubariGridCard";
import TweetGridClient from "./TweetGridClient";

const PAGE_SIZE = 20;

interface FilterQuery {
  page: number;
  q: string;
  tag: string;
  artist: string;
  translator: string;
  sort: string;
  type: string;
}

const getLatestChapterUpdate = (data: CubariData) =>
  Object.values(data.chapters).reduce((latest, chapter) => {
    const timestamp = Number(chapter.last_updated);
    return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest;
  }, 0);

// Lazily fetched & cached ONLY when user actually enters mode=cubari (0ms overhead on main X Feed!)
const getCachedCubariFiles = unstable_cache(
  async () => {
    const files = await getReaderFiles();
    return [...files].sort(
      (a, b) => getLatestChapterUpdate(b.data) - getLatestChapterUpdate(a.data),
    );
  },
  ["cubari-reader-files-v1"],
  { revalidate: 3600, tags: ["cubari-feed"] },
);

const getCachedPosts = (filter: FilterQuery) => {
  const cleanQuery = filter.q?.trim() || "";
  const cacheKey = `posts-v6-${filter.page}-${cleanQuery}-${filter.tag}-${filter.artist}-${filter.translator}-${filter.sort}-${filter.type}`;

  return unstable_cache(
    async () => {
      const { filterWhere: where } = buildFeedWhereClause({
        q: cleanQuery,
        tag: filter.tag,
        artist: filter.artist,
        translator: filter.translator,
        sort: filter.sort,
        type: filter.type,
      });

      let orderBy:
        | Prisma.TranslatedPostOrderByWithRelationInput
        | Prisma.TranslatedPostOrderByWithRelationInput[] = {
        postedAt: "desc",
      };

      if (filter.sort === "popular" || filter.sort === "trending") {
        orderBy = [{ viewCount: "desc" }, { postedAt: "desc" }];
      } else if (filter.sort === "oldest") orderBy = { postedAt: "asc" };
      else if (filter.sort === "orig_newest")
        orderBy = { originalPost: { postedAt: "desc" } };
      else if (filter.sort === "orig_oldest")
        orderBy = { originalPost: { postedAt: "asc" } };

      const [totalCount, posts] = await Promise.all([
        prisma.translatedPost.count({ where }),
        prisma.translatedPost.findMany({
          where,
          skip: (filter.page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
          orderBy,
          select: {
            id: true,
            tweetId: true,
            language: true,
            postedAt: true,
            mediaUrls: true,
            viewCount: true,
            translator: {
              select: { handle: true },
            },
            childParts: {
              orderBy: [{ partNumber: "asc" }, { postedAt: "asc" }],
              select: {
                mediaUrls: true,
              },
            },
            originalPost: {
              select: {
                id: true,
                tweetId: true,
                mediaUrls: true,
                chapterLabel: true,
                seriesOrder: true,
                artist: {
                  select: { name: true, handle: true },
                },
                tags: {
                  select: {
                    tag: {
                      select: {
                        id: true,
                        name: true,
                        slug: true,
                        jpName: true,
                        category: true,
                        colorCode: true,
                      },
                    },
                  },
                },
                series: {
                  select: {
                    title: true,
                    slug: true,
                  },
                },
              },
            },
          },
        }),
      ]);

      return { totalCount, posts };
    },
    [cacheKey],
    { revalidate: 60, tags: ["comics-feed"] },
  )();
};

interface ComicFeedProps {
  page?: string;
  q?: string;
  tag?: string;
  artist?: string;
  translator?: string;
  sort?: string;
  type?: string;
  mode?: string;
}

export default async function ComicFeed({
  page,
  q,
  tag,
  artist,
  translator,
  sort,
  type,
  mode,
}: ComicFeedProps) {
  const currentPage = Number(page) || 1;
  const searchQuery = q || "";
  const tagSlug = tag || "";
  const artistHandle = artist || "";
  const translatorHandle = translator || "";
  const sortOption = sort || "newest";
  const typeOption = type || "all";
  const modeOption = mode || "twitter";

  // 1. Cubari mode: skip PostgreSQL queries completely and fetch only cached GitHub Cubari list
  if (modeOption === "cubari") {
    const readerFiles = await getCachedCubariFiles();
    const lowerQuery = searchQuery.trim().toLowerCase();
    const cubariMatches =
      lowerQuery.length >= 2
        ? readerFiles.filter(
            (file) =>
              file.data.title.toLowerCase().includes(lowerQuery) ||
              file.data.description.toLowerCase().includes(lowerQuery) ||
              file.data.artist.toLowerCase().includes(lowerQuery) ||
              file.data.author.toLowerCase().includes(lowerQuery),
          )
        : readerFiles;

    const totalPagesCubari = Math.ceil(cubariMatches.length / PAGE_SIZE);
    const startIdx =
      cubariMatches.length > 0 ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
    const endIdx = Math.min(currentPage * PAGE_SIZE, cubariMatches.length);
    const pagedCubari = cubariMatches.slice(
      (currentPage - 1) * PAGE_SIZE,
      currentPage * PAGE_SIZE,
    );

    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5 px-1 text-xs text-[#7a93a8]">
          <span>
            Showing{" "}
            <strong className="text-white">
              {startIdx}–{endIdx}
            </strong>{" "}
            of{" "}
            <strong className="text-white">
              {cubariMatches.length.toLocaleString()}
            </strong>{" "}
            Cubari series
          </span>
          {totalPagesCubari > 1 && (
            <span className="font-semibold text-[#647b93]">
              Page {currentPage} / {totalPagesCubari}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 items-start">
          {pagedCubari.map((entry, index) => (
            <CubariGridCard
              key={entry.id}
              data={toCubariCardSummary(entry.data)}
              link={entry.cubariLink}
              priority={index < 4}
            />
          ))}
        </div>
        <Pagination currentPage={currentPage} totalPages={totalPagesCubari} />
      </>
    );
  }

  // 2. Twitter / X Feed mode: zero GitHub calls!
  const { totalCount, posts } = await getCachedPosts({
    page: currentPage,
    q: searchQuery,
    tag: tagSlug,
    artist: artistHandle,
    translator: translatorHandle,
    sort: sortOption,
    type: typeOption,
  });

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  if (posts.length === 0) {
    return (
      <div className="text-center py-20 bg-[#151f2e] rounded-2xl border border-[#1e2d42]">
        <p className="text-lg font-bold text-[#8ba0b2]">
          No translated comics matched your filters.
        </p>
        <p className="text-sm text-[#5a6f82] mt-1">
          Try removing a character filter or switching comic format back to All.
        </p>
      </div>
    );
  }

  const formattedPosts = posts.map((post) => {
    const childMedia = post.childParts.flatMap((cp) => cp.mediaUrls);
    const stitchedTransMedia = [...post.mediaUrls, ...childMedia];
    const partsCount = 1 + post.childParts.length;

    return {
      id: post.id,
      origId: post.originalPost.id,
      origTweetId: post.originalPost.tweetId,
      transId: post.tweetId,
      artistName: post.originalPost.artist.name,
      artistHandle: post.originalPost.artist.handle,
      translatorName: post.translator.handle,
      language: post.language,
      viewCount: post.viewCount ?? 0,
      tags: post.originalPost.tags
        .map((pt) => pt.tag)
        .sort((a, b) => {
          const aIsChar = a.category === "CHARACTER" ? 0 : 1;
          const bIsChar = b.category === "CHARACTER" ? 0 : 1;
          return aIsChar - bIsChar;
        }),
      postedAt: post.postedAt,
      // Only send cover image for Grid cards (full arrays are loaded in Reader)
      origMediaUrls: post.originalPost.mediaUrls.slice(0, 1),
      transMediaUrls: stitchedTransMedia,
      partsCount,
      seriesTitle: post.originalPost.series?.title || null,
      seriesSlug: post.originalPost.series?.slug || null,
      chapterLabel:
        post.originalPost.chapterLabel ||
        (post.originalPost.seriesOrder
          ? `Ch. ${post.originalPost.seriesOrder}`
          : null),
    };
  });

  const startItem = (currentPage - 1) * PAGE_SIZE + 1;
  const endItem = Math.min(currentPage * PAGE_SIZE, totalCount);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5 px-1 text-xs text-[#7a93a8]">
        <span>
          Showing{" "}
          <strong className="text-white">
            {startItem.toLocaleString()}–{endItem.toLocaleString()}
          </strong>{" "}
          of{" "}
          <strong className="text-white">{totalCount.toLocaleString()}</strong>{" "}
          translated comics
        </span>
        {totalPages > 1 && (
          <span className="font-semibold text-[#647b93]">
            Page {currentPage} / {totalPages}
          </span>
        )}
      </div>
      <TweetGridClient
        posts={formattedPosts}
        currentPage={currentPage}
        totalPages={totalPages}
      />
      <Pagination currentPage={currentPage} totalPages={totalPages} />
    </>
  );
}
