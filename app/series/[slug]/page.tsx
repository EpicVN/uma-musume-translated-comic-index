import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import Header from "@/components/Header";
import TweetGridCard from "@/components/TweetGridCard";
import SeriesProgressBanner from "@/components/SeriesProgressBanner";
import FollowSeriesButton from "@/components/FollowSeriesButton";
import SnowCapOverlay from "@/components/SnowCapOverlay";
import { getThumbnailUrl } from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";
import { getCreatorHref } from "@/lib/creator-url";

export const revalidate = 60;

interface Props {
  params: Promise<{ slug: string }>;
}

async function getSeriesDetail(slug: string) {
  const decodedSlug = decodeURIComponent(slug);
  const series = await prisma.series.findUnique({
    where: { slug: decodedSlug },
    include: {
      artist: true,
      posts: {
        where: {
          parentPostId: null,
          translations: { some: { parentPostId: null } },
        },
        orderBy: [{ seriesOrder: "asc" }, { postedAt: "asc" }],
        include: {
          artist: true,
          tags: { include: { tag: true } },
          translations: {
            where: { parentPostId: null },
            orderBy: { postedAt: "desc" },
            include: {
              translator: true,
              childParts: {
                orderBy: [{ partNumber: "asc" }, { postedAt: "asc" }],
                select: { mediaUrls: true, partNumber: true },
              },
            },
          },
        },
      },
    },
  });

  return series;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slug } = await props.params;
  const series = await getSeriesDetail(slug);

  if (!series) {
    return {
      title: "Series Not Found",
    };
  }

  const firstPost = series.posts[0];
  const coverImage =
    series.coverUrl ||
    firstPost?.translations[0]?.mediaUrls?.[0] ||
    firstPost?.mediaUrls?.[0];
  const artistName = series.artist?.name || "Unknown Artist";
  const description = `Read all ${series.posts.length} translated chapter(s) of "${series.title}" by ${artistName} on A Certain Umazing Index.`;

  return {
    title: `${series.title} (${series.posts.length} Chapters)`,
    description,
    openGraph: {
      title: `${series.title} | Uma Musume Comic Series`,
      description,
      type: "website",
      images: coverImage ? [{ url: coverImage, alt: series.title }] : [],
    },
    twitter: {
      card: "summary_large_image",
      title: `${series.title} (${series.posts.length} Chapters)`,
      description,
      images: coverImage ? [coverImage] : [],
    },
  };
}

