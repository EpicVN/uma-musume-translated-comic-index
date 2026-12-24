import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import Header from "@/components/Header";
import FilterBar from "@/components/FilterBar";
import HomeDelightStrip from "@/components/HomeDelightStrip";
import TrendingComicsStrip, {
  getCachedTrendingComics,
} from "@/components/TrendingComicsStrip";
import ForYouStrip from "@/components/ForYouStrip";
import ComicFeed from "@/components/ComicFeed";
import FeedSkeleton from "@/components/FeedSkeleton";
import ChristmasHeroBanner from "@/components/ChristmasHeroBanner";
import { getSiteSettings } from "@/lib/site-settings";
import { getTodayBirthdayUmas } from "@/lib/birthdays";

export const revalidate = 60;

const getFilterOptions = unstable_cache(
  async () => {
    // Artists (1,000+ rows) are fetched lazily via /api/creators?role=artist when the Artist dropdown opens,
    // cutting ~150KB from initial Home Page SSR HTML + RSC hydration payload!
    const [allTags, translators] = await Promise.all([
      prisma.tag.findMany({
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          slug: true,
          jpName: true,
          category: true,
          colorCode: true,
        },
      }),
      prisma.creator.findMany({
        where: { translatedPosts: { some: {} } },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          handle: true,
        },
      }),
    ]);
    const characterTags = allTags.filter((t) => t.category === "CHARACTER");
    const themeTags = allTags.filter(
      (t) => t.category === "THEME" || t.category === "EVENT",
    );
    return { characterTags, themeTags, translators };
  },
  ["filter-options-data-v5"],
  { revalidate: 300, tags: ["filter-options"] },
);

interface PageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function HomePage(props: PageProps) {
  const searchParams = await props.searchParams;
  const currentMode =
    typeof searchParams?.mode === "string" ? searchParams.mode : "twitter";
  const isCleanHomePageOne =
    currentMode !== "cubari" &&
    (!searchParams?.page || Number(searchParams.page) <= 1) &&
    !searchParams?.q &&
    !searchParams?.tag &&
    !searchParams?.artist &&
    !searchParams?.translator &&
    (!searchParams?.type || searchParams.type === "all") &&
    (!searchParams?.sort || searchParams.sort === "newest");
  const selectedArtistHandle =
    typeof searchParams?.artist === "string" && searchParams.artist !== "all"
      ? searchParams.artist
      : null;

  const [
    { characterTags, themeTags, translators },
    siteSettings,
    selectedArtistRow,
    trendingItems,
  ] = await Promise.all([
    getFilterOptions(),
    getSiteSettings(),
    selectedArtistHandle
      ? prisma.creator.findFirst({
          where: { handle: selectedArtistHandle },
          select: { id: true, name: true, handle: true },
        })
      : Promise.resolve(null),
    isCleanHomePageOne ? getCachedTrendingComics() : Promise.resolve([]),
  ]);

  const initialArtists = selectedArtistRow ? [selectedArtistRow] : [];
  const todayBirthdays = getTodayBirthdayUmas();
  const isChristmas = siteSettings.theme === "christmas";

  return (
    <main className="xmas-page-main min-h-screen bg-[#0b1622] bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-[#162945] via-[#0b1622] to-[#0b1622] text-[#bcbedc] px-3 sm:px-8 md:px-12 py-4 sm:py-6 relative overflow-hidden">
      {/* Decorative Anime Background Accents (Classic Mode) */}
      <div className="default-bg-glow absolute top-[-10%] left-[-5%] w-96 h-96 bg-[#3db4f2] opacity-[0.03] blur-[120px] rounded-full pointer-events-none"></div>
      <div className="default-bg-glow absolute top-[-10%] right-[-5%] w-96 h-96 bg-[#f43f5e] opacity-[0.02] blur-[120px] rounded-full pointer-events-none"></div>

      {/* Extracted Header Component */}
      <Header currentMode={currentMode} siteTheme={siteSettings.theme} />

      {/* Seasonal Christmas Greeting Strip (Owner-configurable) */}
      {isChristmas && siteSettings.festiveBannerEnabled && isCleanHomePageOne && (
        <ChristmasHeroBanner
          title={siteSettings.festiveBannerTitle}
          subtitle={siteSettings.festiveBannerSubtitle}
        />
      )}

      {/* Filter Bar */}
      <div className="relative z-40">
        <FilterBar
          tags={characterTags}
          themeTags={themeTags}
          artists={initialArtists}
          translators={translators}
        />
      </div>

      {/* Uma Birthday Spotlight & Continue Reading Strip */}
      {isCleanHomePageOne && (
        <HomeDelightStrip
          birthdayUmas={todayBirthdays}
          isCleanHome={isCleanHomePageOne}
        />
      )}

      {/* Trending Most-Read Comics Podium (Clean Page 1 only — pre-fetched in parallel for 0 CLS!) */}
      {isCleanHomePageOne && trendingItems.length > 0 && (
        <TrendingComicsStrip items={trendingItems} />
      )}

      {/* Smart Local "Picked For You" Unread Recommendations */}
      <Suspense fallback={null}>
        <ForYouStrip />
      </Suspense>

      {/* Comic Feed */}
      <div>
        <Suspense fallback={<FeedSkeleton />}>
          <ComicFeed
            page={
              typeof searchParams?.page === "string"
                ? searchParams.page
                : undefined
            }
            q={typeof searchParams?.q === "string" ? searchParams.q : undefined}
            tag={
              typeof searchParams?.tag === "string"
                ? searchParams.tag
                : undefined
            }
            artist={
              typeof searchParams?.artist === "string"
                ? searchParams.artist
                : undefined
            }
            translator={
              typeof searchParams?.translator === "string"
                ? searchParams.translator
                : undefined
            }
            sort={
              typeof searchParams?.sort === "string"
                ? searchParams.sort
                : undefined
            }
            type={
              typeof searchParams?.type === "string"
                ? searchParams.type
                : undefined
            }
            mode={
              typeof searchParams?.mode === "string"
                ? searchParams.mode
                : "twitter"
            }
          />
        </Suspense>
      </div>
    </main>
  );
}
