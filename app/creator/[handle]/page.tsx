import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { unstable_cache } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import Header from "@/components/Header";
import SnowCapOverlay from "@/components/SnowCapOverlay";
import FollowCreatorButton from "@/components/FollowCreatorButton";
import CopyProfileButton from "@/components/CopyProfileButton";
import TweetGridClient from "@/components/TweetGridClient";
import Pagination from "@/components/Pagination";
import { getThumbnailUrl } from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";
import { cleanCreatorHandle, formatCompactViews } from "@/lib/creator-url";

export const revalidate = 120;

const PAGE_SIZE = 20;

interface PageProps {
  params: Promise<{ handle: string }>;
  searchParams: Promise<{
    tab?: string;
    sort?: string;
    tag?: string;
    page?: string;
  }>;
}

const getCachedCreatorOverview = (rawHandle: string) => {
  const clean = cleanCreatorHandle(decodeURIComponent(rawHandle));
  const lower = clean.toLowerCase();

  return unstable_cache(
    async () => {
      if (!clean) return null;

      const candidates = await prisma.creator.findMany({
        where: {
          OR: [
            { handle: { equals: clean, mode: "insensitive" } },
            { handle: { equals: `@${clean}`, mode: "insensitive" } },
          ],
        },
        select: {
          id: true,
          handle: true,
          name: true,
          avatarUrl: true,
          profileUrl: true,
          role: true,
          createdAt: true,
          _count: {
            select: { originalPosts: true, translatedPosts: true },
          },
        },
      });

      if (candidates.length === 0) return null;

      // Prefer canonical @handle row and the row with the most linked comics
      candidates.sort((a, b) => {
        const aTotal = a._count.originalPosts + a._count.translatedPosts;
        const bTotal = b._count.originalPosts + b._count.translatedPosts;
        if (aTotal !== bTotal) return bTotal - aTotal;
        const aAt = a.handle.startsWith("@") ? 1 : 0;
        const bAt = b.handle.startsWith("@") ? 1 : 0;
        return bAt - aAt;
      });
      const creator = candidates[0];

      const [
        drawnCount,
        translatedCount,
        viewsAgg,
        seriesList,
        topTagCounts,
        latestPost,
      ] = await Promise.all([
        prisma.translatedPost.count({
          where: {
            parentPostId: null,
            originalPost: { artistId: creator.id },
          },
        }),
        prisma.translatedPost.count({
          where: {
            parentPostId: null,
            translatorId: creator.id,
          },
        }),
        prisma.translatedPost.aggregate({
          where: {
            parentPostId: null,
            OR: [
              { translatorId: creator.id },
              { originalPost: { artistId: creator.id } },
            ],
          },
          _sum: { viewCount: true },
        }),
        prisma.series.findMany({
          where: {
            artistId: creator.id,
            posts: {
              some: {
                parentPostId: null,
                translations: { some: { parentPostId: null } },
              },
            },
          },
          orderBy: { updatedAt: "desc" },
          take: 8,
          select: {
            id: true,
            slug: true,
            title: true,
            coverUrl: true,
            isVerified: true,
            posts: {
              where: {
                parentPostId: null,
                translations: { some: { parentPostId: null } },
              },
              orderBy: [{ seriesOrder: "asc" }, { postedAt: "asc" }],
              select: {
                id: true,
                mediaUrls: true,
                translations: {
                  where: { parentPostId: null },
                  orderBy: { postedAt: "desc" },
                  take: 1,
                  select: { mediaUrls: true },
                },
              },
            },
          },
        }),
        prisma.postTag.groupBy({
          by: ["tagId"],
          where: {
            tag: { slug: { not: "umamusume" } },
            post: {
              parentPostId: null,
              OR: [
                { artistId: creator.id },
                {
                  translations: {
                    some: { parentPostId: null, translatorId: creator.id },
                  },
                },
              ],
            },
          },
          _count: { tagId: true },
          orderBy: { _count: { tagId: "desc" } },
          take: 8,
        }),
        prisma.translatedPost.findFirst({
          where: {
            parentPostId: null,
            OR: [
              { translatorId: creator.id },
              { originalPost: { artistId: creator.id } },
            ],
          },
          orderBy: { postedAt: "desc" },
          select: {
            mediaUrls: true,
            originalPost: { select: { mediaUrls: true } },
          },
        }),
      ]);

      const tagIds = topTagCounts.map((t) => t.tagId);
      const tagRows =
        tagIds.length > 0
          ? await prisma.tag.findMany({
              where: { id: { in: tagIds } },
              select: { id: true, slug: true, name: true, colorCode: true },
            })
          : [];
      const tagById = new Map(tagRows.map((t) => [t.id, t]));
      const topUmas = topTagCounts
        .map((row) => {
          const t = tagById.get(row.tagId);
          if (!t) return null;
          return {
            slug: t.slug,
            name: t.name,
            colorCode: t.colorCode,
            count: row._count.tagId,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const formattedSeries = seriesList
        .filter((s) => s.posts.length >= 2 || s.isVerified)
        .map((s) => {
          const first = s.posts[0];
          const rawCover =
            s.coverUrl ||
            first?.translations[0]?.mediaUrls?.[0] ||
            first?.mediaUrls?.[0] ||
            null;
          return {
            id: s.id,
            slug: s.slug,
            title: s.title,
            isVerified: s.isVerified,
            chapterCount: s.posts.length,
            coverThumb: rawCover ? getThumbnailUrl(rawCover) : null,
          };
        });

      const rawLatestCover =
        latestPost?.mediaUrls?.[0] ||
        latestPost?.originalPost?.mediaUrls?.[0] ||
        null;

      const resolvedRole: "ARTIST" | "TRANSLATOR" | "BOTH" =
        drawnCount > 0 && translatedCount > 0
          ? "BOTH"
          : translatedCount > 0 && drawnCount === 0
            ? "TRANSLATOR"
            : creator.role;

      return {
        id: creator.id,
        handle: cleanCreatorHandle(creator.handle),
        rawHandle: creator.handle,
        name: creator.name,
        avatarUrl: creator.avatarUrl,
        profileUrl: creator.profileUrl,
        role: resolvedRole,
        drawnCount,
        translatedCount,
        totalViews: viewsAgg._sum.viewCount ?? 0,
        series: formattedSeries,
        topUmas,
        coverImage: rawLatestCover ? getThumbnailUrl(rawLatestCover) : null,
      };
    },
    [`creator-overview-v2-${lower}`],
    { revalidate: 120, tags: ["comics-feed"] },
  )();
};

const getCachedCreatorComics = (params: {
  creatorId: string;
  roleTab: "all" | "artist" | "translator";
  tagSlug: string;
  sort: string;
  page: number;
}) => {
  const cacheKey = `creator-comics-v1-${params.creatorId}-${params.roleTab}-${params.tagSlug}-${params.sort}-${params.page}`;

  return unstable_cache(
    async () => {
      const where: Prisma.TranslatedPostWhereInput = {
        parentPostId: null,
      };

      if (params.roleTab === "artist") {
        where.originalPost = { artistId: params.creatorId };
      } else if (params.roleTab === "translator") {
        where.translatorId = params.creatorId;
      } else {
        where.OR = [
          { translatorId: params.creatorId },
          { originalPost: { artistId: params.creatorId } },
        ];
      }

      if (params.tagSlug) {
        where.AND = [
          {
            originalPost: {
              tags: { some: { tag: { slug: params.tagSlug } } },
            },
          },
        ];
      }

      let orderBy:
        | Prisma.TranslatedPostOrderByWithRelationInput
        | Prisma.TranslatedPostOrderByWithRelationInput[] = {
        postedAt: "desc",
      };

      if (params.sort === "popular") {
        orderBy = [{ viewCount: "desc" }, { postedAt: "desc" }];
      } else if (params.sort === "oldest") {
        orderBy = { postedAt: "asc" };
      }

      const [totalCount, posts] = await Promise.all([
        prisma.translatedPost.count({ where }),
        prisma.translatedPost.findMany({
          where,
          skip: (params.page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
          orderBy,
          select: {
            id: true,
            tweetId: true,
            language: true,
            postedAt: true,
            mediaUrls: true,
            viewCount: true,
            translator: { select: { handle: true } },
            childParts: {
              orderBy: [{ partNumber: "asc" }, { postedAt: "asc" }],
              select: { mediaUrls: true },
            },
            originalPost: {
              select: {
                id: true,
                tweetId: true,
                mediaUrls: true,
                chapterLabel: true,
                seriesOrder: true,
                artist: { select: { name: true, handle: true } },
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
                series: { select: { title: true, slug: true } },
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

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const { handle } = await props.params;
  const creator = await getCachedCreatorOverview(handle);

  if (!creator) {
    return { title: "Creator Not Found" };
  }

  const roleText =
    creator.role === "BOTH"
      ? "Artist & Translator"
      : creator.role === "TRANSLATOR"
        ? "Comic Translator"
        : "Original Comic Artist";

  const totalWorks =
    creator.role === "BOTH"
      ? creator.drawnCount + creator.translatedCount
      : Math.max(creator.drawnCount, creator.translatedCount);

  const description = `Browse ${totalWorks} Uma Musume comic(s) by ${creator.name} (@${creator.handle}) — ${roleText} on A Certain Umazing Index.`;

  return {
    title: `${creator.name} (@${creator.handle}) — ${roleText}`,
    description,
    openGraph: {
      title: `${creator.name} (@${creator.handle}) | Umazing Index`,
      description,
      type: "profile",
      images: creator.coverImage
        ? [{ url: creator.coverImage, alt: creator.name }]
        : [],
    },
    twitter: {
      card: "summary_large_image",
      title: `${creator.name} (@${creator.handle})`,
      description,
      images: creator.coverImage ? [creator.coverImage] : [],
    },
  };
}

export default async function CreatorProfilePage(props: PageProps) {
  const [{ handle }, searchParams] = await Promise.all([
    props.params,
    props.searchParams,
  ]);

  const creator = await getCachedCreatorOverview(handle);
  if (!creator) {
    return notFound();
  }

  const rawTab = typeof searchParams.tab === "string" ? searchParams.tab : "";
  const effectiveTab: "all" | "artist" | "translator" =
    creator.role === "BOTH"
      ? rawTab === "artist" || rawTab === "translator"
        ? rawTab
        : "all"
      : creator.role === "TRANSLATOR"
        ? "translator"
        : "artist";

  const sort =
    searchParams.sort === "popular" || searchParams.sort === "oldest"
      ? searchParams.sort
      : "newest";
  const tagSlug =
    typeof searchParams.tag === "string" ? searchParams.tag.trim() : "";
  const currentPage = Math.max(1, Number(searchParams.page) || 1);

  const { totalCount, posts } = await getCachedCreatorComics({
    creatorId: creator.id,
    roleTab: effectiveTab,
    tagSlug,
    sort,
    page: currentPage,
  });

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const formattedPosts = posts.map((post) => {
    const childMedia = post.childParts.flatMap((cp) => cp.mediaUrls);
    const stitchedTransMedia = [...post.mediaUrls, ...childMedia];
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
      tags: post.originalPost.tags.map((pt) => pt.tag),
      postedAt: post.postedAt,
      origMediaUrls: post.originalPost.mediaUrls.slice(0, 1),
      transMediaUrls: stitchedTransMedia,
      partsCount: 1 + post.childParts.length,
      seriesTitle: post.originalPost.series?.title || null,
      seriesSlug: post.originalPost.series?.slug || null,
      chapterLabel:
        post.originalPost.chapterLabel ||
        (post.originalPost.seriesOrder
          ? `Ch. ${post.originalPost.seriesOrder}`
          : null),
    };
  });

  const basePath = `/creator/${encodeURIComponent(creator.handle)}`;
  const buildCreatorUrl = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    const nextTab = overrides.tab !== undefined ? overrides.tab : effectiveTab;
    const nextSort = overrides.sort !== undefined ? overrides.sort : sort;
    const nextTag = overrides.tag !== undefined ? overrides.tag : tagSlug;
    if (creator.role === "BOTH" && nextTab && nextTab !== "all") {
      params.set("tab", nextTab);
    }
    if (nextSort && nextSort !== "newest") params.set("sort", nextSort);
    if (nextTag) params.set("tag", nextTag);
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const isPixivProfile = creator.profileUrl.includes("pixiv.net");
  const isExternalLinkable =
    creator.profileUrl &&
    (creator.profileUrl.startsWith("https://") ||
      creator.profileUrl.startsWith("http://"));

  const totalIndexedWorks =
    creator.role === "BOTH"
      ? creator.drawnCount + creator.translatedCount
      : Math.max(creator.drawnCount, creator.translatedCount);

  const initials = (creator.name || creator.handle)
    .replace(/^@/, "")
    .slice(0, 2)
    .toUpperCase();

  const activeUmaObj = creator.topUmas.find((u) => u.slug === tagSlug);

  return (
    <main className="xmas-page-main min-h-screen bg-[#0b1622] bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-[#162945] via-[#0b1622] to-[#0b1622] text-[#bcbedc] px-3 sm:px-8 md:px-12 py-4 sm:py-6 relative overflow-hidden">
      <div className="default-bg-glow absolute top-[-10%] left-[-5%] w-96 h-96 bg-[#f43f5e] opacity-[0.04] blur-[120px] rounded-full pointer-events-none" />
      <div className="default-bg-glow absolute top-[-10%] right-[-5%] w-96 h-96 bg-[#eab308] opacity-[0.04] blur-[120px] rounded-full pointer-events-none" />

      <Header />

      {/* Breadcrumb */}
      <div className="mb-4 flex items-center gap-2 text-xs font-bold text-[#8ba0b2]">
        <Link href="/" className="hover:text-[#3db4f2] transition">
          ← All Comics
        </Link>
        <span className="text-[#475569]">/</span>
        <span className="text-[#94a3b8]">Creator</span>
        <span className="text-[#475569]">/</span>
        <span className="text-white truncate">@{creator.handle}</span>
      </div>

      {/* ================= CREATOR HERO PROFILE CARD ================= */}
      <section className="xmas-filter-bar relative bg-[#0f1827]/85 backdrop-blur-xl border border-[#223650] rounded-3xl p-5 sm:p-7 mb-7 shadow-[0_14px_40px_rgba(0,0,0,0.45)]">
        <SnowCapOverlay />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Left Identity */}
          <div className="flex items-start sm:items-center gap-4 sm:gap-5 min-w-0">
            {/* Avatar / Monogram */}
            <div
              className={`relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shrink-0 border-2 shadow-xl flex items-center justify-center ${
                creator.role === "TRANSLATOR"
                  ? "border-amber-400/60 bg-linear-to-br from-amber-500/25 via-[#162336] to-orange-500/20"
                  : creator.role === "BOTH"
                    ? "border-pink-400/60 bg-linear-to-br from-rose-500/25 via-[#162336] to-amber-400/25"
                    : "border-rose-400/60 bg-linear-to-br from-rose-500/25 via-[#162336] to-sky-500/20"
              }`}
            >
              {creator.avatarUrl ? (
                <Image
                  src={creator.avatarUrl}
                  alt={creator.name}
                  fill
                  unoptimized
                  referrerPolicy="no-referrer"
                  className="object-cover"
                />
              ) : (
                <span className="text-xl sm:text-2xl font-black text-white tracking-wider">
                  {initials}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                {creator.role === "BOTH" ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-linear-to-r from-rose-500/25 to-amber-500/25 border border-amber-400/45 text-amber-100 text-[10px] font-black uppercase tracking-widest">
                    ✨ Artist &amp; Translator
                  </span>
                ) : creator.role === "TRANSLATOR" ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/45 text-amber-200 text-[10px] font-black uppercase tracking-widest">
                    💬 Translator
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/45 text-rose-200 text-[10px] font-black uppercase tracking-widest">
                    🎨 Original Artist
                  </span>
                )}

                <span className="text-xs font-bold text-[#7fa0be]">
                  @{creator.handle}
                </span>
              </div>

              <h1 className="text-xl sm:text-3xl font-black text-white tracking-tight truncate">
                {creator.name}
              </h1>

              {/* Stats Row */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {creator.drawnCount > 0 && (
                  <span className="px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 text-[11px] font-bold text-[#e2e8f0]">
                    🎨{" "}
                    <strong className="text-white">
                      {creator.drawnCount.toLocaleString()}
                    </strong>{" "}
                    Drawn
                  </span>
                )}
                {creator.translatedCount > 0 && (
                  <span className="px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 text-[11px] font-bold text-[#e2e8f0]">
                    💬{" "}
                    <strong className="text-white">
                      {creator.translatedCount.toLocaleString()}
                    </strong>{" "}
                    Translated
                  </span>
                )}
                {creator.series.length > 0 && (
                  <span className="px-2.5 py-1 rounded-xl bg-amber-500/10 border border-amber-400/30 text-[11px] font-bold text-amber-200">
                    📚 {creator.series.length} Series
                  </span>
                )}
                {creator.totalViews > 0 && (
                  <span className="px-2.5 py-1 rounded-xl bg-sky-500/10 border border-sky-400/30 text-[11px] font-bold text-sky-200">
                    👁 {formatCompactViews(creator.totalViews)} Views
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Actions: Follow + Share + External X/Pixiv */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <FollowCreatorButton
              creator={{
                handle: creator.handle,
                name: creator.name,
                role: creator.role,
                avatarUrl: creator.avatarUrl || undefined,
                coverImage: creator.coverImage || undefined,
                comicsCount: totalIndexedWorks,
              }}
            />

            <CopyProfileButton handle={creator.handle} />

            {isExternalLinkable && (
              <a
                href={creator.profileUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all ${
                  isPixivProfile
                    ? "bg-[#0096fa]/15 hover:bg-[#0096fa]/25 border-[#0096fa]/45 text-[#7dd3fc]"
                    : "bg-white/6 hover:bg-white/14 border-white/12 hover:border-white/30 text-white"
                }`}
              >
                <span>{isPixivProfile ? "🎨 Pixiv" : "𝕏 Profile"}</span>
                <span>↗</span>
              </a>
            )}
          </div>
        </div>

        {/* Top Featured Umas Strip */}
        {creator.topUmas.length > 0 && (
          <div className="mt-5 pt-4 border-t border-white/10">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="text-[10px] font-black uppercase tracking-widest text-[#7f9bb5]">
                {creator.role === "TRANSLATOR"
                  ? "Most Translated Umamusume"
                  : "Most Featured Umamusume"}
              </span>
              {tagSlug && (
                <Link
                  href={buildCreatorUrl({ tag: "" })}
                  className="text-[11px] font-bold text-[#3db4f2] hover:underline"
                >
                  Clear character filter ✕
                </Link>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {creator.topUmas.map((uma) => {
                const accent = getCharacterColor(uma.slug, uma.colorCode);
                const active = tagSlug === uma.slug;
                return (
                  <Link
                    key={uma.slug}
                    href={buildCreatorUrl({ tag: active ? "" : uma.slug })}
                    style={{
                      borderColor: active ? accent : `${accent}55`,
                      backgroundColor: active ? `${accent}33` : `${accent}16`,
                      color: active ? "#ffffff" : accent,
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold transition-all hover:brightness-125"
                  >
                    <span>{uma.name}</span>
                    <span className="text-[10px] opacity-80 bg-black/25 px-1.5 py-0.2 rounded-full">
                      {uma.count}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ================= SERIES BY THIS CREATOR ================= */}
      {creator.series.length > 0 && (
        <section className="mb-8">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-widest text-amber-200 flex items-center gap-2">
              <span>📚</span>
              <span>Series by {creator.name}</span>
              <span className="text-[11px] text-[#7f9bb5] font-bold">
                ({creator.series.length})
              </span>
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {creator.series.map((s) => (
              <Link
                key={s.id}
                href={`/series/${s.slug}`}
                className="xmas-comic-card group relative flex items-center gap-3 p-2.5 rounded-2xl bg-[#0e1928]/85 hover:bg-[#132438] border border-[#1f344e] hover:border-amber-400/55 transition-all"
              >
                <div className="relative w-12 h-16 rounded-xl overflow-hidden bg-[#050b14] shrink-0 border border-white/10">
                  {s.coverThumb ? (
                    <Image
                      src={s.coverThumb}
                      alt={s.title}
                      fill
                      unoptimized
                      referrerPolicy="no-referrer"
                      className="object-cover object-top group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-[#64748b]">
                      📚
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-black text-white group-hover:text-amber-200 line-clamp-2 transition-colors">
                    {s.title}
                  </div>
                  <div className="text-[10px] font-bold text-amber-300/90 mt-1">
                    {s.chapterCount} Chapters →
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ================= ROLE TABS + SORT BAR ================= */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 px-1">
        <div className="flex flex-wrap items-center gap-2">
          {creator.role === "BOTH" && (
            <div className="inline-flex items-center p-1 rounded-xl bg-[#0a1320] border border-[#1e324a] gap-1">
              {[
                { key: "all", label: `All (${totalIndexedWorks})` },
                { key: "artist", label: `🎨 Drawn (${creator.drawnCount})` },
                {
                  key: "translator",
                  label: `💬 Translated (${creator.translatedCount})`,
                },
              ].map((t) => (
                <Link
                  key={t.key}
                  href={buildCreatorUrl({ tab: t.key })}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition ${
                    effectiveTab === t.key
                      ? "bg-[#3db4f2] text-white shadow-sm"
                      : "text-[#8ba0b2] hover:text-white"
                  }`}
                >
                  {t.label}
                </Link>
              ))}
            </div>
          )}

          <span className="text-xs text-[#7a93a8]">
            Showing{" "}
            <strong className="text-white">{totalCount.toLocaleString()}</strong>{" "}
            comic{totalCount === 1 ? "" : "s"}
            {activeUmaObj ? (
              <>
                {" "}
                featuring{" "}
                <strong className="text-white">{activeUmaObj.name}</strong>
              </>
            ) : null}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-black uppercase tracking-wider text-[#64748b] mr-1">
            Sort:
          </span>
          {[
            { key: "newest", label: "Newest" },
            { key: "popular", label: "🔥 Popular" },
            { key: "oldest", label: "Oldest" },
          ].map((opt) => (
            <Link
              key={opt.key}
              href={buildCreatorUrl({ sort: opt.key })}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                sort === opt.key
                  ? "bg-[#3db4f2]/20 border-[#3db4f2]/60 text-[#7dd3fc]"
                  : "bg-[#0b1622] border-[#1e2d42] text-[#8ba0b2] hover:text-white"
              }`}
            >
              {opt.label}
            </Link>
          ))}
        </div>
      </div>

      {/* ================= PAGINATED COMIC GRID ================= */}
      {formattedPosts.length === 0 ? (
        <div className="text-center py-20 bg-[#0f1724]/70 rounded-3xl border border-[#1e2d42]">
          <p className="text-base font-bold text-[#9ab3cc]">
            No translated comics found for this filter.
          </p>
          {tagSlug && (
            <Link
              href={buildCreatorUrl({ tag: "" })}
              className="inline-block mt-4 px-4 py-2 rounded-xl bg-[#3db4f2]/20 border border-[#3db4f2]/45 text-xs font-bold text-white hover:bg-[#3db4f2]/30 transition"
            >
              Show all comics by {creator.name}
            </Link>
          )}
        </div>
      ) : (
        <Suspense fallback={null}>
          <TweetGridClient
            posts={formattedPosts}
            currentPage={currentPage}
            totalPages={totalPages}
            disableHideRead
          />
          <Pagination currentPage={currentPage} totalPages={totalPages} />
        </Suspense>
      )}
    </main>
  );
}
