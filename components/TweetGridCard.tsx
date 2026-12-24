"use client";

import Image from "next/image";
import { format } from "date-fns";
import BookmarkButton from "@/components/BookmarkButton";
import ReportModal from "@/components/ReportModal";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useCallback, useSyncExternalStore } from "react";
import {
  formatMediaUrl,
  getSmallThumbnailUrl,
  getThumbnailUrl,
} from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";
import { useReadingTracker } from "@/hooks/useReadingTracker";
import { formatCompactViews, getCreatorHref } from "@/lib/creator-url";

interface TagItem {
  id: string;
  name: string;
  jpName?: string | null;
  slug?: string;
  colorCode?: string | null;
}

export interface TweetGridCardProps {
  origId: string;
  transId: string;
  artistName: string;
  artistHandle?: string;
  translatorName: string;
  language?: string | null;
  viewCount?: number;
  tags?: TagItem[];
  postedAt?: Date | string;
  priority?: boolean;
  origMediaUrls?: string[];
  transMediaUrls?: string[];
  partsCount?: number;
  seriesTitle?: string | null;
  seriesSlug?: string | null;
  chapterLabel?: string | null;
  onOpenReader?: () => void;
  from?: string;
}

const emptySubscribe = () => () => {};

function formatHandle(handle: string) {
  if (!handle) return "";
  return handle.startsWith("@") ? handle : `@${handle}`;
}

