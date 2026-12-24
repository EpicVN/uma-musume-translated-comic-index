import Image from "next/image";
import Link from "next/link";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getSmallThumbnailUrl } from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";
import { formatCompactViews } from "@/lib/creator-url";

export interface TrendingItem {
  id: string;
  origId: string;
  transId: string;
  viewCount: number;
  artistName: string;
  translatorHandle: string;
  coverUrl: string | null;
  primaryTag: { name: string; slug: string; colorCode: string | null } | null;
}

export const getCachedTrendingComics = unstable_cache(
  async (): Promise<TrendingItem[]> => {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const selectFields = {
      id: true,
      tweetId: true,
      viewCount: true,
      mediaUrls: true,
      translator: { select: { handle: true } },
      originalPost: {
        select: {
          id: true,
          mediaUrls: true,
          artist: { select: { name: true } },
          tags: {
            where: { tag: { category: "CHARACTER" as const } },
            take: 1,
            select: {
              tag: { select: { name: true, slug: true, colorCode: true } },
            },
          },
        },
      },
    };

    const recentTop = await prisma.translatedPost.findMany({
      where: {
        parentPostId: null,
        viewCount: { gt: 0 },
        postedAt: { gte: thirtyDaysAgo },
      },
      orderBy: [{ viewCount: "desc" }, { postedAt: "desc" }],
      take: 5,
      select: selectFields,
    });

    let rows = recentTop;
    if (rows.length < 5) {
      const seenIds = new Set(rows.map((r) => r.id));
      const allTimeFallback = await prisma.translatedPost.findMany({
        where: {
          parentPostId: null,
          viewCount: { gt: 0 },
          ...(seenIds.size > 0 ? { id: { notIn: Array.from(seenIds) } } : {}),
        },
        orderBy: [{ viewCount: "desc" }, { postedAt: "desc" }],
        take: 5 - rows.length,
        select: selectFields,
      });
      rows = [...rows, ...allTimeFallback];
    }

    return rows.map((r) => {
      const rawCover =
        r.mediaUrls[0] || r.originalPost.mediaUrls[0] || null;
      return {
        id: r.id,
        origId: r.originalPost.id,
        transId: r.tweetId,
        viewCount: r.viewCount,
        artistName: r.originalPost.artist.name,
        translatorHandle: r.translator.handle,
        coverUrl: rawCover ? getSmallThumbnailUrl(rawCover) : null,
        primaryTag: r.originalPost.tags[0]?.tag || null,
      };
    });
  },
  ["trending-comics-strip-v2"],
  { revalidate: 180, tags: ["comics-feed"] },
);

const RANK_STYLES = [
  "from-amber-300 to-amber-500 text-[#0b1622] shadow-[0_0_12px_rgba(251,191,36,0.5)]",
  "from-slate-200 to-slate-400 text-[#0b1622]",
  "from-orange-300 to-amber-700 text-white",
  "from-[#1e2d42] to-[#152236] text-[#cbd5e1] border border-white/15",
  "from-[#1e2d42] to-[#152236] text-[#cbd5e1] border border-white/15",
];

export default async function TrendingComicsStrip({
  items: prefetchedItems,
}: {
  items?: TrendingItem[];
} = {}) {
  const items = prefetchedItems ?? (await getCachedTrendingComics());
  if (items.length === 0) return null;

  const desktopColsClass =
    items.length <= 1
      ? "sm:grid-cols-1"
      : items.length === 2
        ? "sm:grid-cols-2"
        : items.length === 3
          ? "sm:grid-cols-3"
          : items.length === 4
            ? "sm:grid-cols-2 lg:grid-cols-4"
            : "sm:grid-cols-2 lg:grid-cols-5";

  return (
    <section className="xmas-surface rounded-2xl bg-[#0e1826]/85 border border-[#1d2e44] p-3 sm:px-4 sm:py-3.5 mb-5 shadow-md">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-sm leading-none">🔥</span>
          <h2 className="text-[11px] sm:text-xs font-black uppercase tracking-widest text-white">
            Trending Comics
          </h2>
          <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[9px] font-black uppercase tracking-wider">
            Most Read
          </span>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-bold">
          <Link
            href="/?sort=popular"
            className="text-amber-300 hover:text-amber-200 hover:underline transition-colors"
          >
            Most Popular →
          </Link>
        </div>
      </div>

      <div
        className={`flex sm:grid ${desktopColsClass} gap-2.5 overflow-x-auto pb-1 scrollbar-none`}
      >
        {items.map((item, idx) => {
          const href = `/post/${item.origId}?tl=${encodeURIComponent(item.transId)}&sort=popular`;
          const tagAccent = item.primaryTag
            ? getCharacterColor(item.primaryTag.slug, item.primaryTag.colorCode)
            : null;
          const cleanTl = item.translatorHandle.startsWith("@")
            ? item.translatorHandle
            : `@${item.translatorHandle}`;

          return (
            <Link
              key={item.id}
              href={href}
              scroll={false}
              prefetch={false}
              className="group relative flex items-center gap-2.5 min-w-[215px] sm:min-w-0 rounded-xl bg-[#09121e]/90 hover:bg-[#122236] border border-white/8 hover:border-amber-400/45 p-2 transition-all shrink-0 sm:shrink"
            >
              {/* Rank Podium Badge */}
              <span
                className={`absolute -top-1.5 -left-1.5 z-10 w-5 h-5 rounded-full bg-linear-to-br text-[10px] font-black flex items-center justify-center shadow ${
                  RANK_STYLES[idx] || RANK_STYLES[4]
                }`}
              >
                {idx + 1}
              </span>

              {/* Cover Thumb */}
              <div className="relative w-11 h-14 rounded-lg overflow-hidden bg-[#152336] shrink-0">
                {item.coverUrl ? (
                  <Image
                    src={item.coverUrl}
                    alt={item.artistName}
                    fill
                    unoptimized
                    referrerPolicy="no-referrer"
                    className="object-cover object-top group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-[#526982]">
                    📖
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                <div className="text-xs font-bold text-white group-hover:text-amber-200 truncate transition-colors">
                  {item.artistName}
                </div>
                <div className="text-[10px] text-[#7a93a8] truncate">
                  {cleanTl}
                </div>
                <div className="flex items-center justify-between gap-1.5 mt-0.5">
                  {item.primaryTag && tagAccent ? (
                    <span
                      style={{
                        color: tagAccent,
                        borderColor: `${tagAccent}45`,
                        backgroundColor: `${tagAccent}16`,
                      }}
                      className="px-1.5 py-0.5 rounded border text-[8px] font-black uppercase tracking-wider truncate max-w-[92px]"
                    >
                      {item.primaryTag.name}
                    </span>
                  ) : (
                    <span className="text-[9px] text-[#5c748c]">Uma Musume</span>
                  )}

                  <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-amber-300 shrink-0">
                    <span className="text-[9px]">👁</span>
                    {formatCompactViews(item.viewCount)}
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
