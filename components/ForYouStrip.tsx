"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useReadingTracker } from "@/hooks/useReadingTracker";

interface ForYouItem {
  id: string;
  origId: string;
  transId: string;
  artistName: string;
  translatorHandle: string;
  coverUrl: string | null;
  pagesCount: number;
  chapterLabel: string | null;
  reasonLabel: string;
  reasonColor: string;
}

interface FavoriteTagChip {
  slug: string;
  name: string;
  colorCode: string;
}

const HIDE_FOR_YOU_KEY = "uma_hide_for_you_strip_v1";
const emptySubscribe = () => () => {};

export default function ForYouStrip() {
  const searchParams = useSearchParams();
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const { history, bookmarks, followedCreators } = useReadingTracker();

  const [hidden, setHidden] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(HIDE_FOR_YOU_KEY) === "1";
    } catch {
      return false;
    }
  });

  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<ForYouItem[]>([]);
  const [favoriteTags, setFavoriteTags] = useState<FavoriteTagChip[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);

  const isCleanHomeFeed = useMemo(() => {
    const mode = searchParams.get("mode") || "twitter";
    const page = Number(searchParams.get("page") || "1");
    const sort = searchParams.get("sort") || "newest";
    const hasFilters = Boolean(
      searchParams.get("q") ||
        searchParams.get("tag") ||
        searchParams.get("artist") ||
        searchParams.get("translator") ||
        (searchParams.get("type") && searchParams.get("type") !== "all") ||
        sort !== "newest",
    );
    return mode !== "cubari" && page <= 1 && !hasFilters;
  }, [searchParams]);

  // Build weighted 100% local taste profile from reading history, bookmarks, and followed creators
  const tasteProfile = useMemo(() => {
    if (!isHydrated) return null;
    const totalSignals =
      history.length + bookmarks.length + followedCreators.length * 2;
    if (totalSignals < 2) return null;

    const tagScores = new Map<string, number>();
    const artistScores = new Map<string, number>();
    const handleScores = new Map<string, number>();
    const excludeOrigIds = new Set<string>();
    const excludeTransIds = new Set<string>();

    const bump = (map: Map<string, number>, key: string | undefined, w: number) => {
      const clean = key?.trim();
      if (!clean || clean.toLowerCase() === "unknown") return;
      map.set(clean, (map.get(clean) || 0) + w);
    };

    for (const h of history) {
      if (h.origId) excludeOrigIds.add(h.origId);
      if (h.tweetId) excludeTransIds.add(h.tweetId);
      bump(artistScores, h.artistName, 1);
      bump(handleScores, h.translatorHandle, 0.7);
      for (const s of h.tagSlugs || []) {
        bump(tagScores, s, 1.2);
      }
    }

    for (const b of bookmarks) {
      if (b.origId) excludeOrigIds.add(b.origId);
      if (b.tweetId) excludeTransIds.add(b.tweetId);
      bump(artistScores, b.artistName, 2.2);
      bump(handleScores, b.translatorHandle, 1);
      for (const s of b.tagSlugs || []) {
        bump(tagScores, s, 2.5);
      }
    }

    for (const c of followedCreators) {
      bump(handleScores, c.handle, 3.5);
      bump(artistScores, c.name, 2.5);
    }

    const topKeys = (map: Map<string, number>, max: number) =>
      Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, max)
        .map(([k]) => k);

    const tagSlugs = topKeys(tagScores, 5);
    const artistNames = topKeys(artistScores, 5);
    const creatorHandles = topKeys(handleScores, 6);

    if (
      tagSlugs.length === 0 &&
      artistNames.length === 0 &&
      creatorHandles.length === 0
    ) {
      return null;
    }

    const signature = `${tagSlugs.join(",")}|${artistNames.join(",")}|${creatorHandles.join(",")}|${excludeOrigIds.size}`;

    return {
      signature,
      tagSlugs,
      artistNames,
      creatorHandles,
      excludeOrigIds: Array.from(excludeOrigIds).slice(0, 120),
      excludeTransIds: Array.from(excludeTransIds).slice(0, 120),
    };
  }, [isHydrated, history, bookmarks, followedCreators]);

  const profileSignature = tasteProfile?.signature || "";

  useEffect(() => {
    if (!isHydrated || hidden || !isCleanHomeFeed || !tasteProfile) return;

    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/for-you", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tagSlugs: tasteProfile.tagSlugs,
            artistNames: tasteProfile.artistNames,
            creatorHandles: tasteProfile.creatorHandles,
            excludeOrigIds: tasteProfile.excludeOrigIds,
            excludeTransIds: tasteProfile.excludeTransIds,
            offset,
            limit: 4,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          items?: ForYouItem[];
          favoriteTags?: FavoriteTagChip[];
          hasMore?: boolean;
        };
        if (!cancelled) {
          setItems(Array.isArray(data.items) ? data.items : []);
          setFavoriteTags(
            Array.isArray(data.favoriteTags) ? data.favoriteTags : [],
          );
          setHasMore(Boolean(data.hasMore));
        }
      } catch {
        // Non-critical recommendation shelf
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHydrated, hidden, isCleanHomeFeed, profileSignature, offset]);

  if (!isHydrated || hidden || !isCleanHomeFeed || items.length === 0) {
    return null;
  }

  const handleHide = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(HIDE_FOR_YOU_KEY, "1");
    } catch {}
  };

  return (
    <section className="xmas-surface rounded-2xl bg-[#0e1826]/85 border border-[#1d2e44] p-3 sm:px-4 sm:py-3.5 mb-5 shadow-md">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm leading-none">🧭</span>
          <h2 className="text-[11px] sm:text-xs font-black uppercase tracking-widest text-white">
            Picked For You
          </h2>

          {favoriteTags.length > 0 && (
            <div className="hidden lg:flex items-center gap-1 ml-1">
              {favoriteTags.map((t) => (
                <Link
                  key={t.slug}
                  href={`/?tag=${encodeURIComponent(t.slug)}`}
                  style={{
                    color: t.colorCode,
                    borderColor: `${t.colorCode}45`,
                    backgroundColor: `${t.colorCode}15`,
                  }}
                  className="px-2 py-0.5 rounded-full border text-[9px] font-black hover:brightness-125 transition"
                >
                  #{t.name}
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11px] font-bold">
          {hasMore && (
            <button
              type="button"
              disabled={loading}
              onClick={() => setOffset((o) => o + 1)}
              className="text-[#3db4f2] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              title="Show another set of personalized unread comics"
            >
              {loading ? "Refreshing..." : "↻ Shuffle"}
            </button>
          )}
          <button
            type="button"
            onClick={handleHide}
            className="text-[#647b93] hover:text-[#cbd5e1] cursor-pointer"
            title="Hide Picked For You shelf"
          >
            Hide
          </button>
        </div>
      </div>

      <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 overflow-x-auto pb-1 scrollbar-none">
        {items.map((item) => {
          const href = `/post/${item.origId}?tl=${encodeURIComponent(item.transId)}`;
          const cleanTl = item.translatorHandle.startsWith("@")
            ? item.translatorHandle
            : `@${item.translatorHandle}`;

          return (
            <Link
              key={item.id}
              href={href}
              scroll={false}
              prefetch={false}
              className="group flex items-center gap-2.5 min-w-[225px] sm:min-w-0 rounded-xl bg-[#09121e]/90 hover:bg-[#122236] border border-white/8 hover:border-[#3db4f2]/50 p-2 transition-all shrink-0 sm:shrink"
            >
              <div className="relative w-12 h-15 rounded-lg overflow-hidden bg-[#152336] shrink-0">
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
                {item.pagesCount > 1 && (
                  <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-black/80 text-[8px] font-black text-[#3db4f2]">
                    {item.pagesCount}P
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                <span
                  style={{
                    color: item.reasonColor,
                    borderColor: `${item.reasonColor}45`,
                    backgroundColor: `${item.reasonColor}16`,
                  }}
                  className="self-start px-1.5 py-0.5 rounded border text-[8px] font-black tracking-wide truncate max-w-full"
                >
                  {item.reasonLabel}
                </span>

                <div className="text-xs font-bold text-white group-hover:text-[#3db4f2] truncate mt-0.5 transition-colors">
                  {item.artistName}
                </div>
                <div className="text-[10px] text-[#7a93a8] truncate">
                  {item.chapterLabel ? (
                    <span className="text-amber-300 font-bold mr-1">
                      {item.chapterLabel}
                    </span>
                  ) : null}
                  {cleanTl}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
