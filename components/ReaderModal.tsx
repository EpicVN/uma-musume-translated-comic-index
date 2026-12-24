"use client";

import {
  useEffect,
  useState,
  useRef,
  useMemo,
  useCallback,
  useSyncExternalStore,
} from "react";
import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useReadingTracker } from "@/hooks/useReadingTracker";
import BookmarkButton from "@/components/BookmarkButton";
import ReportModal from "@/components/ReportModal";
import RelatedComicsStrip from "@/components/RelatedComicsStrip";
import { formatMediaUrl } from "@/lib/image-url";
import { getCharacterColor } from "@/lib/character-colors";
import { formatCompactViews, getCreatorHref } from "@/lib/creator-url";
import type {
  AlternativeTranslationItem,
  PostSeriesInfo,
  ThreadPartItem,
} from "@/lib/get-post";

// Lazy-load react-tweet (~78KB JS + 17KB CSS) ONLY for rare fallback comics without cached mediaUrls
const Tweet = dynamic(
  () => import("react-tweet").then((m) => m.Tweet),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-72 rounded-2xl bg-[#050b14] border border-white/10 animate-pulse" />
    ),
  },
);

export interface ComicPostItem {
  id: string;
  origId: string;
  origTweetId?: string;
  origTweetUrl?: string;
  transId: string;
  artistName: string;
  artistHandle?: string;
  translatorName: string;
  translatorDisplayName?: string;
  language?: string | null;
  viewCount?: number;
  postedAt: Date | string;
  origMediaUrls: string[];
  transMediaUrls: string[];
  tags: {
    id: string;
    name: string;
    slug: string;
    jpName?: string | null;
    colorCode?: string | null;
  }[];
  threadParts?: ThreadPartItem[];
  alternativeTranslations?: AlternativeTranslationItem[];
  series?: PostSeriesInfo | null;
  partsCount?: number;
  seriesTitle?: string | null;
  seriesSlug?: string | null;
  chapterLabel?: string | null;
}

interface ReaderModalProps {
  post: ComicPostItem | null;
  isOpen: boolean;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
  hasNext: boolean;
  hasPrev: boolean;
}

type DesktopViewMode = "focus_tl" | "compare" | "focus_raw";
type ReaderWidthMode = "cozy" | "wide" | "full";

const VIEW_MODE_STORAGE_KEY = "uma_reader_view_mode_v2";
const VIEW_MODE_EVENT = "uma_reader_view_mode_updated";
const READER_WIDTH_STORAGE_KEY = "uma_reader_width_v1";
const READER_WIDTH_EVENT = "uma_reader_width_updated";

function subscribeViewMode(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(VIEW_MODE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(VIEW_MODE_EVENT, callback);
  };
}

function getViewModeSnapshot(): DesktopViewMode {
  if (typeof window === "undefined") return "focus_tl";
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === "compare" || saved === "focus_raw" || saved === "focus_tl") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "focus_tl";
}

function getServerViewModeSnapshot(): DesktopViewMode {
  return "focus_tl";
}

function subscribeReaderWidth(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(READER_WIDTH_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(READER_WIDTH_EVENT, callback);
  };
}