export default function TweetGridCard({
  origId,
  transId,
  artistName,
  artistHandle,
  translatorName,
  viewCount = 0,
  tags = [],
  postedAt,
  priority = false,
  origMediaUrls = [],
  transMediaUrls = [],
  partsCount = 1,
  seriesTitle,
  seriesSlug,
  chapterLabel,
  from,
}: TweetGridCardProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const { history } = useReadingTracker();

  const isRead = useMemo(() => {
    if (!isHydrated) return false;
    return history.some(
      (h) =>
        h.tweetId === transId ||
        (Boolean(origId) && (h.origId === origId || h.tweetId === origId)),
    );
  }, [isHydrated, history, transId, origId]);

  const cardHref = useMemo(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (transId) {
      params.set("tl", transId);
    }
    if (from) {
      params.set("from", from);
    }
    const queryStr = params.toString() ? `?${params.toString()}` : "";
    return `/post/${origId}${queryStr}`;
  }, [searchParams, origId, transId, from]);

  const formattedDate = postedAt
    ? format(new Date(postedAt), "MMM d, yyyy")
    : null;

  const rawCover =
    transMediaUrls.length > 0
      ? transMediaUrls[0]
      : origMediaUrls.length > 0
        ? origMediaUrls[0]
        : null;

  const displayThumbnail = rawCover ? getThumbnailUrl(rawCover) : null;
  const smallReportThumb = rawCover
    ? getSmallThumbnailUrl(rawCover)
    : undefined;

  const totalPages =
    transMediaUrls.length > 0 ? transMediaUrls.length : origMediaUrls.length;

  const hasPrefetchedRef = useRef(false);
  const handlePrefetchOnHover = useCallback(() => {
    if (hasPrefetchedRef.current || typeof window === "undefined") return;
    hasPrefetchedRef.current = true;
    router.prefetch(cardHref);
    const firstReaderImg = transMediaUrls[0] || origMediaUrls[0];
    if (firstReaderImg) {
      const img = new window.Image();
      img.referrerPolicy = "no-referrer";
      img.src = formatMediaUrl(firstReaderImg, "large");
    }
  }, [router, cardHref, transMediaUrls, origMediaUrls]);

  const artistProfileHref = getCreatorHref(artistHandle);
  const translatorProfileHref = getCreatorHref(translatorName);

  return (
    <div
      onMouseEnter={handlePrefetchOnHover}
      className={`xmas-comic-card group relative flex flex-col md:block w-full md:aspect-3/4 bg-[#0b1622] md:bg-[#050b14] rounded-2xl overflow-hidden border transition-all duration-300 md:hover:-translate-y-2 md:hover:shadow-[0_10px_30px_rgba(61,180,242,0.25)] md:hover:border-[#3db4f2]/50 outline-none focus-visible:ring-2 focus-visible:ring-[#3db4f2] ${
        isRead
          ? "border-[#1e2d42]/70 md:border-[#1e2d42]/80 opacity-90 md:opacity-100"
          : "border-[#1e2d42]"
      }`}
    >
      {/* ================= SINGLE RESPONSIVE COVER IMAGE ================= */}
      <div className="relative aspect-3/4 md:aspect-auto md:absolute md:inset-0 w-full overflow-hidden bg-[#050b14]">
        <Link
          href={cardHref}
          scroll={false}
          className="absolute inset-0 block"
          prefetch={false}
        >
          {displayThumbnail ? (
            <Image
              src={displayThumbnail}
              alt={`Comic by ${artistName}`}
              fill
              sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"
              priority={priority}
              loading={priority ? "eager" : "lazy"}
              referrerPolicy="no-referrer"
              unoptimized
              className="object-cover object-top md:object-center md:transition-transform md:duration-700 md:ease-out md:group-hover:scale-[1.05]"
            />
          ) : (
            <div className="flex items-center justify-center w-full h-full text-zinc-500 text-xs bg-[#0b1622]">
              No preview available
            </div>
          )}

          {/* Desktop Hover "READ" Overlay */}
          <div className="hidden md:flex absolute inset-0 items-center justify-center bg-[#050b14]/30 opacity-0 group-hover:opacity-100 backdrop-blur-[2px] transition-all duration-300 pointer-events-none z-20">
            <div className="flex items-center gap-2 bg-white/10 border border-white/20 backdrop-blur-md px-5 py-2.5 rounded-full shadow-[0_0_20px_rgba(61,180,242,0.3)] transform translate-y-4 group-hover:translate-y-0 transition-transform duration-300 ease-out">
              <svg
                className="w-4 h-4 text-white"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" />
              </svg>
              <span className="text-[11px] font-black tracking-widest text-white">
                {isRead ? "READ AGAIN" : "READ"}
              </span>
            </div>
          </div>

          {/* Desktop Bottom Gradient Scrim */}
          <div className="hidden md:block absolute inset-x-0 bottom-0 h-44 bg-linear-to-t from-[#050b14] via-[#050b14]/85 to-transparent pointer-events-none z-10" />
        </Link>

        {/* Top-Left Character Tags */}
        <div className="absolute top-0 inset-x-0 p-2 md:p-3 flex items-start justify-between z-20 md:bg-linear-to-b md:from-[#0a111a]/90 md:via-[#0a111a]/50 md:to-transparent md:pb-12 pointer-events-none">
          <div className="flex flex-wrap gap-1 md:gap-1.5 flex-1 pr-9 max-w-[78%] md:max-w-none">
            {tags.length > 0 ? (
              <>
                {tags.slice(0, 2).map((t, idx) => {
                  const accent = getCharacterColor(t.slug, t.colorCode);
                  const visibilityClass =
                    idx === 0 ? "inline-flex" : "hidden md:inline-flex";
                  const styleObj = {
                    borderColor: `${accent}66`,
                    color: accent,
                    ["--tag-bg" as string]: `${accent}24`,
                  };
                  const pillContent = (
                    <span
                      className="block md:transform md:skew-x-6 truncate max-w-full md:max-w-22"
                      title={t.name}
                    >
                      {t.name}
                    </span>
                  );

                  return t.slug ? (
                    <Link
                      key={t.id}
                      href={`/?tag=${encodeURIComponent(t.slug)}`}
                      onClick={(e) => e.stopPropagation()}
                      style={styleObj}
                      className={`${visibilityClass} pointer-events-none md:pointer-events-auto px-1.5 md:px-2 py-0.5 rounded-md bg-[#0b1622]/92 md:bg-(--tag-bg) md:backdrop-blur-md border text-[9px] font-black tracking-wider md:tracking-widest uppercase shadow-sm md:transform md:-skew-x-6 hover:brightness-125 transition max-w-full`}
                    >
                      {pillContent}
                    </Link>
                  ) : (
                    <span
                      key={t.id}
                      style={styleObj}
                      className={`${visibilityClass} px-1.5 md:px-2 py-0.5 rounded-md bg-[#0b1622]/92 md:bg-(--tag-bg) md:backdrop-blur-md border text-[9px] font-black tracking-wider md:tracking-widest uppercase shadow-sm md:transform md:-skew-x-6 max-w-full`}
                    >
                      {pillContent}
                    </span>
                  );
                })}
                {tags.length > 2 && (
                  <span className="hidden md:inline-flex px-1.5 py-0.5 rounded-md bg-white/10 border border-white/20 text-white/90 text-[9px] font-black tracking-widest shadow-sm backdrop-blur-md">
                    +{tags.length - 2}
                  </span>
                )}
              </>
            ) : (
              <span className="px-1.5 md:px-2 py-0.5 rounded-md bg-[#0b1622]/92 md:bg-[#64748b]/20 border border-[#64748b]/40 text-[#cbd5e1] text-[9px] font-black tracking-wider md:tracking-widest uppercase shadow-sm md:backdrop-blur-md md:transform md:-skew-x-6">
                <span className="block md:transform md:skew-x-6">
                  Uma Musume
                </span>
              </span>
            )}
          </div>
        </div>

        {/* Top-Right Bookmark + Desktop Read Status */}
        <div className="absolute top-2 right-2 z-30 flex flex-col items-end gap-1.5">
          <div className="bg-black/70 md:bg-black/50 md:backdrop-blur-sm rounded-lg p-0.5 border border-white/10 shadow-lg pointer-events-auto transition-transform hover:scale-105 active:scale-95">
            <BookmarkButton
              item={{
                tweetId: transId,
                origId,
                title: `${artistName} (TL by ${formatHandle(translatorName)})`,
                coverImage: displayThumbnail || undefined,
                artistName,
                translatorHandle: translatorName,
                tagSlugs: tags
                  .map((t) => t.slug)
                  .filter((s): s is string => Boolean(s) && s !== "umamusume")
                  .slice(0, 6),
              }}
            />
          </div>
          {isRead && (
            <span
              className="hidden md:inline-flex px-1.5 py-0.5 rounded-md bg-emerald-950/85 border border-emerald-500/40 text-emerald-300 text-[8px] font-black tracking-wider uppercase shadow-sm backdrop-blur-sm pointer-events-none"
              title="You have read this comic"
            >
              ✓ Read
            </span>
          )}
        </div>

        {/* Mobile-only Bottom-Left Series Badge */}
        {seriesTitle && (
          <div className="md:hidden absolute bottom-1.5 left-1.5 max-w-[66%] z-20">
            {seriesSlug ? (
              <Link
                href={`/series/${seriesSlug}`}
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#1c1405]/92 border border-[#f59e0b]/50 text-[#fbbf24] text-[8px] font-black tracking-wider uppercase truncate max-w-full shadow-sm"
              >
                <span>📚</span>
                <span className="truncate">
                  {chapterLabel ? chapterLabel : seriesTitle}
                </span>
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#1c1405]/92 border border-[#f59e0b]/50 text-[#fbbf24] text-[8px] font-black tracking-wider uppercase truncate max-w-full">
                📚 {chapterLabel || "Series"}
              </span>
            )}
          </div>
        )}

        {/* Mobile-only Bottom-Right Page / Part / Read Badges */}
        {(isRead || partsCount > 1 || totalPages > 1) && (
          <div className="md:hidden absolute bottom-1.5 right-1.5 flex items-center gap-1 z-20 pointer-events-none">
            {isRead && (
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-950/90 border border-emerald-500/40 text-[8px] font-black text-emerald-300">
                ✓
              </span>
            )}
            {partsCount > 1 ? (
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-950/90 text-[9px] font-black text-emerald-300 border border-emerald-500/35">
                {partsCount}PT·{totalPages}P
              </span>
            ) : (
              totalPages > 1 && (
                <span className="px-1.5 py-0.5 rounded-md bg-black/80 text-[9px] font-black text-[#3db4f2] border border-white/10">
                  {totalPages}P
                </span>
              )
            )}
          </div>
        )}
      </div>

      {/* ================= SINGLE RESPONSIVE METADATA & ACTION FOOTER ================= */}
      <div className="p-2.5 md:px-3 md:pt-3 md:pb-3.5 flex flex-col gap-2 md:gap-2.5 bg-[#0e1b2a] md:bg-transparent border-t border-[#1e2d42] md:border-t-0 flex-1 justify-between md:justify-end md:absolute md:bottom-0 md:inset-x-0 z-30 md:pointer-events-none">
        {/* Desktop Trophy Gold Series Pill */}
        {seriesTitle && (
          <div className="hidden md:flex items-center">
            {seriesSlug ? (
              <Link
                href={`/series/${seriesSlug}`}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#1c1405]/90 hover:bg-[#f59e0b]/25 border border-[#f59e0b]/50 text-[#fbbf24] text-[9px] font-black tracking-wider uppercase max-w-full truncate shadow-md backdrop-blur-md transition"
                title={`${seriesTitle}${chapterLabel ? ` • ${chapterLabel}` : ""}`}
              >
                <span className="shrink-0">📚</span>
                {chapterLabel && (
                  <span className="text-amber-200 shrink-0">
                    {chapterLabel} ·
                  </span>
                )}
                <span className="truncate">{seriesTitle}</span>
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1c1405]/90 border border-[#f59e0b]/50 text-[#fbbf24] text-[9px] font-black tracking-wider uppercase max-w-full truncate">
                📚 {chapterLabel ? `${chapterLabel} · ` : ""}
                {seriesTitle}
              </span>
            )}
          </div>
        )}

        {/* Credits */}
        <div className="flex flex-col gap-1 min-w-0 md:pr-2">
          <div className="flex items-center gap-1.5 min-w-0 md:drop-shadow-md">
            <span className="text-[8px] md:text-[9px] font-black tracking-wider md:tracking-widest bg-linear-to-r from-[#f43f5e] to-[#be123c] text-white px-1 md:px-1.5 py-0.5 rounded shadow-xs md:shadow-sm shrink-0">
              ART
            </span>
            {artistProfileHref ? (
              <Link
                href={artistProfileHref}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto text-xs md:text-[13px] font-bold text-white truncate hover:text-[#f43f5e] transition-colors"
                title={`View artist profile: ${artistName}`}
              >
                {artistName}
              </Link>
            ) : (
              <span
                className="text-xs md:text-[13px] font-bold text-white truncate md:group-hover:text-[#f43f5e] transition-colors"
                title={artistName}
              >
                {artistName}
              </span>
            )}
          </div>

          {translatorName && (
            <div className="flex items-center gap-1.5 min-w-0 md:drop-shadow-md">
              <span className="text-[8px] md:text-[9px] font-black tracking-wider md:tracking-widest bg-linear-to-r from-[#eab308] to-[#ca8a04] text-white px-1 md:px-1.5 py-0.5 rounded shadow-xs md:shadow-sm shrink-0">
                TL
              </span>
              {translatorProfileHref ? (
                <Link
                  href={translatorProfileHref}
                  onClick={(e) => e.stopPropagation()}
                  className="pointer-events-auto text-xs md:text-[13px] font-bold text-[#94a3b8] md:text-[#e2e8f0] truncate hover:text-[#eab308] transition-colors"
                  title={`View translator profile: ${formatHandle(translatorName)}`}
                >
                  {formatHandle(translatorName)}
                </Link>
              ) : (
                <span
                  className="text-xs md:text-[13px] font-bold text-[#94a3b8] md:text-[#e2e8f0] truncate"
                  title={formatHandle(translatorName)}
                >
                  {formatHandle(translatorName)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Action Row & Page/Part/Date Info */}
        <div className="flex items-center justify-between pt-2 border-t border-[#1e2d42]/80 md:border-white/15 pointer-events-auto">
          <div className="flex items-center gap-1.5 md:gap-2.5">
            <a
              href={`https://x.com/i/status/${transId}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 md:gap-1.5 px-1.5 py-1 md:p-0 rounded-md hover:bg-[#152336] md:hover:bg-transparent text-[#8ba0b2] hover:text-[#3db4f2] text-[10px] md:text-[9px] font-bold md:font-black md:tracking-widest md:uppercase transition-colors"
              title="View on X"
              onClick={(e) => e.stopPropagation()}
            >
              <svg
                className="w-3 h-3 md:w-3.5 md:h-3.5"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              <span className="hidden md:inline">X Post</span>
            </a>

            <div onClick={(e) => e.stopPropagation()}>
              <ReportModal
                postId={origId || transId}
                origId={origId}
                transId={transId}
                postTitle={`Comic by ${artistName} (TL by ${translatorName})`}
                thumbnailUrl={smallReportThumb}
                currentTags={tags}
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {viewCount > 0 && (
              <span
                className="hidden md:inline-flex items-center gap-0.5 text-[9px] font-bold text-amber-200/80"
                title={`${viewCount.toLocaleString()} views`}
              >
                <span>👁</span>
                <span>{formatCompactViews(viewCount)}</span>
              </span>
            )}
            {partsCount > 1 ? (
              <span
                className="hidden md:inline-flex px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[9px] font-black text-emerald-300"
                title={`Stitched multi-part comic (${partsCount} tweets, ${totalPages} pages)`}
              >
                🧵 {partsCount}PT·{totalPages}P
              </span>
            ) : (
              totalPages > 1 && (
                <span className="hidden md:inline text-[10px] font-black text-[#3db4f2]">
                  {totalPages}P
                </span>
              )
            )}
            {formattedDate && (
              <span className="text-[9px] font-bold text-[#64748b] shrink-0">
                {formattedDate}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
