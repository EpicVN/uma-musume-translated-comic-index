"use client";

import { useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import TweetGridCard from "@/components/TweetGridCard";
import { ComicPostItem } from "@/components/ReaderModal";
import { useReadingTracker } from "@/hooks/useReadingTracker";
import { useHideReadPreference } from "@/hooks/useHideReadPreference";

interface TweetGridClientProps {
  posts: ComicPostItem[];
  currentPage: number;
  totalPages: number;
  disableHideRead?: boolean;
}

export default function TweetGridClient({
  posts,
  disableHideRead = false,
}: TweetGridClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { history } = useReadingTracker();
  const { hideRead, setHideRead } = useHideReadPreference();

  // 1. Tương thích ngược: Nếu ai vào bằng link cũ (?readPost=...), tự chuyển hướng sang /post/[id]
  useEffect(() => {
    const readPostId = searchParams.get("readPost");
    if (readPostId) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("readPost");
      const queryString = params.toString() ? `?${params.toString()}` : "";
      router.replace(`/post/${readPostId}${queryString}`, { scroll: false });
    }
  }, [searchParams, router]);

  // 2. Khi click vào Card: Đẩy URL sang /post/[origId] kèm ?tl=[transId] và toàn bộ bộ lọc
  const handleOpenReader = (origId: string, transId?: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (transId) {
      params.set("tl", transId);
    }
    const queryString = params.toString() ? `?${params.toString()}` : "";

    router.push(`/post/${origId}${queryString}`, { scroll: false });
  };

  const readIds = useMemo(() => {
    const set = new Set<string>();
    for (const h of history) {
      if (h.tweetId) set.add(h.tweetId);
      if (h.origId) set.add(h.origId);
    }
    return set;
  }, [history]);

  const shouldFilterRead = hideRead && !disableHideRead;

  const visiblePosts = useMemo(() => {
    if (!shouldFilterRead || readIds.size === 0) return posts;
    return posts.filter((post) => {
      const targetOrigId = post.origId || post.id;
      const targetTransId = post.transId || post.id;
      return !readIds.has(targetTransId) && !readIds.has(targetOrigId);
    });
  }, [posts, shouldFilterRead, readIds]);

  const hiddenCount = posts.length - visiblePosts.length;

  return (
    <div className="space-y-3">
      {shouldFilterRead && hiddenCount > 0 && visiblePosts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-violet-500/12 border border-violet-400/30 text-xs text-violet-100">
          <span>
            🙈 Hiding <strong>{hiddenCount}</strong> already-read comic
            {hiddenCount === 1 ? "" : "s"} on this page.
          </span>
          <button
            type="button"
            onClick={() => setHideRead(false)}
            className="text-[11px] font-black text-violet-200 hover:text-white underline cursor-pointer"
          >
            Show all
          </button>
        </div>
      )}

      {shouldFilterRead && visiblePosts.length === 0 ? (
        <div className="text-center py-16 px-4 bg-[#0f1827]/80 rounded-2xl border border-[#1e2d42]">
          <div className="text-3xl mb-2">🎉</div>
          <p className="text-sm font-black text-white">
            You&apos;ve read every comic on this page!
          </p>
          <p className="text-xs text-[#8ba0b2] mt-1">
            Go to the next page to discover unread comics, or turn off Hide Read.
          </p>
          <button
            type="button"
            onClick={() => setHideRead(false)}
            className="mt-4 px-4 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/45 text-xs font-black text-violet-100 transition cursor-pointer"
          >
            Show All Comics on This Page
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4 md:gap-5 items-start">
          {visiblePosts.map((post, index) => {
            const targetOrigId = post.origId || post.id;
            const targetTransId = post.transId || post.id;

            return (
              <TweetGridCard
                key={post.id}
                origId={targetOrigId}
                transId={targetTransId}
                artistName={post.artistName}
                artistHandle={post.artistHandle}
                translatorName={post.translatorName}
                language={post.language}
                viewCount={post.viewCount}
                tags={post.tags}
                postedAt={post.postedAt}
                priority={index < 4}
                origMediaUrls={post.origMediaUrls}
                transMediaUrls={post.transMediaUrls}
                partsCount={post.partsCount}
                seriesTitle={post.seriesTitle}
                seriesSlug={post.seriesSlug}
                chapterLabel={post.chapterLabel}
                onOpenReader={() =>
                  handleOpenReader(targetOrigId, targetTransId)
                }
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