function getReaderWidthSnapshot(): ReaderWidthMode {
  if (typeof window === "undefined") return "wide";
  try {
    const saved = window.localStorage.getItem(READER_WIDTH_STORAGE_KEY);
    if (saved === "cozy" || saved === "wide" || saved === "full") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "wide";
}

function getServerReaderWidthSnapshot(): ReaderWidthMode {
  return "wide";
}

function formatHandle(handle?: string) {
  if (!handle) return "";
  return handle.startsWith("@") ? handle : `@${handle}`;
}

export default function ReaderModal({
  post,
  isOpen,
  onClose,
  onNext,
  onPrev,
  hasNext,
  hasPrev,
}: ReaderModalProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromSource = searchParams.get("from");
  const isLibrarySource =
    fromSource === "bookmarks" || fromSource === "history";
  const { recordProgress } = useReadingTracker();

  // Mobile viewport tab mode: 'trans' | 'raw' | 'both'
  const [mobileTab, setMobileTab] = useState<"trans" | "raw" | "both">("trans");

  // Desktop viewport mode: hydration-safe via useSyncExternalStore (SSR matches 'focus_tl', then syncs saved preference)
  const desktopMode = useSyncExternalStore(
    subscribeViewMode,
    getViewModeSnapshot,
    getServerViewModeSnapshot,
  );

  // Desktop page column width preference: 'cozy' | 'wide' | 'full'
  const readerWidth = useSyncExternalStore(
    subscribeReaderWidth,
    getReaderWidthSnapshot,
    getServerReaderWidthSnapshot,
  );

  const cycleReaderWidth = () => {
    const next: ReaderWidthMode =
      readerWidth === "cozy"
        ? "wide"
        : readerWidth === "wide"
          ? "full"
          : "cozy";
    try {
      window.localStorage.setItem(READER_WIDTH_STORAGE_KEY, next);
      window.dispatchEvent(new Event(READER_WIDTH_EVENT));
    } catch {}
  };

  const singleColumnWidthClass =
    readerWidth === "cozy"
      ? "max-w-xl"
      : readerWidth === "full"
        ? "max-w-5xl"
        : "max-w-3xl";

  const compareColumnWidthClass =
    readerWidth === "cozy"
      ? "max-w-md"
      : readerWidth === "full"
        ? "max-w-2xl"
        : "max-w-lg";

  // Context-aware arrow navigation: default to Series chapters ONLY when opened from /series/[slug]
  // (or after explicitly stepping inside the Series bar); default to Feed order when opened from All Comics.
  const [preferSeriesNav, setPreferSeriesNav] = useState(
    () => fromSource === "series",
  );

  // Full-resolution 1:1 Lightbox Zoom state
  const [zoomState, setZoomState] = useState<{
    urls: string[];
    index: number;
    actualSize: boolean;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const handleSetDesktopMode = (mode: DesktopViewMode) => {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
      window.dispatchEvent(new Event(VIEW_MODE_EVENT));
    } catch {}
  };

  // Touch swipe handling
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const navigateToChapter = useCallback(
    (origId: string, tlTweetId?: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("from", "series");
      if (tlTweetId) {
        params.set("tl", tlTweetId);
      } else {
        params.delete("tl");
      }
      const qs = params.toString() ? `?${params.toString()}` : "";
      router.replace(`/post/${origId}${qs}`, { scroll: false });
    },
    [router, searchParams],
  );

  const useSeriesArrows =
    Boolean(post?.series) && !isLibrarySource && preferSeriesNav;

  const prevSeriesChapter = post?.series?.prevChapter || null;
  const nextSeriesChapter = post?.series?.nextChapter || null;

  const effectiveHasPrev = useSeriesArrows
    ? Boolean(prevSeriesChapter)
    : hasPrev;
  const effectiveHasNext = useSeriesArrows
    ? Boolean(nextSeriesChapter)
    : hasNext;

  const handleEffectivePrev = useCallback(() => {
    if (useSeriesArrows && prevSeriesChapter) {
      navigateToChapter(
        prevSeriesChapter.origId,
        prevSeriesChapter.tlTweetId,
      );
      return;
    }
    onPrev();
  }, [useSeriesArrows, prevSeriesChapter, navigateToChapter, onPrev]);

  const handleEffectiveNext = useCallback(() => {
    if (useSeriesArrows && nextSeriesChapter) {
      navigateToChapter(
        nextSeriesChapter.origId,
        nextSeriesChapter.tlTweetId,
      );
      return;
    }
    onNext();
  }, [useSeriesArrows, nextSeriesChapter, navigateToChapter, onNext]);

  const navRefs = useRef({
    onNext: handleEffectiveNext,
    onPrev: handleEffectivePrev,
    onClose,
    hasNext: effectiveHasNext,
    hasPrev: effectiveHasPrev,
    zoomState,
  });
  useEffect(() => {
    navRefs.current = {
      onNext: handleEffectiveNext,
      onPrev: handleEffectivePrev,
      onClose,
      hasNext: effectiveHasNext,
      hasPrev: effectiveHasPrev,
      zoomState,
    };
  });

  // Record reading history once per comic
  const currentPostKey = post?.transId || post?.id;
  const lastRecordedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      lastRecordedKeyRef.current = null;
      return;
    }
    if (!post || !currentPostKey) return;

    if (lastRecordedKeyRef.current === currentPostKey) return;
    lastRecordedKeyRef.current = currentPostKey;

    const totalPages =
      post.transMediaUrls.length > 0
        ? post.transMediaUrls.length
        : post.origMediaUrls.length > 0
          ? post.origMediaUrls.length
          : 1;

    const savedTagSlugs = (post.tags || [])
      .map((t) => t.slug)
      .filter((s) => Boolean(s) && s !== "umamusume")
      .slice(0, 6);

    recordProgress({
      tweetId: post.transId,
      origId: post.origId || post.id,
      title: `${post.artistName} (TL by ${formatHandle(post.translatorName)})`,
      coverImage: post.transMediaUrls[0] || post.origMediaUrls[0] || undefined,
      artistName: post.artistName,
      translatorHandle: post.translatorName,
      lastReadPageIndex: 0,
      totalPages,
      seriesSlug: post.series?.slug || post.seriesSlug || undefined,
      chapterLabel:
        post.series?.currentLabel || post.chapterLabel || undefined,
      tagSlugs: savedTagSlugs,
    });
  }, [isOpen, post, currentPostKey, recordProgress]);

  // Privacy-friendly view counter (1.2s dwell + once per comic per browser session)
  useEffect(() => {
    if (!isOpen || !post?.transId) return;
    const targetTransId = post.transId;
    const SESSION_KEY = "uma_viewed_posts_v1";

    try {
      const raw = window.sessionStorage.getItem(SESSION_KEY);
      const viewed: string[] = raw ? JSON.parse(raw) : [];
      if (viewed.includes(targetTransId)) return;
    } catch {
      // continue without sessionStorage
    }

    const timer = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(SESSION_KEY);
        const viewed: string[] = raw ? JSON.parse(raw) : [];
        if (viewed.includes(targetTransId)) return;
        const updated = [...viewed.slice(-199), targetTransId];
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }

      fetch("/api/views", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transId: targetTransId }),
        keepalive: true,
      }).catch(() => {});
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [isOpen, post?.transId]);

  // Keyboard shortcuts & scroll lock (Lightbox Zoom takes priority over Modal!)
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(
          (e.target as HTMLElement)?.tagName,
        )
      ) {
        return;
      }

      const activeZoom = navRefs.current.zoomState;
      if (activeZoom) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setZoomState(null);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          setZoomState((prev) =>
            prev && prev.index < prev.urls.length - 1
              ? { ...prev, index: prev.index + 1 }
              : prev,
          );
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          setZoomState((prev) =>
            prev && prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev,
          );
        } else if (e.key === "f" || e.key === "F") {
          e.preventDefault();
          setZoomState((prev) =>
            prev ? { ...prev, actualSize: !prev.actualSize } : prev,
          );
        }
        return;
      }

      if (e.key === "ArrowRight") {
        if (navRefs.current.hasNext) {
          e.preventDefault();
          navRefs.current.onNext();
        }
      } else if (e.key === "ArrowLeft") {
        if (navRefs.current.hasPrev) {
          e.preventDefault();
          navRefs.current.onPrev();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        navRefs.current.onClose();
      } else if (e.key === "f" || e.key === "F") {
        const urls =
          post?.transMediaUrls && post.transMediaUrls.length > 0
            ? post.transMediaUrls
            : post?.origMediaUrls || [];
        if (urls.length > 0) {
          e.preventDefault();
          setZoomState({ urls, index: 0, actualSize: false });
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [isOpen, post]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (zoomState) return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (zoomState) return;
    if (touchStartX.current === null || touchStartY.current === null) return;

    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    const deltaY = e.changedTouches[0].clientY - touchStartY.current;

    if (Math.abs(deltaX) > 60 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
      if (deltaX < 0 && effectiveHasNext) {
        handleEffectiveNext();
      } else if (deltaX > 0 && effectiveHasPrev) {
        handleEffectivePrev();
      }
    }

    touchStartX.current = null;
    touchStartY.current = null;
  };

  // Build flat page descriptors with Multi-part Thread boundaries
  const stitchedPages = useMemo(() => {
    if (!post) return [];
    const parts =
      post.threadParts && post.threadParts.length > 0
        ? post.threadParts
        : [
            {
              partNumber: 1,
              tweetId: post.transId,
              tweetUrl: `https://x.com/i/status/${post.transId}`,
              mediaUrls: post.transMediaUrls,
            },
          ];

    const result: {
      url: string;
      globalPageIndex: number;
      partNumber: number;
      totalParts: number;
      isFirstOfChildPart: boolean;
      partPageCount: number;
      partTweetUrl: string;
    }[] = [];

    let gIdx = 0;
    for (let pIdx = 0; pIdx < parts.length; pIdx++) {
      const part = parts[pIdx];
      for (let mIdx = 0; mIdx < part.mediaUrls.length; mIdx++) {
        result.push({
          url: part.mediaUrls[mIdx],
          globalPageIndex: gIdx,
          partNumber: part.partNumber || pIdx + 1,
          totalParts: parts.length,
          isFirstOfChildPart: pIdx > 0 && mIdx === 0,
          partPageCount: part.mediaUrls.length,
          partTweetUrl:
            part.tweetUrl || `https://x.com/i/status/${part.tweetId}`,
        });
        gIdx++;
      }
    }
    return result;
  }, [post]);

  if (!isOpen || !post) return null;

  const isOrigPixiv =
    Boolean(post.origTweetUrl?.includes("pixiv.net")) ||
    Boolean(post.origTweetId?.startsWith("pixiv-"));

  const pixivIllustId = post.origTweetId?.startsWith("pixiv-")
    ? post.origTweetId.replace("pixiv-", "")
    : null;

  const origSourceUrl =
    post.origTweetUrl ||
    (isOrigPixiv && pixivIllustId
      ? `https://www.pixiv.net/artworks/${pixivIllustId}`
      : `https://x.com/i/status/${post.origTweetId || post.origId}`);

  const origSourceLabel = isOrigPixiv ? "Open on Pixiv" : "Open on X";
  const hasMultipleParts = (post.threadParts?.length || 1) > 1;
  const altTranslations = post.alternativeTranslations || [];

  const handleSwitchTranslation = (targetTweetId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tl", targetTweetId);
    router.replace(`/post/${post.origId}?${params.toString()}`, {
      scroll: false,
    });
  };

  const canFilterArtist =
    Boolean(post.artistHandle) && post.artistHandle !== "@unknown";

  const bookmarkPayload = {
    tweetId: post.transId,
    origId: post.origId || post.id,
    title: `${post.artistName} (TL by ${formatHandle(post.translatorName)})`,
    coverImage: post.transMediaUrls[0] || post.origMediaUrls[0] || undefined,
    artistName: post.artistName,
    translatorHandle: post.translatorName,
    tagSlugs: (post.tags || [])
      .map((t) => t.slug)
      .filter((s) => Boolean(s) && s !== "umamusume")
      .slice(0, 6),
  };

  const handleShareLink = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const shareUrl = `${window.location.origin}/post/${post.origId || post.id}${post.transId ? `?tl=${post.transId}` : ""}`;
    try {
      if (
        typeof navigator !== "undefined" &&
        "share" in navigator &&
        window.innerWidth < 640
      ) {
        await navigator.share({
          title: bookmarkPayload.title,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
      window.dispatchEvent(
        new CustomEvent("toast-message", {
          detail: "Comic link copied to clipboard!",
        }),
      );
    } catch {
      // User cancelled native share sheet or clipboard unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050b14]/90 backdrop-blur-md sm:p-4 md:p-6"
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* ================= DESKTOP FLOATING PREV / NEXT ================= */}
      {effectiveHasPrev && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleEffectivePrev();
          }}
          className="fixed left-4 lg:left-6 top-1/2 -translate-y-1/2 z-60 w-12 h-12 lg:w-14 lg:h-14 rounded-full bg-white/5 backdrop-blur-md hover:bg-[#3db4f2]/20 text-[#8ba0b2] hover:text-[#3db4f2] border border-white/10 hover:border-[#3db4f2]/50 transition-all duration-300 shadow-[0_0_15px_rgba(0,0,0,0.5)] hover:shadow-[0_0_30px_rgba(61,180,242,0.4)] active:scale-90 cursor-pointer hidden sm:flex items-center justify-center group"
          title={
            useSeriesArrows
              ? `Previous Chapter: ${post.series?.prevChapter?.label} (←)`
              : "Previous Comic (←)"
          }
        >
          <svg
            className="w-6 h-6 group-hover:-translate-x-1 transition-transform"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15 19l-7-7 7-7"
            />
          </svg>
        </button>
      )}

      {effectiveHasNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleEffectiveNext();
          }}
          className="fixed right-4 lg:right-6 top-1/2 -translate-y-1/2 z-60 w-12 h-12 lg:w-14 lg:h-14 rounded-full bg-white/5 backdrop-blur-md hover:bg-[#3db4f2]/20 text-[#8ba0b2] hover:text-[#3db4f2] border border-white/10 hover:border-[#3db4f2]/50 transition-all duration-300 shadow-[0_0_15px_rgba(0,0,0,0.5)] hover:shadow-[0_0_30px_rgba(61,180,242,0.4)] active:scale-90 cursor-pointer hidden sm:flex items-center justify-center group"
          title={
            useSeriesArrows
              ? `Next Chapter: ${post.series?.nextChapter?.label} (→)`
              : "Next Comic (→)"
          }
        >
          <svg
            className="w-6 h-6 group-hover:translate-x-1 transition-transform"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 5l7 7-7 7"
            />
          </svg>
        </button>
      )}

      {/* ================= MAIN MODAL CONTAINER ================= */}
      <div
        className="bg-[#0f1724]/95 backdrop-blur-xl border-0 sm:border border-[#1e2d42]/80 sm:rounded-3xl max-w-6xl w-full h-full sm:h-auto sm:max-h-[94vh] flex flex-col overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.8)] relative ring-1 ring-white/5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="sticky top-0 z-30 flex flex-col sm:flex-row sm:items-center justify-between px-4 sm:px-5 py-2.5 sm:py-3 bg-linear-to-b from-[#0a111a] to-[#0a111a]/90 backdrop-blur-md border-b border-[#1e2d42] shrink-0 gap-2 sm:gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 flex-1 min-w-0">
            {/* Credits HUD + Mobile Quick Actions */}
            <div className="flex items-center justify-between w-full sm:w-auto gap-2">
              <div className="flex items-center gap-2 truncate">
                {/* ART (Clickable to Creator Profile) */}
                <div className="flex items-center gap-1.5 drop-shadow-md min-w-0">
                  <span className="text-[9px] font-black tracking-widest bg-linear-to-r from-[#f43f5e] to-[#be123c] text-white px-1.5 py-0.5 rounded shadow-xs shrink-0">
                    ART
                  </span>
                  {canFilterArtist && getCreatorHref(post.artistHandle) ? (
                    <Link
                      href={getCreatorHref(post.artistHandle)!}
                      className="text-[12px] sm:text-[13px] font-bold text-white hover:text-[#f43f5e] transition-colors truncate max-w-28 sm:max-w-44"
                      title={`View artist profile: ${post.artistName}`}
                    >
                      {post.artistName}
                    </Link>
                  ) : (
                    <span className="text-[12px] sm:text-[13px] font-bold text-white truncate max-w-28 sm:max-w-44">
                      {post.artistName}
                    </span>
                  )}
                </div>

                <svg
                  className="w-3.5 h-3.5 text-[#3db4f2] opacity-60 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M13 5l7 7-7 7M5 5l7 7-7 7"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>

                {/* TL (Clickable or Multi-TL Dropdown) */}
                <div className="flex items-center gap-1.5 drop-shadow-md min-w-0">
                  <span className="text-[9px] font-black tracking-widest bg-linear-to-r from-[#eab308] to-[#ca8a04] text-white px-1.5 py-0.5 rounded shadow-xs shrink-0">
                    TL
                  </span>
                  {altTranslations.length > 1 ? (
                    <select
                      value={post.transId}
                      onChange={(e) => handleSwitchTranslation(e.target.value)}
                      className="bg-[#132238] border border-[#eab308]/40 text-[#fef08a] text-[11px] font-bold rounded-lg px-2 py-0.5 focus:outline-none focus:border-[#eab308] cursor-pointer max-w-36"
                      title="Switch translator version"
                    >
                      {altTranslations.map((alt) => (
                        <option key={alt.tweetId} value={alt.tweetId}>
                          {formatHandle(alt.translatorHandle)} (
                          {alt.language.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  ) : getCreatorHref(post.translatorName) ? (
                    <Link
                      href={getCreatorHref(post.translatorName)!}
                      className="text-[12px] sm:text-[13px] font-bold text-[#e2e8f0] hover:text-[#eab308] transition-colors truncate max-w-28 sm:max-w-40"
                      title={`View translator profile: ${formatHandle(post.translatorName)}`}
                    >
                      {formatHandle(post.translatorName)}
                    </Link>
                  ) : (
                    <span className="text-[12px] sm:text-[13px] font-bold text-[#e2e8f0] truncate max-w-28 sm:max-w-40">
                      {formatHandle(post.translatorName)}
                    </span>
                  )}
                </div>

                {/* Multi-part Thread & Views Badges */}
                {hasMultipleParts && (
                  <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-black tracking-wider shrink-0">
                    🧵 {post.threadParts?.length} PARTS ·{" "}
                    {post.transMediaUrls.length}P
                  </span>
                )}
                {post.viewCount && post.viewCount > 0 ? (
                  <span
                    className="hidden xl:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/12 border border-amber-400/30 text-amber-200 text-[10px] font-bold shrink-0"
                    title={`${post.viewCount.toLocaleString()} views`}
                  >
                    <span>👁</span>
                    <span>{formatCompactViews(post.viewCount)}</span>
                  </span>
                ) : null}
              </div>

              {/* Mobile Actions: Report + Close */}
              <div className="flex items-center gap-1.5 sm:hidden shrink-0">
                <ReportModal
                  postId={post.origId}
                  origId={post.origId}
                  transId={post.transId}
                  postTitle={`Comic by ${post.artistName} (TL by ${post.translatorName})`}
                  thumbnailUrl={post.transMediaUrls[0] || post.origMediaUrls[0]}
                  currentTags={post.tags}
                />
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-xl text-[#8ba0b2] hover:text-white bg-white/5 border border-white/10 active:scale-95"
                  title="Close"
                >
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2.5}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>
            </div>

            {/* Clickable Character Tags Slider with Signature Uma Colors */}
            {post.tags && post.tags.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] scrollbar-none py-0.5 max-w-full">
                {post.tags.map((tag) => {
                  const accent = getCharacterColor(tag.slug, tag.colorCode);
                  return (
                    <Link
                      key={tag.id || tag.slug || tag.name}
                      href={`/?tag=${encodeURIComponent(tag.slug)}`}
                      style={{
                        borderColor: `${accent}55`,
                        backgroundColor: `${accent}18`,
                        color: accent,
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 shadow-xs hover:brightness-125 transition-all"
                      title={`Filter comics featuring ${tag.name}`}
                    >
                      <span className="opacity-70">#</span>
                      {tag.name}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {/* Mobile View Switcher */}
          <div className="flex sm:hidden items-center justify-between w-full bg-[#050b14] p-1 rounded-xl border border-[#1e2d42] shadow-inner">
            <button
              type="button"
              onClick={() => setMobileTab("trans")}
              className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wider rounded-lg transition-all ${
                mobileTab === "trans"
                  ? "bg-linear-to-r from-[#10b981] to-[#059669] text-white shadow-md"
                  : "text-[#64748b]"
              }`}
            >
              Trans ({post.transMediaUrls.length}P)
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("raw")}
              className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wider rounded-lg transition-all ${
                mobileTab === "raw"
                  ? "bg-linear-to-r from-[#f43f5e] to-[#be123c] text-white shadow-md"
                  : "text-[#64748b]"
              }`}
            >
              Raw
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("both")}
              className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wider rounded-lg transition-all ${
                mobileTab === "both"
                  ? "bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white shadow-md"
                  : "text-[#64748b]"
              }`}
            >
              Compare
            </button>
          </div>

          {/* Desktop View Mode Switcher + Actions */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            {/* Desktop View Mode Pill */}
            <div className="flex items-center bg-[#050b14] p-1 rounded-xl border border-[#1e2d42]">
              <button
                type="button"
                onClick={() => handleSetDesktopMode("focus_tl")}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                  desktopMode === "focus_tl"
                    ? "bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white shadow-sm"
                    : "text-[#64748b] hover:text-white"
                }`}
                title="Wide single-column Translated view"
              >
                Focus TL
              </button>
              <button
                type="button"
                onClick={() => handleSetDesktopMode("compare")}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                  desktopMode === "compare"
                    ? "bg-linear-to-r from-[#10b981] to-[#059669] text-white shadow-sm"
                    : "text-[#64748b] hover:text-white"
                }`}
                title="Side-by-side Original Raw & Translated comparison"
              >
                Compare
              </button>
              <button
                type="button"
                onClick={() => handleSetDesktopMode("focus_raw")}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                  desktopMode === "focus_raw"
                    ? "bg-linear-to-r from-[#f43f5e] to-[#be123c] text-white shadow-sm"
                    : "text-[#64748b] hover:text-white"
                }`}
                title="Wide Original Raw view"
              >
                Raw
              </button>
            </div>

            {/* Reader Width Cycler (Cozy / Wide / Full) */}
            <button
              type="button"
              onClick={cycleReaderWidth}
              className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-black uppercase tracking-wider text-[#9ab3cc] hover:text-white transition-all cursor-pointer"
              title="Cycle page width: Cozy / Wide / Full"
            >
              <span>↔</span>
              <span>{readerWidth}</span>
            </button>

            <BookmarkButton
              item={bookmarkPayload}
              className="p-2 rounded-xl border border-white/10 hover:border-rose-400/40"
            />

            <button
              type="button"
              onClick={handleShareLink}
              className={`p-2 rounded-xl border transition-all cursor-pointer ${
                copiedLink
                  ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-300"
                  : "bg-white/5 hover:bg-[#3db4f2]/15 border-white/10 hover:border-[#3db4f2]/40 text-[#8ba0b2] hover:text-[#3db4f2]"
              }`}
              title={copiedLink ? "Copied!" : "Copy comic link"}
              aria-label="Copy comic link"
            >
              {copiedLink ? (
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.5}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M5 13l4 4L19 7"
                  />
                </svg>
              ) : (
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"
                  />
                </svg>
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowShortcuts((v) => !v);
                }}
                className={`hidden lg:flex w-8 h-8 rounded-xl border items-center justify-center text-xs font-black transition-all cursor-pointer ${
                  showShortcuts
                    ? "bg-[#3db4f2]/20 border-[#3db4f2]/50 text-[#3db4f2]"
                    : "bg-white/5 hover:bg-white/10 border-white/10 text-[#8ba0b2] hover:text-white"
                }`}
                title="Keyboard shortcuts"
                aria-label="Keyboard shortcuts"
              >
                ?
              </button>
              {showShortcuts && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-10 z-50 w-60 rounded-2xl bg-[#0a1320]/98 border border-[#253c59] shadow-2xl p-3.5 space-y-2 text-[11px]"
                >
                  <div className="font-black text-white uppercase tracking-wider text-[10px]">
                    Keyboard Shortcuts
                  </div>
                  <div className="flex items-center justify-between text-[#9ab3cc]">
                    <span>Prev / Next</span>
                    <span className="flex gap-1">
                      <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono text-[10px]">←</kbd>
                      <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono text-[10px]">→</kbd>
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[#9ab3cc]">
                    <span>Fullscreen 1:1 Zoom</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono text-[10px]">F</kbd>
                  </div>
                  <div className="flex items-center justify-between text-[#9ab3cc]">
                    <span>Close Reader</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono text-[10px]">Esc</kbd>
                  </div>
                </div>
              )}
            </div>

            <ReportModal
              postId={post.origId}
              origId={post.origId}
              transId={post.transId}
              postTitle={`Comic by ${post.artistName} (TL by ${post.translatorName})`}
              thumbnailUrl={post.transMediaUrls[0] || post.origMediaUrls[0]}
              currentTags={post.tags}
            />

            <a
              href={`https://x.com/i/status/${post.transId}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-[#3db4f2]/20 text-[#8ba0b2] hover:text-[#3db4f2] text-[10px] font-black tracking-widest uppercase transition-all border border-white/10 hover:border-[#3db4f2]/50 shadow-sm"
              title="Open translated post on X"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              <span className="hidden lg:inline">X Post</span>
            </a>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-[#64748b] hover:text-rose-400 bg-white/5 hover:bg-rose-500/10 transition-colors border border-transparent hover:border-rose-500/30 cursor-pointer"
              title="Close (Esc)"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* ================= SERIES CHAPTER NAVIGATION BAR ================= */}
        {post.series && (
          <div className="z-20 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2 bg-linear-to-r from-[#1c1608]/95 via-[#131d2e]/95 to-[#0d1726]/95 border-b border-[#f59e0b]/30 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-[#f59e0b]/20 border border-[#f59e0b]/45 text-[#fbbf24] text-[9px] font-black tracking-widest uppercase shrink-0">
                SERIES
              </span>
              <Link
                href={`/series/${post.series.slug}`}
                className="text-xs sm:text-[13px] font-black text-amber-100 hover:text-[#fbbf24] truncate transition-colors"
                title={`Open series overview: ${post.series.title}`}
              >
                {post.series.title}
              </Link>
              <span className="text-[10px] font-bold text-[#94a3b8] shrink-0">
                ({post.series.currentIndex + 1}/{post.series.totalChapters})
              </span>
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                disabled={!post.series.prevChapter}
                onClick={() =>
                  post.series?.prevChapter &&
                  navigateToChapter(
                    post.series.prevChapter.origId,
                    post.series.prevChapter.tlTweetId,
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-[#f59e0b]/20 disabled:opacity-30 border border-white/10 hover:border-[#f59e0b]/40 text-[10px] font-black text-amber-200 uppercase tracking-wider transition cursor-pointer disabled:cursor-not-allowed"
              >
                ← Prev Ch.
              </button>

              <select
                value={post.origId}
                onChange={(e) => {
                  const target = post.series?.chapters.find(
                    (c) => c.origId === e.target.value,
                  );
                  if (target) {
                    navigateToChapter(target.origId, target.tlTweetId);
                  }
                }}
                className="bg-[#0b1622] border border-[#f59e0b]/35 text-amber-100 text-[11px] font-bold rounded-lg px-2 py-1 focus:outline-none focus:border-[#f59e0b] cursor-pointer max-w-36"
              >
                {post.series.chapters.map((ch) => (
                  <option key={ch.origId} value={ch.origId}>
                    {ch.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!post.series.nextChapter}
                onClick={() =>
                  post.series?.nextChapter &&
                  navigateToChapter(
                    post.series.nextChapter.origId,
                    post.series.nextChapter.tlTweetId,
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-[#f59e0b]/20 hover:bg-[#f59e0b]/35 disabled:opacity-30 border border-[#f59e0b]/45 text-[10px] font-black text-amber-100 uppercase tracking-wider transition cursor-pointer disabled:cursor-not-allowed"
              >
                Next Ch. →
              </button>

              {!isLibrarySource && (
                <button
                  type="button"
                  onClick={() => setPreferSeriesNav((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[9px] font-bold transition cursor-pointer ${
                    preferSeriesNav
                      ? "bg-[#f59e0b]/15 border-[#f59e0b]/40 text-amber-200"
                      : "bg-black/40 border-white/15 text-[#8ba0b2] hover:text-white"
                  }`}
                  title="Toggle whether ←/→ arrow keys step through Feed order or Series chapters"
                >
                  ←/→: {preferSeriesNav ? "Series" : "Feed"}
                </button>
              )}
            </div>
          </div>
        )}

        {/* ================= COMIC PAGES SCROLL BODY ================= */}
        <div className="overflow-y-auto overflow-x-hidden p-3 sm:p-6 flex-1 pb-32 sm:pb-8 custom-scrollbar bg-[#0f1724]">
          <div
            className={`grid grid-cols-1 ${
              desktopMode === "compare" ? "md:grid-cols-2" : "md:grid-cols-1"
            } gap-4 sm:gap-8 items-start max-w-7xl mx-auto`}
          >
            {/* --- COLUMN 1: ORIGINAL RAW --- */}
            <div
              className={`flex-col items-center w-full ${
                mobileTab === "trans" ? "hidden" : "flex"
              } ${
                desktopMode === "focus_tl" ? "md:hidden" : "md:flex"
              }`}
            >
              <div
                className={`w-full ${
                  desktopMode === "focus_raw"
                    ? singleColumnWidthClass
                    : compareColumnWidthClass
                } flex justify-between items-center mb-2.5 sm:mb-3 px-1 sm:px-2`}
              >
                <span className="font-black text-[11px] text-[#f43f5e] uppercase tracking-widest bg-[#f43f5e]/10 px-3 py-1 rounded-full border border-[#f43f5e]/20">
                  Original Raw ({post.origMediaUrls.length || 1}P)
                </span>
                <a
                  href={origSourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`text-[#8ba0b2] hover:text-white bg-white/5 active:bg-white/10 px-2.5 py-1 rounded-lg border border-white/10 font-bold text-[10px] tracking-wider transition-colors flex items-center gap-1.5 shrink-0 ${
                    isOrigPixiv
                      ? "hover:bg-[#0096fa]/20 hover:border-[#0096fa]/40 hover:text-[#0096fa]"
                      : "hover:bg-[#f43f5e]/20 hover:border-[#f43f5e]/40"
                  }`}
                >
                  <span>{origSourceLabel}</span>
                  <svg
                    className="w-3 h-3"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2.5}
                      d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                    />
                  </svg>
                </a>
              </div>

              {post.origMediaUrls.length > 0 ? (
                <div
                  className={`flex flex-col gap-4 sm:gap-5 w-full min-h-[65vh] ${
                    desktopMode === "focus_raw"
                      ? singleColumnWidthClass
                      : compareColumnWidthClass
                  }`}
                >
                  {post.origMediaUrls.map((url, idx) => (
                    <div
                      key={url || idx}
                      onClick={() =>
                        setZoomState({
                          urls: post.origMediaUrls,
                          index: idx,
                          actualSize: false,
                        })
                      }
                      className="relative w-full rounded-2xl overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.5)] ring-1 ring-white/10 group bg-[#050b14] cursor-zoom-in"
                      title="Click to open full-resolution zoom (F)"
                    >
                      <Image
                        src={formatMediaUrl(url, "large")}
                        alt={`Original art page ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto object-contain block select-none"
                        width={0}
                        height={0}
                        sizes="(max-width: 768px) 100vw, 800px"
                        loading={idx === 0 ? "eager" : "lazy"}
                        unoptimized
                      />

                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                        {post.origMediaUrls.length > 1 && (
                          <span className="bg-black/50 backdrop-blur-sm text-white/80 text-[9px] font-bold px-2 py-0.5 rounded-full">
                            P.{idx + 1}/{post.origMediaUrls.length}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : isOrigPixiv ? (
                <div className="w-full max-w-lg p-6 rounded-2xl bg-[#050b14] border border-white/10 text-center flex flex-col items-center justify-center gap-3">
                  <span className="text-2xl">🎨</span>
                  <p className="text-xs text-[#8ba0b2]">
                    Pixiv illustration has no cached raw images.
                  </p>
                  <a
                    href={origSourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-[#0096fa]/20 hover:bg-[#0096fa]/30 text-[#0096fa] text-xs font-bold border border-[#0096fa]/40 transition"
                  >
                    View Artwork on Pixiv
                  </a>
                </div>
              ) : (
                <div
                  className="w-full max-w-lg min-h-72 [data-theme='dark'] [&_.react-tweet-theme]:bg-[#050b14]! [&_.react-tweet-theme]:border-white/10! [&_.react-tweet-theme]:rounded-2xl!"
                  data-theme="dark"
                >
                  <Tweet id={post.origTweetId || post.origId} />
                </div>
              )}
            </div>

            {/* --- COLUMN 2: TRANSLATED (SEAMLESS MULTI-PART STITCHED) --- */}
            <div
              className={`flex-col items-center w-full ${
                mobileTab === "raw" ? "hidden" : "flex"
              } ${
                desktopMode === "focus_raw" ? "md:hidden" : "md:flex"
              }`}
            >
              <div
                className={`w-full ${
                  desktopMode === "focus_tl"
                    ? singleColumnWidthClass
                    : compareColumnWidthClass
                } flex justify-between items-center mb-2.5 sm:mb-3 px-1 sm:px-2 gap-2`}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-black text-[11px] text-[#3db4f2] uppercase tracking-widest bg-[#3db4f2]/10 px-3 py-1 rounded-full border border-[#3db4f2]/20">
                    Translated ({(post.language || "EN").toUpperCase()} ·{" "}
                    {stitchedPages.length || 1}P)
                  </span>
                  {stitchedPages.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setZoomState({
                          urls: post.transMediaUrls,
                          index: 0,
                          actualSize: false,
                        })
                      }
                      className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold text-[#8ba0b2] hover:text-white bg-white/5 hover:bg-white/10 px-2.5 py-1 rounded-full border border-white/10 transition cursor-pointer"
                      title="Open Lightbox Zoom (Shortcut: F)"
                    >
                      🔍 Zoom (F)
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {desktopMode === "focus_tl" && (
                    <a
                      href={origSourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="hidden sm:flex text-[#8ba0b2] hover:text-[#f43f5e] bg-white/5 hover:bg-[#f43f5e]/15 px-2.5 py-1 rounded-lg border border-white/10 hover:border-[#f43f5e]/40 font-bold text-[10px] tracking-wider transition-colors items-center gap-1"
                    >
                      <span>Raw Source</span>
                      <span>↗</span>
                    </a>
                  )}
                  <a
                    href={`https://x.com/i/status/${post.transId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#8ba0b2] hover:text-white bg-white/5 hover:bg-[#3db4f2]/20 active:bg-white/10 px-2.5 py-1 rounded-lg border border-white/10 hover:border-[#3db4f2]/40 font-bold text-[10px] tracking-wider transition-colors flex items-center gap-1.5"
                  >
                    <span>Open on X</span>
                    <svg
                      className="w-3 h-3"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2.5}
                        d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                      />
                    </svg>
                  </a>
                </div>
              </div>

              {stitchedPages.length > 0 ? (
                <div
                  className={`flex flex-col gap-3.5 sm:gap-5 w-full min-h-[70vh] ${
                    desktopMode === "focus_tl"
                      ? singleColumnWidthClass
                      : compareColumnWidthClass
                  }`}
                >
                  {stitchedPages.map((pg) => (
                    <div key={`${pg.partNumber}-${pg.globalPageIndex}-${pg.url}`} className="w-full">
                      {/* Subtle Part Divider for Multi-Part Threads */}
                      {pg.isFirstOfChildPart && (
                        <div className="flex items-center justify-between gap-3 my-2 px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs">
                          <span className="font-black text-[10px] uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
                            <span>🧵</span>
                            Part {pg.partNumber} of {pg.totalParts} (
                            {pg.partPageCount}P)
                          </span>
                          <a
                            href={pg.partTweetUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] font-bold text-emerald-200/80 hover:text-white underline underline-offset-2"
                          >
                            Open Part {pg.partNumber} on X ↗
                          </a>
                        </div>
                      )}

                      <div
                        onClick={() =>
                          setZoomState({
                            urls: post.transMediaUrls,
                            index: pg.globalPageIndex,
                            actualSize: false,
                          })
                        }
                        className="relative w-full rounded-2xl overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.5)] ring-1 ring-white/10 group bg-[#050b14] cursor-zoom-in"
                        title="Click to zoom full-res image"
                      >
                        <Image
                          src={formatMediaUrl(pg.url, "large")}
                          alt={`Translated page ${pg.globalPageIndex + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-auto object-contain block select-none"
                          width={0}
                          height={0}
                          sizes="(max-width: 768px) 100vw, 800px"
                          style={{
                            position: "relative",
                            width: "100%",
                            height: "auto",
                          }}
                          loading={pg.globalPageIndex < 2 ? "eager" : "lazy"}
                          priority={pg.globalPageIndex === 0}
                          fetchPriority={pg.globalPageIndex === 0 ? "high" : undefined}
                          unoptimized
                        />
                        {stitchedPages.length > 1 && (
                          <div className="absolute top-2.5 right-2.5 bg-black/45 group-hover:bg-black/75 backdrop-blur-sm text-[#3db4f2] transition-all text-[9px] font-bold px-2 py-0.5 rounded-full pointer-events-none">
                            P.{pg.globalPageIndex + 1}/{stitchedPages.length}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  className="w-full max-w-lg min-h-72 [data-theme='dark'] [&_.react-tweet-theme]:bg-[#050b14]! [&_.react-tweet-theme]:border-white/10! [&_.react-tweet-theme]:rounded-2xl! [&_.react-tweet-theme_.react-tweet-quoted-tweet]:hidden!"
                  data-theme="dark"
                >
                  <Tweet id={post.transId} />
                </div>
              )}
            </div>
          </div>

          {/* ================= END-OF-PAGE NEXT CHAPTER / NEXT COMIC CARD ================= */}
          {post.series ? (
            <div className="mt-7 max-w-3xl mx-auto rounded-2xl bg-linear-to-r from-[#1c1608]/95 via-[#131e30]/95 to-[#0e1a2c]/95 border border-amber-400/35 p-4 sm:p-5 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                    📚 {post.series.title} ({post.series.currentIndex + 1}/
                    {post.series.totalChapters})
                  </div>
                  <div className="text-sm sm:text-base font-black text-white mt-0.5 truncate">
                    {post.series.nextChapter
                      ? `Up Next: ${post.series.nextChapter.label}`
                      : "You’ve reached the latest translated chapter! ✨"}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {post.series.prevChapter && (
                    <button
                      type="button"
                      onClick={() =>
                        post.series?.prevChapter &&
                        navigateToChapter(
                          post.series.prevChapter.origId,
                          post.series.prevChapter.tlTweetId,
                        )
                      }
                      className="px-3.5 py-2.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/12 text-xs font-bold text-[#e2e8f0] transition cursor-pointer"
                    >
                      ← {post.series.prevChapter.label}
                    </button>
                  )}

                  {post.series.nextChapter ? (
                    <button
                      type="button"
                      onClick={() =>
                        post.series?.nextChapter &&
                        navigateToChapter(
                          post.series.nextChapter.origId,
                          post.series.nextChapter.tlTweetId,
                        )
                      }
                      className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-linear-to-r from-[#f59e0b] to-[#d97706] hover:brightness-110 text-[#0b1622] text-xs font-black tracking-wide shadow-[0_6px_20px_rgba(245,158,11,0.35)] active:scale-95 transition-all cursor-pointer"
                    >
                      Read {post.series.nextChapter.label} →
                    </button>
                  ) : (
                    <Link
                      href={`/series/${post.series.slug}`}
                      className="px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-amber-100 text-xs font-black transition"
                    >
                      View Series Hub →
                    </Link>
                  )}
                </div>
              </div>
            </div>
          ) : (hasPrev || hasNext) ? (
            <div className="mt-7 max-w-3xl mx-auto flex items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={onPrev}
                className="flex-1 py-3 px-4 rounded-2xl bg-[#0a1320] hover:bg-[#132236] disabled:opacity-30 border border-[#1e2d42] hover:border-[#3db4f2]/50 text-xs font-black text-[#cbd5e1] hover:text-white transition-all active:scale-98 cursor-pointer disabled:cursor-not-allowed"
              >
                ← Previous Comic
              </button>
              <button
                type="button"
                disabled={!hasNext}
                onClick={onNext}
                className="flex-1 py-3 px-4 rounded-2xl bg-linear-to-r from-[#12263f] to-[#0e1d31] hover:from-[#3db4f2]/25 hover:to-[#2563eb]/25 disabled:opacity-30 border border-[#3db4f2]/40 text-xs font-black text-white transition-all active:scale-98 cursor-pointer disabled:cursor-not-allowed"
              >
                Next Comic →
              </button>
            </div>
          ) : null}

          {/* Discovery Shelf: More by Artist / Same Character */}
          <RelatedComicsStrip
            origId={post.origId || post.id}
            artistHandle={post.artistHandle}
            artistName={post.artistName}
            primaryTag={
              post.tags?.[0]
                ? { slug: post.tags[0].slug, name: post.tags[0].name }
                : null
            }
          />
        </div>

        {/* ================= FLOATING MOBILE BOTTOM DOCK ================= */}
        <div className="sm:hidden fixed bottom-4 inset-x-3 z-70 bg-[#0a111a]/95 backdrop-blur-xl border border-[#1e2d42] p-2 rounded-2xl flex items-center justify-between gap-2 shadow-[0_10px_40px_rgba(0,0,0,0.8)] ring-1 ring-white/5">
          <button
            type="button"
            disabled={!effectiveHasPrev}
            onClick={handleEffectivePrev}
            className="flex-1 py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-30 border border-white/10 text-white font-black text-[11px] tracking-widest uppercase flex items-center justify-center gap-1.5 active:scale-95 transition-all"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.5}
                d="M15 19l-7-7 7-7"
              />
            </svg>
            {useSeriesArrows ? "PREV CH" : "PREV"}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                setMobileTab((prev) => (prev === "raw" ? "trans" : "raw"))
              }
              className={`px-2.5 py-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider transition-all active:scale-95 ${
                mobileTab === "raw"
                  ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                  : "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
              }`}
              title="Quick switch between Translated and Original Raw"
            >
              {mobileTab === "raw" ? "RAW" : "TL"}
            </button>
            <BookmarkButton
              item={bookmarkPayload}
              className="p-2.5 rounded-xl border border-white/10"
            />
            <button
              type="button"
              onClick={handleShareLink}
              className={`p-2.5 rounded-xl border transition-all active:scale-95 ${
                copiedLink
                  ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-300"
                  : "bg-white/5 border-white/10 text-[#9ab3cc]"
              }`}
              title="Share / Copy link"
              aria-label="Share comic link"
            >
              {copiedLink ? (
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.5}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M5 13l4 4L19 7"
                  />
                </svg>
              ) : (
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
                  />
                </svg>
              )}
            </button>
          </div>

          <button
            type="button"
            disabled={!effectiveHasNext}
            onClick={handleEffectiveNext}
            className="flex-1 py-2.5 px-3 rounded-xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] disabled:from-white/10 disabled:to-white/10 disabled:text-white/30 text-white font-black text-[11px] tracking-widest uppercase flex items-center justify-center gap-1.5 active:scale-95 transition-all shadow-[0_0_15px_rgba(61,180,242,0.4)] disabled:shadow-none"
          >
            {useSeriesArrows ? "NEXT CH" : "NEXT"}
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.5}
                d="M9 5l7 7-7 7"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* ================= FULL-RESOLUTION LIGHTBOX ZOOM OVERLAY ================= */}
      {zoomState && (
        <div
          className="fixed inset-0 z-80 bg-black/95 backdrop-blur-md flex flex-col"
          onClick={(e) => {
            e.stopPropagation();
            setZoomState(null);
          }}
        >
          <div
            className="flex items-center justify-between px-4 py-3 bg-black/70 border-b border-white/10 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <span className="text-xs font-black text-white tracking-wider">
                PAGE {zoomState.index + 1} / {zoomState.urls.length}
              </span>
              <button
                type="button"
                onClick={() =>
                  setZoomState((prev) =>
                    prev ? { ...prev, actualSize: !prev.actualSize } : null,
                  )
                }
                className="px-3 py-1 rounded-lg bg-white/10 hover:bg-[#3db4f2]/30 border border-white/15 text-[11px] font-bold text-white transition cursor-pointer"
              >
                {zoomState.actualSize ? "Fit to Screen" : "1:1 Original Zoom"}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={zoomState.index <= 0}
                onClick={() =>
                  setZoomState((prev) =>
                    prev && prev.index > 0
                      ? { ...prev, index: prev.index - 1 }
                      : prev,
                  )
                }
                className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 text-xs font-bold text-white cursor-pointer"
              >
                ← Prev Page
              </button>
              <button
                type="button"
                disabled={zoomState.index >= zoomState.urls.length - 1}
                onClick={() =>
                  setZoomState((prev) =>
                    prev && prev.index < prev.urls.length - 1
                      ? { ...prev, index: prev.index + 1 }
                      : prev,
                  )
                }
                className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 text-xs font-bold text-white cursor-pointer"
              >
                Next Page →
              </button>
              <button
                type="button"
                onClick={() => setZoomState(null)}
                className="ml-2 px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 border border-rose-500/40 text-xs font-black text-rose-200 cursor-pointer"
              >
                ✕ Close (Esc)
              </button>
            </div>
          </div>

          <div
            className="flex-1 overflow-auto flex items-start justify-center p-2 sm:p-6"
            onClick={() => setZoomState(null)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={formatMediaUrl(zoomState.urls[zoomState.index], "orig")}
              alt={`Zoomed page ${zoomState.index + 1}`}
              referrerPolicy="no-referrer"
              onClick={(e) => {
                e.stopPropagation();
                setZoomState((prev) =>
                  prev ? { ...prev, actualSize: !prev.actualSize } : null,
                );
              }}
              className={
                zoomState.actualSize
                  ? "max-w-none w-auto h-auto cursor-zoom-out select-none shadow-2xl"
                  : "max-h-[88vh] max-w-[96vw] w-auto h-auto object-contain cursor-zoom-in select-none shadow-2xl my-auto"
              }
            />
          </div>
        </div>
      )}

      <style
        dangerouslySetInnerHTML={{
          __html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #1e2d42;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #3db4f2;
        }
      `,
        }}
      />
    </div>
  );
}
