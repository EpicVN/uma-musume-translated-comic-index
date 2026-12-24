import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { unstable_cache } from "next/cache";
import { format } from "date-fns";
import { prisma } from "@/lib/prisma";
import Header from "@/components/Header";
import CubariGridCard from "@/components/CubariGridCard";
import FollowSeriesButton from "@/components/FollowSeriesButton";
import SeriesCharacterSelect from "@/components/SeriesCharacterSelect";
import SnowCapOverlay from "@/components/SnowCapOverlay";
import {
  getReaderFiles,
  toCubariCardSummary,
  type CubariData,
} from "@/lib/reader";
import { getThumbnailUrl } from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";
import characterVisualsConfig from "@/config/character-visuals.json";

const VISUALS = characterVisualsConfig as Record<
  string,
  { thumbImg?: string; colorMain?: string }
>;

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Series Hub",
  description:
    "Browse serialized Uma Musume translated comics from X (Twitter), Pixiv, and FMC Cubari.",
};

const getLatestCubariUpdate = (data: CubariData) =>
  Object.values(data.chapters).reduce((latest, chapter) => {
    const timestamp = Number(chapter.last_updated);
    return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest;
  }, 0);

const getCachedDbSeries = unstable_cache(
  async () => {
    const list = await prisma.series.findMany({
      where: {
        posts: {
          some: {
            parentPostId: null,
            translations: { some: { parentPostId: null } },
          },
        },
      },
      include: {
        artist: {
          select: { name: true, handle: true },
        },
        posts: {
          where: {
            parentPostId: null,
            translations: { some: { parentPostId: null } },
          },
          orderBy: [{ seriesOrder: "asc" }, { postedAt: "asc" }],
          select: {
            id: true,
            postedAt: true,
            mediaUrls: true,
            chapterLabel: true,
            seriesOrder: true,
            tags: {
              include: {
                tag: {
                  select: {
                    id: true,
                    name: true,
                    slug: true,
                    colorCode: true,
                  },
                },
              },
            },
            translations: {
              where: { parentPostId: null },
              orderBy: { postedAt: "desc" },
              take: 1,
              select: {
                postedAt: true,
                mediaUrls: true,
              },
            },
          },
        },
      },
    });

    return list
      .filter((s) => s.posts.length >= 2 || s.isVerified)
      .map((s) => {
        const firstPost = s.posts[0];
        const latestPost = s.posts[s.posts.length - 1];
        const latestTlDate = s.posts.reduce((maxMs, p) => {
          const dt = p.translations[0]?.postedAt || p.postedAt;
          return Math.max(maxMs, new Date(dt).getTime());
        }, new Date(s.updatedAt).getTime());

        const rawCover =
          s.coverUrl ||
          firstPost?.translations[0]?.mediaUrls?.[0] ||
          firstPost?.mediaUrls?.[0] ||
          null;

        // Aggregate top 3 unique character tags across chapters
        const tagCounts = new Map<
          string,
          { id: string; name: string; slug: string; colorCode: string | null; count: number }
        >();
        for (const p of s.posts) {
          for (const pt of p.tags) {
            const prev = tagCounts.get(pt.tag.slug);
            if (prev) {
              prev.count++;
            } else {
              tagCounts.set(pt.tag.slug, { ...pt.tag, count: 1 });
            }
          }
        }
        const allTags = Array.from(tagCounts.values()).sort(
          (a, b) => b.count - a.count,
        );
        const topTags = allTags.slice(0, 3);
        const allTagSlugs = allTags.map((t) => t.slug);

        const isPixiv = Boolean(s.sourceKey?.startsWith("pixiv-series:"));

        return {
          id: s.id,
          slug: s.slug,
          title: s.title,
          jpTitle: s.jpTitle,
          isVerified: s.isVerified,
          sourceType: isPixiv ? ("PIXIV" as const) : ("X" as const),
          artistName: s.artist?.name || "Unknown Artist",
          artistHandle: s.artist?.handle || undefined,
          chapterCount: s.posts.length,
          latestChapterLabel:
            latestPost?.chapterLabel ||
            (latestPost?.seriesOrder
              ? `Ch. ${latestPost.seriesOrder}`
              : `Ch. ${s.posts.length}`),
          latestUpdatedMs: latestTlDate,
          coverUrl: rawCover,
          topTags,
          allTags,
          allTagSlugs,
        };
      });
  },
  ["series-hub-v2"],
  { revalidate: 300, tags: ["series-hub"] },
);