export default async function SeriesDetailPage(props: Props) {
  const { slug } = await props.params;
  const series = await getSeriesDetail(slug);

  if (!series) {
    return notFound();
  }

  const firstPost = series.posts[0];
  const rawCover =
    series.coverUrl ||
    firstPost?.translations[0]?.mediaUrls?.[0] ||
    firstPost?.mediaUrls?.[0] ||
    null;
  const coverThumb = rawCover ? getThumbnailUrl(rawCover) : null;

  // Collect all unique character tags appearing across chapters
  const charMap = new Map<
    string,
    { id: string; name: string; slug: string; colorCode: string | null; count: number }
  >();

  const chaptersForClient = series.posts.map((origPost, idx) => {
    const primaryTl = origPost.translations[0];
    const childMedia = primaryTl
      ? primaryTl.childParts.flatMap((cp) => cp.mediaUrls)
      : [];
    const stitchedMedia = primaryTl
      ? [...primaryTl.mediaUrls, ...childMedia]
      : [];

    for (const pt of origPost.tags) {
      const existing = charMap.get(pt.tag.slug);
      if (existing) existing.count++;
      else charMap.set(pt.tag.slug, { ...pt.tag, count: 1 });
    }

    const ord = origPost.seriesOrder ?? idx + 1;
    const label = origPost.chapterLabel || `Ch. ${ord}`;

    return {
      origPost,
      primaryTl,
      stitchedMedia,
      pageCount: stitchedMedia.length || origPost.mediaUrls.length,
      partsCount: primaryTl ? 1 + primaryTl.childParts.length : 1,
      order: ord,
      label,
    };
  });

  const totalSeriesPages = chaptersForClient.reduce(
    (sum, c) => sum + c.pageCount,
    0,
  );

  const featuredCharacters = Array.from(charMap.values()).sort(
    (a, b) => b.count - a.count,
  );

  return (
    <main className="xmas-page-main min-h-screen bg-[#0b1622] bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-[#162945] via-[#0b1622] to-[#0b1622] text-[#bcbedc] px-3 sm:px-8 md:px-12 py-4 sm:py-6 relative overflow-hidden">
      <Header activeNav="series" />

      {/* Breadcrumb */}
      <div className="mb-4 flex items-center gap-2 text-xs font-bold text-[#8ba0b2]">
        <Link href="/series" className="hover:text-[#fbbf24] transition">
          ← All Series
        </Link>
        <span className="text-[#475569]">/</span>
        <span className="text-white truncate">{series.title}</span>
      </div>

      {/* Series Hero Card */}
      <section className="xmas-filter-bar relative bg-[#0f1724]/80 backdrop-blur-xl border border-[#f59e0b]/30 rounded-3xl p-4 sm:p-7 mb-8 shadow-[0_12px_40px_rgba(0,0,0,0.45)] flex flex-col md:flex-row gap-5 sm:gap-7">
        <SnowCapOverlay />
        {/* Cover Art */}
        <div className="relative w-40 sm:w-48 aspect-3/4 rounded-2xl overflow-hidden border border-[#27364b] bg-[#050b14] shrink-0 mx-auto md:mx-0 shadow-2xl">
          {coverThumb ? (
            <Image
              src={coverThumb}
              alt={series.title}
              fill
              sizes="200px"
              priority
              referrerPolicy="no-referrer"
              unoptimized
              className="object-cover object-top"
            />
          ) : (
            <div className="flex items-center justify-center w-full h-full text-xs text-[#64748b]">
              No Cover
            </div>
          )}
        </div>

        {/* Metadata & Continue Reading CTA */}
        <div className="flex-1 flex flex-col justify-between gap-4 min-w-0">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#f59e0b]/20 border border-[#f59e0b]/45 text-[#fbbf24] text-[10px] font-black uppercase tracking-widest">
                {series.status}
              </span>
              {series.isVerified && (
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-black uppercase tracking-widest">
                  ✓ Verified Series
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-[#cbd5e1] text-[10px] font-bold">
                {chaptersForClient.length} Chapters · {totalSeriesPages} Pages
              </span>
            </div>

            <h1 className="text-xl sm:text-3xl font-black text-white leading-tight">
              {series.title}
            </h1>

            {series.jpTitle && series.jpTitle !== series.title && (
              <p className="text-xs sm:text-sm font-semibold text-[#8ba0b2]">
                {series.jpTitle}
              </p>
            )}

            {series.artist && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[9px] font-black tracking-widest bg-linear-to-r from-[#f43f5e] to-[#be123c] text-white px-2 py-0.5 rounded">
                  ARTIST
                </span>
                <Link
                  href={
                    getCreatorHref(series.artist.handle) ||
                    `/?artist=${encodeURIComponent(series.artist.handle)}`
                  }
                  className="text-sm font-bold text-white hover:text-[#f43f5e] transition"
                >
                  {series.artist.name}
                </Link>
              </div>
            )}

            {series.description && (
              <p className="text-xs sm:text-sm text-[#94a3b8] leading-relaxed max-w-3xl pt-1">
                {series.description}
              </p>
            )}

            {/* Featured Characters across this Series */}
            {featuredCharacters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2">
                {featuredCharacters.map((tag) => {
                  const accent = getCharacterColor(tag.slug, tag.colorCode);
                  return (
                    <Link
                      key={tag.id}
                      href={`/?tag=${encodeURIComponent(tag.slug)}`}
                      style={{
                        backgroundColor: `${accent}1c`,
                        borderColor: `${accent}55`,
                        color: accent,
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold hover:brightness-125 transition"
                    >
                      <span>#{tag.name}</span>
                      <span className="text-[9px] opacity-70">
                        ({tag.count})
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <SeriesProgressBanner
              chapters={chaptersForClient.map((c) => ({
                origId: c.origPost.id,
                tlTweetId: c.primaryTl?.tweetId,
                label: c.label,
                order: c.order,
              }))}
            />
            <FollowSeriesButton
              series={{
                slug: series.slug,
                title: series.title,
                coverImage:
                  series.coverUrl ||
                  chaptersForClient[0]?.primaryTl?.mediaUrls?.[0] ||
                  chaptersForClient[0]?.origPost.mediaUrls?.[0] ||
                  undefined,
                artistName: series.artist?.name || undefined,
                chapterCount: chaptersForClient.length,
              }}
            />
          </div>
        </div>
      </section>

      {/* Ordered Chapters Grid */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-black uppercase tracking-widest text-[#fbbf24]">
            Chapter List ({chaptersForClient.length})
          </h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5 items-start">
          {chaptersForClient.map((ch, idx) => {
            if (!ch.primaryTl) return null;
            return (
              <TweetGridCard
                key={ch.origPost.id}
                origId={ch.origPost.id}
                transId={ch.primaryTl.tweetId}
                artistName={ch.origPost.artist.name}
                artistHandle={ch.origPost.artist.handle}
                translatorName={ch.primaryTl.translator.handle}
                language={ch.primaryTl.language}
                tags={ch.origPost.tags.map((pt) => pt.tag)}
                postedAt={ch.primaryTl.postedAt}
                priority={idx < 4}
                origMediaUrls={ch.origPost.mediaUrls}
                transMediaUrls={ch.stitchedMedia}
                partsCount={ch.partsCount}
                seriesTitle={series.title}
                seriesSlug={series.slug}
                chapterLabel={ch.label}
                from="series"
              />
            );
          })}
        </div>
      </section>
    </main>
  );
}
