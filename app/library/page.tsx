"use client";

import {
  useState,
  useSyncExternalStore,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  ChangeEvent,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useReadingTracker,
  MAX_BOOKMARKS_ITEMS,
} from "@/hooks/useReadingTracker";
import Header from "@/components/Header";
import TweetGridCard from "@/components/TweetGridCard";
import FollowSeriesButton from "@/components/FollowSeriesButton";
import FollowCreatorButton from "@/components/FollowCreatorButton";
import SnowCapOverlay from "@/components/SnowCapOverlay";
import { getThumbnailUrl } from "@/lib/image-url";
import { getCreatorHref } from "@/lib/creator-url";
import { BookmarkItem, ReadingHistoryItem } from "@/types/storage";

const emptySubscribe = () => () => {};

export default function LibraryPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  useEffect(() => {
    document.title = "Your Library | A Certain Umazing Index";
  }, []);

  const [activeTab, setActiveTab] = useState<
    "bookmarks" | "series" | "creators" | "history"
  >("bookmarks");
  const [searchQuery, setSearchQuery] = useState("");
  const [backupNotice, setBackupNotice] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  const {
    bookmarks,
    followedSeries,
    followedCreators,
    history,
    clearHistory,
    exportLibraryData,
    importLibraryData,
  } = useReadingTracker();
  const maxBookmarks = MAX_BOOKMARKS_ITEMS;

  const isBookmarkFull = bookmarks.length >= maxBookmarks;
  const isBookmarkNearFull =
    bookmarks.length >= maxBookmarks * 0.9 && !isBookmarkFull;

  const handleOpenReader = useCallback(
    (origId: string, transId?: string) => {
      const params = new URLSearchParams();
      if (transId) params.set("tl", transId);
      params.set("from", activeTab === "history" ? "history" : "bookmarks");

      router.push(`/post/${origId}?${params.toString()}`, { scroll: false });
    },
    [router, activeTab],
  );

  const handleExportBackup = () => {
    const data = exportLibraryData();
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `umazing-library-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setBackupNotice({
      text: `Exported ${data.bookmarks.length} bookmark(s), ${data.followedSeries.length} series, ${data.followedCreators.length} creator(s), and ${data.history.length} history record(s).`,
    });
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = importLibraryData(parsed);
      if (!res.ok) {
        setBackupNotice({
          text: res.error || "Could not import backup file.",
          isError: true,
        });
      } else {
        setBackupNotice({
          text: `Imported ${res.addedBookmarks} bookmark(s), ${res.addedSeries} series, ${res.addedCreators} creator(s), and ${res.addedHistory} history record(s)!`,
        });
      }
    } catch {
      setBackupNotice({
        text: "Invalid JSON file. Please pick a valid Umazing Index backup.",
        isError: true,
      });
    }
  };

  const filteredBookmarks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter((item) => {
      return (
        (item.artistName || "").toLowerCase().includes(q) ||
        (item.translatorHandle || "").toLowerCase().includes(q) ||
        (item.title || "").toLowerCase().includes(q)
      );
    });
  }, [bookmarks, searchQuery]);

  const filteredSeries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return followedSeries;
    return followedSeries.filter((item) => {
      return (
        item.title.toLowerCase().includes(q) ||
        (item.artistName || "").toLowerCase().includes(q)
      );
    });
  }, [followedSeries, searchQuery]);

  const filteredCreators = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return followedCreators;
    return followedCreators.filter((item) => {
      return (
        item.name.toLowerCase().includes(q) ||
        item.handle.toLowerCase().includes(q) ||
        item.role.toLowerCase().includes(q)
      );
    });
  }, [followedCreators, searchQuery]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter((item) => {
      return (
        (item.artistName || "").toLowerCase().includes(q) ||
        (item.translatorHandle || "").toLowerCase().includes(q) ||
        (item.title || "").toLowerCase().includes(q) ||
        (item.chapterLabel || "").toLowerCase().includes(q)
      );
    });
  }, [history, searchQuery]);

  if (!isHydrated) {
    return (
      <div className="min-h-screen bg-[#0b1622] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-4 border-[#3db4f2] border-t-transparent rounded-full animate-spin shadow-[0_0_15px_rgba(61,180,242,0.5)]" />
          <span className="text-xs font-black tracking-widest text-[#3db4f2] uppercase">
            Loading Library...
          </span>
        </div>
      </div>
    );
  }

  const renderItemAsCard = (item: BookmarkItem | ReadingHistoryItem) => {
    const getDateVal = (): Date => {
      if ("updatedAt" in item && typeof item.updatedAt === "number") {
        return new Date(item.updatedAt);
      }
      if ("bookmarkedAt" in item && typeof item.bookmarkedAt === "number") {
        return new Date(item.bookmarkedAt);
      }
      return new Date();
    };

    const targetOrigId =
      ("origId" in item && typeof item.origId === "string"
        ? item.origId
        : undefined) ||
      ("originalPostId" in item && typeof item.originalPostId === "string"
        ? item.originalPostId
        : undefined) ||
      item.tweetId;
    const targetTransId = item.tweetId;

    return (
      <TweetGridCard
        key={item.tweetId}
        transId={targetTransId}
        origId={targetOrigId}
        from={activeTab === "history" ? "history" : "bookmarks"}
        artistName={item.artistName || "Unknown"}
        translatorName={item.translatorHandle || "Unknown"}
        transMediaUrls={item.coverImage ? [item.coverImage] : []}
        origMediaUrls={[]}
        tags={[]}
        postedAt={getDateVal()}
        priority={false}
        onOpenReader={() => handleOpenReader(targetOrigId, targetTransId)}
      />
    );
  };

  return (
    <main className="xmas-page-main min-h-screen bg-[#0b1622] bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-[#162945] via-[#0b1622] to-[#0b1622] text-[#bcbedc] px-3 sm:px-8 md:px-12 py-4 sm:py-6">
      <div className="max-w-7xl mx-auto relative z-10">
        <Header activeNav="library" />

        {/* Library Control Panel */}
        <div className="xmas-filter-bar relative rounded-3xl bg-[#0f1928]/90 border border-[#1e324a] p-4 sm:p-5 mb-6 space-y-4 shadow-lg">
          <SnowCapOverlay />
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Pill-shaped 3-Tab Switcher */}
            <div className="inline-flex items-center p-1.5 rounded-full bg-[#0a111a] border border-[#1e2d42] shadow-inner self-start overflow-x-auto max-w-full scrollbar-none">
              <button
                type="button"
                onClick={() => setActiveTab("bookmarks")}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[11px] font-black tracking-wider uppercase whitespace-nowrap transition-all duration-300 cursor-pointer ${
                  activeTab === "bookmarks"
                    ? "bg-linear-to-r from-[#f43f5e] to-[#be123c] text-white shadow-[0_0_15px_rgba(244,63,94,0.4)]"
                    : "text-[#64748b] hover:text-[#e2e8f0] hover:bg-white/5"
                }`}
              >
                <span>Bookmarks</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] ${
                    isBookmarkFull
                      ? "bg-amber-500 text-black font-black"
                      : isBookmarkNearFull
                        ? "bg-yellow-500/20 text-yellow-300 font-bold"
                        : "bg-white/20"
                  }`}
                >
                  {bookmarks.length}/{maxBookmarks}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("series")}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[11px] font-black tracking-wider uppercase whitespace-nowrap transition-all duration-300 cursor-pointer ${
                  activeTab === "series"
                    ? "bg-linear-to-r from-[#f59e0b] to-[#d97706] text-white shadow-[0_0_15px_rgba(245,158,11,0.4)]"
                    : "text-[#64748b] hover:text-[#e2e8f0] hover:bg-white/5"
                }`}
              >
                <span>⭐ Series</span>
                <span className="bg-white/20 px-1.5 py-0.5 rounded text-[9px]">
                  {followedSeries.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("creators")}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[11px] font-black tracking-wider uppercase whitespace-nowrap transition-all duration-300 cursor-pointer ${
                  activeTab === "creators"
                    ? "bg-linear-to-r from-[#ec4899] to-[#be185d] text-white shadow-[0_0_15px_rgba(236,72,153,0.4)]"
                    : "text-[#64748b] hover:text-[#e2e8f0] hover:bg-white/5"
                }`}
              >
                <span>🎨 Creators</span>
                <span className="bg-white/20 px-1.5 py-0.5 rounded text-[9px]">
                  {followedCreators.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[11px] font-black tracking-wider uppercase whitespace-nowrap transition-all duration-300 cursor-pointer ${
                  activeTab === "history"
                    ? "bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white shadow-[0_0_15px_rgba(61,180,242,0.4)]"
                    : "text-[#64748b] hover:text-[#e2e8f0] hover:bg-white/5"
                }`}
              >
                <span>History</span>
                <span className="bg-white/20 px-1.5 py-0.5 rounded text-[9px]">
                  {history.length}
                </span>
              </button>
            </div>

            {/* Search + Backup Actions */}
            <div className="flex flex-wrap items-center gap-2 flex-1 lg:justify-end">
              <div className="relative flex-1 min-w-[200px] lg:max-w-xs">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-[#647b93]">
                  🔍
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search artist, translator, series..."
                  className="w-full rounded-2xl bg-[#0a121d] border border-[#1e324a] focus:border-[#3db4f2] focus:outline-none pl-9 pr-8 py-2 text-xs text-white placeholder-[#526982]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-[#7a93a8] hover:text-white cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleExportBackup}
                disabled={
                  bookmarks.length === 0 &&
                  followedSeries.length === 0 &&
                  followedCreators.length === 0 &&
                  history.length === 0
                }
                className="px-3.5 py-2 rounded-2xl bg-white/5 hover:bg-[#3db4f2]/15 border border-white/10 hover:border-[#3db4f2]/45 text-xs font-bold text-[#cbd5e1] hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
                title="Download your Bookmarks, Followed Series & History as JSON"
              >
                ↓ Export Backup
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-2xl bg-white/5 hover:bg-emerald-500/15 border border-white/10 hover:border-emerald-400/45 text-xs font-bold text-[#cbd5e1] hover:text-emerald-200 transition-colors cursor-pointer"
                title="Restore Library from a JSON backup file"
              >
                ↑ Import Backup
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>

          {backupNotice && (
            <div
              className={`rounded-2xl px-4 py-2.5 text-xs font-bold flex items-center justify-between gap-2 border ${
                backupNotice.isError
                  ? "bg-rose-500/15 border-rose-400/40 text-rose-200"
                  : "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
              }`}
            >
              <span>
                {backupNotice.isError ? "⚠️ " : "✅ "}
                {backupNotice.text}
              </span>
              <button
                type="button"
                onClick={() => setBackupNotice(null)}
                className="text-white/60 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}
        </div>

        {/* Warning Banners */}
        {activeTab === "bookmarks" && isBookmarkFull && (
          <div className="mb-6 px-4 py-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-bold flex items-center justify-between shadow-lg">
            <span>
              ⚠️ Bookmark storage has reached maximum capacity ({maxBookmarks}/
              {maxBookmarks}). Please remove older bookmarks to save new ones.
            </span>
          </div>
        )}
        {activeTab === "bookmarks" && isBookmarkNearFull && !isBookmarkFull && (
          <div className="mb-6 px-4 py-2.5 rounded-xl bg-yellow-500/10 border border-yellow-500/30 text-yellow-200 text-xs font-semibold flex items-center justify-between">
            <span>
              ⚡ Bookmark storage is almost full ({bookmarks.length}/
              {maxBookmarks}).
            </span>
          </div>
        )}

        {/* TAB 1: BOOKMARKS */}
        {activeTab === "bookmarks" && (
          <>
            {bookmarks.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-28 bg-[#0f1724]/60 backdrop-blur-md rounded-3xl border border-[#1e2d42] px-4 shadow-xl">
                <div className="w-16 h-16 mb-4 rounded-2xl bg-[#0b1622] border-2 border-[#f43f5e]/30 flex items-center justify-center text-[#f43f5e] shadow-[0_0_30px_rgba(244,63,94,0.15)]">
                  <svg className="w-8 h-8 fill-current" viewBox="0 0 24 24">
                    <path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                  </svg>
                </div>
                <h3 className="text-lg font-black text-white tracking-wide uppercase">
                  No Bookmarks Yet
                </h3>
                <p className="text-xs text-[#8ba0b2] mt-2 max-w-sm text-center">
                  Save your favorite comics from the feed or inside the reader to access them here anytime.
                </p>
                <Link
                  href="/"
                  className="mt-6 px-6 py-2.5 text-[11px] font-black tracking-widest uppercase bg-white/10 hover:bg-[#3db4f2]/20 text-white rounded-full transition-all duration-300 border border-white/20 hover:border-[#3db4f2]/60 active:scale-95"
                >
                  Explore Feed
                </Link>
              </div>
            ) : filteredBookmarks.length === 0 ? (
              <div className="py-20 text-center rounded-3xl bg-[#0f1724]/60 border border-[#1e2d42]">
                <p className="text-sm font-bold text-white">
                  No bookmarks matched &ldquo;{searchQuery}&rdquo;
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 sm:gap-6 items-start">
                {filteredBookmarks.map(renderItemAsCard)}
              </div>
            )}
          </>
        )}

        {/* TAB 2: FOLLOWED SERIES */}
        {activeTab === "series" && (
          <>
            {followedSeries.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-28 bg-[#0f1724]/60 backdrop-blur-md rounded-3xl border border-[#1e2d42] px-4 shadow-xl">
                <div className="w-16 h-16 mb-4 rounded-2xl bg-[#0b1622] border-2 border-amber-400/30 flex items-center justify-center text-3xl shadow-[0_0_30px_rgba(245,158,11,0.15)]">
                  ⭐
                </div>
                <h3 className="text-lg font-black text-white tracking-wide uppercase">
                  No Followed Series Yet
                </h3>
                <p className="text-xs text-[#8ba0b2] mt-2 max-w-sm text-center">
                  Tap the star icon on any series in the Series Hub to track ongoing multi-chapter comics here.
                </p>
                <Link
                  href="/series"
                  className="mt-6 px-6 py-2.5 text-[11px] font-black tracking-widest uppercase bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 rounded-full transition-all duration-300 border border-amber-400/45 active:scale-95"
                >
                  Browse Series Hub
                </Link>
              </div>
            ) : filteredSeries.length === 0 ? (
              <div className="py-20 text-center rounded-3xl bg-[#0f1724]/60 border border-[#1e2d42]">
                <p className="text-sm font-bold text-white">
                  No followed series matched &ldquo;{searchQuery}&rdquo;
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
                {filteredSeries.map((s) => {
                  const thumb = s.coverImage ? getThumbnailUrl(s.coverImage) : null;
                  return (
                    <div
                      key={s.slug}
                      className="group relative flex flex-col aspect-3/4 bg-[#050b14] rounded-2xl overflow-hidden border border-[#1e2d42] hover:border-[#f59e0b]/60 transition-all duration-300 hover:-translate-y-1 shadow-lg"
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
                          unoptimized
                          referrerPolicy="no-referrer"
                          className="object-cover object-top transition-transform duration-700 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex items-center justify-center w-full h-full text-2xl bg-[#0b1622]">
                          📚
                        </div>
                      )}

                      <div className="absolute inset-x-0 top-0 p-2.5 flex items-start justify-between gap-2 bg-linear-to-b from-[#050b14]/90 via-[#050b14]/45 to-transparent pb-8 z-20 pointer-events-none">
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/25 border border-amber-400/50 text-amber-200 text-[9px] font-black tracking-widest uppercase">
                          {s.chapterCount ? `${s.chapterCount} CH` : "SERIES"}
                        </span>
                        <div className="pointer-events-auto">
                          <FollowSeriesButton series={s} variant="icon" />
                        </div>
                      </div>

                      <div className="absolute inset-x-0 bottom-0 p-3 pt-12 bg-linear-to-t from-[#050b14] via-[#050b14]/90 to-transparent z-10 mt-auto pointer-events-none">
                        <h4 className="text-xs sm:text-sm font-black text-white group-hover:text-[#fbbf24] transition-colors line-clamp-2 leading-snug">
                          {s.title}
                        </h4>
                        {s.artistName && (
                          <div className="text-[10px] text-[#94a3b8] font-bold truncate mt-1">
                            {s.artistName}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* TAB 3: FOLLOWED CREATORS */}
        {activeTab === "creators" && (
          <>
            {followedCreators.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-28 bg-[#0f1724]/60 backdrop-blur-md rounded-3xl border border-[#1e2d42] px-4 shadow-xl">
                <div className="w-16 h-16 mb-4 rounded-2xl bg-[#0b1622] border-2 border-pink-400/30 flex items-center justify-center text-3xl shadow-[0_0_30px_rgba(236,72,153,0.15)]">
                  🎨
                </div>
                <h3 className="text-lg font-black text-white tracking-wide uppercase">
                  No Followed Creators Yet
                </h3>
                <p className="text-xs text-[#8ba0b2] mt-2 max-w-sm text-center">
                  Click any artist or translator name on a comic card to open their profile and follow them here.
                </p>
                <Link
                  href="/"
                  className="mt-6 px-6 py-2.5 text-[11px] font-black tracking-widest uppercase bg-pink-500/20 hover:bg-pink-500/30 text-pink-200 rounded-full transition-all duration-300 border border-pink-400/45 active:scale-95"
                >
                  Explore Comics
                </Link>
              </div>
            ) : filteredCreators.length === 0 ? (
              <div className="py-20 text-center rounded-3xl bg-[#0f1724]/60 border border-[#1e2d42]">
                <p className="text-sm font-bold text-white">
                  No followed creators matched &ldquo;{searchQuery}&rdquo;
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredCreators.map((c) => {
                  const profileHref = getCreatorHref(c.handle) || "/";
                  const thumb = c.coverImage ? getThumbnailUrl(c.coverImage) : null;
                  const initials = (c.name || c.handle).slice(0, 2).toUpperCase();
                  return (
                    <div
                      key={c.handle}
                      className="xmas-comic-card group relative flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#0f1928]/85 hover:bg-[#142338] border border-[#1e324a] hover:border-pink-400/50 transition-all shadow-lg"
                    >
                      <Link
                        href={profileHref}
                        className="absolute inset-0 z-10"
                        aria-label={c.name}
                      />

                      <div className="relative w-14 h-14 rounded-2xl overflow-hidden bg-[#0a121d] border border-white/15 shrink-0 flex items-center justify-center">
                        {c.avatarUrl || thumb ? (
                          <Image
                            src={c.avatarUrl || thumb!}
                            alt={c.name}
                            fill
                            unoptimized
                            referrerPolicy="no-referrer"
                            className="object-cover object-top group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <span className="text-sm font-black text-white">
                            {initials}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${
                              c.role === "TRANSLATOR"
                                ? "bg-amber-500/15 border-amber-400/40 text-amber-200"
                                : c.role === "BOTH"
                                  ? "bg-pink-500/15 border-pink-400/40 text-pink-200"
                                  : "bg-rose-500/15 border-rose-400/40 text-rose-200"
                            }`}
                          >
                            {c.role === "BOTH"
                              ? "Artist & TL"
                              : c.role === "TRANSLATOR"
                                ? "Translator"
                                : "Artist"}
                          </span>
                          {c.comicsCount ? (
                            <span className="text-[10px] font-bold text-[#7f9bb5]">
                              {c.comicsCount} comics
                            </span>
                          ) : null}
                        </div>
                        <h4 className="text-sm font-black text-white group-hover:text-pink-200 truncate mt-1 transition-colors">
                          {c.name}
                        </h4>
                        <div className="text-[11px] text-[#8ba0b2] truncate">
                          @{c.handle}
                        </div>
                      </div>

                      <div className="relative z-20 shrink-0">
                        <FollowCreatorButton creator={c} variant="icon" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* TAB 4: READING HISTORY */}
        {activeTab === "history" && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-5 gap-3">
              <span className="text-[11px] font-black tracking-widest uppercase text-[#64748b] flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#3db4f2] animate-pulse"></span>
                Recently Opened Comics ({filteredHistory.length}
                {searchQuery ? ` of ${history.length}` : ""} records)
              </span>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Clear all reading history?")) {
                      clearHistory();
                    }
                  }}
                  className="text-[10px] font-black tracking-widest uppercase text-rose-400 hover:text-white bg-rose-500/10 hover:bg-rose-500 px-4 py-1.5 rounded-full transition-colors border border-rose-500/30 cursor-pointer self-start sm:self-auto"
                >
                  Clear History
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-28 bg-[#0f1724]/60 backdrop-blur-md rounded-3xl border border-[#1e2d42] px-4 shadow-xl">
                <div className="w-16 h-16 mb-4 rounded-2xl bg-[#0b1622] border-2 border-[#3db4f2]/30 flex items-center justify-center text-[#3db4f2] shadow-[0_0_30px_rgba(61,180,242,0.15)]">
                  <svg
                    className="w-8 h-8"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                </div>
                <h3 className="text-lg font-black text-white tracking-wide uppercase">
                  No Reading History
                </h3>
                <p className="text-xs text-[#8ba0b2] mt-2 text-center">
                  Comics you open will automatically be tracked here.
                </p>
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="py-20 text-center rounded-3xl bg-[#0f1724]/60 border border-[#1e2d42]">
                <p className="text-sm font-bold text-white">
                  No history matched &ldquo;{searchQuery}&rdquo;
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 sm:gap-6 items-start">
                {filteredHistory.map(renderItemAsCard)}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