const getCachedCubariFiles = unstable_cache(
  async () => getReaderFiles(),
  ["series-cubari-files-v1"],
  { revalidate: 3600 },
);

interface PageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function SeriesHubPage(props: PageProps) {
  const searchParams = await props.searchParams;
  const q = typeof searchParams.q === "string" ? searchParams.q.trim() : "";
  const tagFilter =
    typeof searchParams.tag === "string"
      ? searchParams.tag.trim().toLowerCase()
      : "";
  const source =
    typeof searchParams.source === "string" ? searchParams.source : "all"; // 'all' | 'x' | 'cubari'
  const sort =
    typeof searchParams.sort === "string" ? searchParams.sort : "recent"; // 'recent' | 'chapters' | 'az'

  const [dbSeries, cubariFiles] = await Promise.all([
    getCachedDbSeries(),
    getCachedCubariFiles(),
  ]);

  // Build unique character filter options across all DB series (with server-resolved portraits)
  const seriesCharMap = new Map<
    string,
    {
      slug: string;
      name: string;
      colorCode: string | null;
      thumbImg: string | null;
      seriesCount: number;
    }
  >();
  for (const s of dbSeries) {
    for (const t of s.allTags) {
      const prev = seriesCharMap.get(t.slug);
      if (prev) prev.seriesCount++;
      else {
        const vis = VISUALS[t.slug];
        seriesCharMap.set(t.slug, {
          slug: t.slug,
          name: t.name,
          colorCode: vis?.colorMain || t.colorCode,
          thumbImg: vis?.thumbImg || null,
          seriesCount: 1,
        });
      }
    }
  }
  const seriesCharacterOptions = Array.from(seriesCharMap.values()).sort(
    (a, b) => b.seriesCount - a.seriesCount || a.name.localeCompare(b.name),
  );

  const lowerQ = q.toLowerCase();

  const filteredDbSeries =
    source === "cubari"
      ? []
      : dbSeries
          .filter((s) => {
            if (tagFilter && !s.allTagSlugs.includes(tagFilter)) return false;
            if (!lowerQ) return true;
            return (
              s.title.toLowerCase().includes(lowerQ) ||
              Boolean(s.jpTitle && s.jpTitle.toLowerCase().includes(lowerQ)) ||
              s.artistName.toLowerCase().includes(lowerQ) ||
              s.allTags.some((t) => t.name.toLowerCase().includes(lowerQ))
            );
          })
          .sort((a, b) => {
            if (sort === "chapters") return b.chapterCount - a.chapterCount;
            if (sort === "az") return a.title.localeCompare(b.title);
            return b.latestUpdatedMs - a.latestUpdatedMs;
          });

  const filteredCubari =
    source === "x" || Boolean(tagFilter)
      ? []
      : cubariFiles
          .filter((f) => {
            if (!lowerQ) return true;
            return (
              f.data.title.toLowerCase().includes(lowerQ) ||
              f.data.artist.toLowerCase().includes(lowerQ) ||
              f.data.author.toLowerCase().includes(lowerQ) ||
              f.data.description.toLowerCase().includes(lowerQ)
            );
          })
          .sort((a, b) => {
            if (sort === "chapters") {
              return (
                Object.keys(b.data.chapters).length -
                Object.keys(a.data.chapters).length
              );
            }
            if (sort === "az") return a.data.title.localeCompare(b.data.title);
            return getLatestCubariUpdate(b.data) - getLatestCubariUpdate(a.data);
          });

