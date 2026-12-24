"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { useReadingTracker } from "@/hooks/useReadingTracker";

export interface SeriesChapterClientItem {
  origId: string;
  tlTweetId?: string;
  label: string;
  order: number;
}

interface SeriesProgressBannerProps {
  chapters: SeriesChapterClientItem[];
}

const emptySubscribe = () => () => {};

export default function SeriesProgressBanner({
  chapters,
}: SeriesProgressBannerProps) {
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const { history } = useReadingTracker();

  const { readCount, nextToRead, firstChapter } = useMemo(() => {
    const first = chapters[0] || null;
    if (!isHydrated || chapters.length === 0) {
      return { readCount: 0, nextToRead: null, firstChapter: first };
    }

    const readOrigSet = new Set<string>();
    for (const h of history) {
      if (h.origId) readOrigSet.add(h.origId);
      if (h.tweetId) readOrigSet.add(h.tweetId);
    }

    let count = 0;
    let lastReadIdx = -1;
    chapters.forEach((ch, idx) => {
      const hit =
        readOrigSet.has(ch.origId) ||
        Boolean(ch.tlTweetId && readOrigSet.has(ch.tlTweetId));
      if (hit) {
        count++;
        lastReadIdx = Math.max(lastReadIdx, idx);
      }
    });

    const resumeTarget =
      lastReadIdx >= 0
        ? chapters[Math.min(lastReadIdx + 1, chapters.length - 1)]
        : null;

    return {
      readCount: count,
      nextToRead: resumeTarget,
      firstChapter: first,
    };
  }, [isHydrated, history, chapters]);

  if (!firstChapter) return null;

  const firstHref = firstChapter.tlTweetId
    ? `/post/${firstChapter.origId}?tl=${firstChapter.tlTweetId}&from=series`
    : `/post/${firstChapter.origId}?from=series`;

  const resumeHref =
    nextToRead && nextToRead.tlTweetId
      ? `/post/${nextToRead.origId}?tl=${nextToRead.tlTweetId}&from=series`
      : nextToRead
        ? `/post/${nextToRead.origId}?from=series`
        : firstHref;

  const percent =
    chapters.length > 0 ? Math.round((readCount / chapters.length) * 100) : 0;

  return (
    <div className="flex flex-col gap-3 pt-2">
      {/* Progress Bar (when reader has started this series) */}
      {readCount > 0 && (
        <div className="space-y-1.5 max-w-md">
          <div className="flex items-center justify-between text-[11px] font-bold">
            <span className="text-emerald-300">
              ✓ Read {readCount} of {chapters.length} chapters
            </span>
            <span className="text-[#8ba0b2]">{percent}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#0a111a] border border-[#1e2d42] overflow-hidden">
            <div
              style={{ width: `${percent}%` }}
              className="h-full bg-linear-to-r from-[#10b981] to-[#3db4f2] transition-all duration-500"
            />
          </div>
        </div>
      )}

      {/* Primary Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5">
        {nextToRead && readCount > 0 && readCount < chapters.length ? (
          <>
            <Link
              href={resumeHref}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-linear-to-r from-[#f59e0b] to-[#d97706] hover:brightness-110 text-white text-xs font-black uppercase tracking-widest shadow-[0_0_20px_rgba(245,158,11,0.35)] transition active:scale-95"
            >
              <span>▶</span>
              <span>Continue {nextToRead.label}</span>
            </Link>
            <Link
              href={firstHref}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-zinc-200 transition"
            >
              Start from {firstChapter.label}
            </Link>
          </>
        ) : (
          <Link
            href={firstHref}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-linear-to-r from-[#f59e0b] to-[#d97706] hover:brightness-110 text-white text-xs font-black uppercase tracking-widest shadow-[0_0_20px_rgba(245,158,11,0.35)] transition active:scale-95"
          >
            <span>▶</span>
            <span>
              {readCount >= chapters.length && chapters.length > 0
                ? `Re-read from ${firstChapter.label}`
                : `Start Reading (${firstChapter.label})`}
            </span>
          </Link>
        )}
      </div>
    </div>
  );
}