  const buildFilterUrl = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    const nextQ = overrides.q !== undefined ? overrides.q : q;
    const nextTag = overrides.tag !== undefined ? overrides.tag : tagFilter;
    const nextSource =
      overrides.source !== undefined ? overrides.source : source;
    const nextSort = overrides.sort !== undefined ? overrides.sort : sort;
    if (nextQ) params.set("q", nextQ);
    if (nextTag) params.set("tag", nextTag);
    if (nextSource && nextSource !== "all") params.set("source", nextSource);
    if (nextSort && nextSort !== "recent") params.set("sort", nextSort);
    const qs = params.toString();
    return qs ? `/series?${qs}` : "/series";
  };

  return (
    <main className="xmas-page-main min-h-screen bg-[#0b1622] bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-[#162945] via-[#0b1622] to-[#0b1622] text-[#bcbedc] px-3 sm:px-8 md:px-12 py-4 sm:py-6 relative overflow-hidden">
      <div className="default-bg-glow absolute top-[-10%] left-[-5%] w-96 h-96 bg-[#f59e0b] opacity-[0.04] blur-[120px] rounded-full pointer-events-none" />
      <div className="default-bg-glow absolute top-[-10%] right-[-5%] w-96 h-96 bg-[#3db4f2] opacity-[0.03] blur-[120px] rounded-full pointer-events-none" />

      <Header activeNav="series" />

      {/* Series Filter & Search Toolbar */}
      <section className="xmas-filter-bar relative bg-[#0f1724]/70 backdrop-blur-md border border-[#1e2d42] rounded-[1.25rem] p-4 sm:p-5 mb-8 shadow-xl">
        <SnowCapOverlay />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2">
              <span className="text-[#fbbf24]">📚</span>
              <span>SERIALIZED COMIC HUB</span>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#f59e0b]/15 border border-[#f59e0b]/35 text-[#fbbf24]">
                {filteredDbSeries.length + filteredCubari.length} Series
              </span>
            </h2>
            <p className="text-xs text-[#8ba0b2]">
              Multi-chapter Uma Musume comic series grouped from X, Pixiv, and
              FMC Cubari.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Suspense fallback={null}>
              <SeriesCharacterSelect
                options={seriesCharacterOptions}
                selectedSlug={tagFilter}
              />
            </Suspense>

            <form
              action="/series"
              method="GET"
              className="flex flex-wrap items-center gap-2"
            >
              {tagFilter && (
                <input type="hidden" name="tag" value={tagFilter} />
              )}
              {source !== "all" && (
                <input type="hidden" name="source" value={source} />
              )}
              {sort !== "recent" && (
                <input type="hidden" name="sort" value={sort} />
              )}
              <input
                type="text"
                name="q"
                defaultValue={q}
                placeholder="Search series, artist, or Uma..."
                className="h-10 w-full sm:w-56 px-3.5 rounded-xl bg-[#0b1622] border border-[#27364b] focus:border-[#f59e0b] text-xs text-white placeholder-[#5a6f82] focus:outline-none transition"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-linear-to-r from-[#f59e0b] to-[#d97706] text-white text-xs font-black uppercase tracking-wider cursor-pointer hover:brightness-110 transition"
              >
                Search
              </button>
            </form>
          </div>
        </div>

        {/* Tabs & Sort Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3.5 mt-3.5 border-t border-[#1e2d42]/70">
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              {
                key: "all",
                label: `All (${dbSeries.length + cubariFiles.length})`,
              },
              { key: "x", label: `🐦 X & Pixiv (${dbSeries.length})` },
              { key: "cubari", label: `📖 FMC Cubari (${cubariFiles.length})` },
            ].map((tab) => (
              <Link
                key={tab.key}
                href={buildFilterUrl({ source: tab.key })}
                className={`px-3 py-1.5 rounded-full text-[11px] font-black tracking-wide border transition ${
                  source === tab.key
                    ? "bg-[#f59e0b]/20 border-[#f59e0b]/60 text-[#fbbf24]"
                    : "bg-[#0b1622] border-[#1e2d42] text-[#8ba0b2] hover:text-white"
                }`}
              >
                {tab.label}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#64748b] mr-1">
              Sort:
            </span>
            {[
              { key: "recent", label: "Recently Updated" },
              { key: "chapters", label: "Most Chapters" },
              { key: "az", label: "A–Z" },
            ].map((sOpt) => (
              <Link
                key={sOpt.key}
                href={buildFilterUrl({ sort: sOpt.key })}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  sort === sOpt.key
                    ? "bg-[#3db4f2]/20 border-[#3db4f2]/50 text-[#3db4f2]"
                    : "bg-[#0b1622] border-[#1e2d42] text-[#8ba0b2] hover:text-white"
                }`}
              >
                {sOpt.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 1. X & PIXIV SERIALIZED SERIES GRID */}
      {filteredDbSeries.length > 0 && (
        <section className="mb-10">
          {source === "all" && (
            <h3 className="text-xs font-black uppercase tracking-widest text-[#fbbf24] mb-4 flex items-center gap-2">
              <span>🐦</span>
              <span>X & Pixiv Translated Series ({filteredDbSeries.length})</span>
            </h3>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
            {filteredDbSeries.map((s, idx) => {
              const thumb = s.coverUrl ? getThumbnailUrl(s.coverUrl) : null;
              const updatedStr = format(
                new Date(s.latestUpdatedMs),
                "MMM d, yyyy",
              );

              return (
                <div
                  key={s.id}
                  className="xmas-comic-card group relative flex flex-col aspect-3/4 bg-[#050b14] rounded-2xl overflow-hidden border border-[#1e2d42] hover:border-[#f59e0b]/60 transition-all duration-300 hover:-translate-y-1.5 hover:shadow-[0_12px_32px_rgba(245,158,11,0.2)]"
                >
                  <Link
                    href={`/series/${s.slug}`}
                    className="absolute inset-0 z-10"
                    aria-label={s.title}
                  />
                  {thumb ? (
                    <Image
                      src={thumb}
                      alt={s.title}
                      fill
                      sizes="(max-width: 768px) 50vw, 25vw"
                      priority={idx < 4}
                      loading={idx < 4 ? "eager" : "lazy"}
                      referrerPolicy="no-referrer"
                      unoptimized
                      className="object-cover object-top transition-transform duration-700 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex items-center justify-center w-full h-full text-xs text-[#64748b] bg-[#0b1622]">
                      No Cover
                    </div>
                  )}

                  <div className="absolute inset-x-0 top-0 p-2.5 sm:p-3 flex items-start justify-between gap-1.5 bg-linear-to-b from-[#050b14]/90 via-[#050b14]/45 to-transparent pb-8 z-20 pointer-events-none">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[9px] font-black tracking-widest uppercase border backdrop-blur-md ${
                        s.sourceType === "PIXIV"
                          ? "bg-[#0096fa]/25 border-[#0096fa]/50 text-[#7dd3fc]"
                          : "bg-[#f59e0b]/25 border-[#f59e0b]/50 text-[#fbbf24]"
                      }`}
                    >
                      {s.sourceType === "PIXIV" ? "PIXIV SERIES" : "X SERIES"}
                      {s.isVerified ? " ✓" : ""}
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto">
                      <span className="px-2 py-0.5 rounded-md bg-black/75 border border-[#f59e0b]/45 text-[#fbbf24] text-[10px] font-black shadow-md">
                        {s.chapterCount} CH
                      </span>
                      <FollowSeriesButton
                        variant="icon"
                        series={{
                          slug: s.slug,
                          title: s.title,
                          coverImage: s.coverUrl || undefined,
                          artistName: s.artistName,
                          chapterCount: s.chapterCount,
                        }}
                      />
                    </div>
                  </div>

                  <div className="absolute inset-x-0 bottom-0 p-3 pt-12 bg-linear-to-t from-[#050b14] via-[#050b14]/90 to-transparent flex flex-col gap-1.5 z-10 mt-auto pointer-events-none">
                    {s.topTags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {s.topTags.slice(0, 2).map((tag) => {
                          const c = getCharacterColor(tag.slug, tag.colorCode);
                          return (
                            <span
                              key={tag.id}
                              style={{
                                backgroundColor: `${c}22`,
                                borderColor: `${c}55`,
                                color: c,
                              }}
                              className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider border truncate max-w-24"
                            >
                              {tag.name}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <h4
                      className="text-xs sm:text-sm font-black text-white group-hover:text-[#fbbf24] transition-colors line-clamp-2 leading-snug"
                      title={s.title}
                    >
                      {s.title}
                    </h4>

                    <div className="flex items-center justify-between text-[10px] text-[#94a3b8] pt-1 border-t border-white/10">
                      <span className="font-bold truncate pr-2">
                        {s.artistName}
                      </span>
                      <span className="text-[9px] text-[#64748b] shrink-0">
                        {updatedStr}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 2. FMC CUBARI SERIES GRID */}
      {filteredCubari.length > 0 && (
        <section>
          {source === "all" && (
            <h3 className="text-xs font-black uppercase tracking-widest text-[#3db4f2] mb-4 flex items-center gap-2">
              <span>📖</span>
              <span>FMC Cubari Long-Form Manga ({filteredCubari.length})</span>
            </h3>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 items-start">
            {filteredCubari.map((entry, idx) => (
              <CubariGridCard
                key={entry.id}
                data={toCubariCardSummary(entry.data)}
                link={entry.cubariLink}
                priority={idx < 4 && filteredDbSeries.length === 0}
              />
            ))}
          </div>
        </section>
      )}

      {filteredDbSeries.length === 0 && filteredCubari.length === 0 && (
        <div className="text-center py-20 bg-[#151f2e] rounded-2xl border border-[#1e2d42]">
          <p className="text-base font-bold text-[#8ba0b2]">
            No series matched &quot;{q}&quot;.
          </p>
          <Link
            href="/series"
            className="inline-block mt-3 px-4 py-2 rounded-xl bg-[#f59e0b]/20 border border-[#f59e0b]/40 text-xs font-bold text-[#fbbf24]"
          >
            Reset Series Search
          </Link>
        </div>
      )}
    </main>
  );
}
