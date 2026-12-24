"use client";

import { useSyncExternalStore, useCallback } from "react";
import {
  ReadingHistoryItem,
  BookmarkItem,
  FollowedSeriesItem,
  FollowedCreatorItem,
  SaveProgressInput,
  ToggleBookmarkInput,
  ToggleFollowSeriesInput,
  ToggleFollowCreatorInput,
} from "@/types/storage";

const HISTORY_KEY = "uma_reading_history_v1";
const BOOKMARKS_KEY = "uma_bookmarks_v1";
const FOLLOWED_SERIES_KEY = "uma_followed_series_v1";
const FOLLOWED_CREATORS_KEY = "uma_followed_creators_v1";
const MAX_HISTORY_ITEMS = 60;
export const MAX_BOOKMARKS_ITEMS = 200;
export const MAX_FOLLOWED_SERIES = 100;
export const MAX_FOLLOWED_CREATORS = 150;
const CUSTOM_STORAGE_EVENT = "uma_storage_updated";

const EMPTY_HISTORY: ReadingHistoryItem[] = [];
const EMPTY_BOOKMARKS: BookmarkItem[] = [];
const EMPTY_FOLLOWED_SERIES: FollowedSeriesItem[] = [];
const EMPTY_FOLLOWED_CREATORS: FollowedCreatorItem[] = [];

function normalizeHandleKey(handle: string): string {
  return handle.trim().replace(/^@+/, "").toLowerCase();
}

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(CUSTOM_STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CUSTOM_STORAGE_EVENT, callback);
  };
}

let lastHistoryRaw: string | null = null;
let cachedHistory: ReadingHistoryItem[] = EMPTY_HISTORY;

function getHistorySnapshot(): ReadingHistoryItem[] {
  if (typeof window === "undefined") return EMPTY_HISTORY;
  const raw = localStorage.getItem(HISTORY_KEY);
  if (raw !== lastHistoryRaw) {
    lastHistoryRaw = raw;
    try {
      cachedHistory = raw ? JSON.parse(raw) : EMPTY_HISTORY;
    } catch {
      cachedHistory = EMPTY_HISTORY;
    }
  }
  return cachedHistory;
}

let lastBookmarksRaw: string | null = null;
let cachedBookmarks: BookmarkItem[] = EMPTY_BOOKMARKS;

function getBookmarksSnapshot(): BookmarkItem[] {
  if (typeof window === "undefined") return EMPTY_BOOKMARKS;
  const raw = localStorage.getItem(BOOKMARKS_KEY);
  if (raw !== lastBookmarksRaw) {
    lastBookmarksRaw = raw;
    try {
      cachedBookmarks = raw ? JSON.parse(raw) : EMPTY_BOOKMARKS;
    } catch {
      cachedBookmarks = EMPTY_BOOKMARKS;
    }
  }
  return cachedBookmarks;
}

let lastFollowedRaw: string | null = null;
let cachedFollowed: FollowedSeriesItem[] = EMPTY_FOLLOWED_SERIES;

function getFollowedSeriesSnapshot(): FollowedSeriesItem[] {
  if (typeof window === "undefined") return EMPTY_FOLLOWED_SERIES;
  const raw = localStorage.getItem(FOLLOWED_SERIES_KEY);
  if (raw !== lastFollowedRaw) {
    lastFollowedRaw = raw;
    try {
      cachedFollowed = raw ? JSON.parse(raw) : EMPTY_FOLLOWED_SERIES;
    } catch {
      cachedFollowed = EMPTY_FOLLOWED_SERIES;
    }
  }
  return cachedFollowed;
}

let lastCreatorsRaw: string | null = null;
let cachedCreators: FollowedCreatorItem[] = EMPTY_FOLLOWED_CREATORS;

function getFollowedCreatorsSnapshot(): FollowedCreatorItem[] {
  if (typeof window === "undefined") return EMPTY_FOLLOWED_CREATORS;
  const raw = localStorage.getItem(FOLLOWED_CREATORS_KEY);
  if (raw !== lastCreatorsRaw) {
    lastCreatorsRaw = raw;
    try {
      cachedCreators = raw ? JSON.parse(raw) : EMPTY_FOLLOWED_CREATORS;
    } catch {
      cachedCreators = EMPTY_FOLLOWED_CREATORS;
    }
  }
  return cachedCreators;
}

function notifyStorageChange() {
  window.dispatchEvent(new Event(CUSTOM_STORAGE_EVENT));
}

export type ToggleBookmarkResult = {
  ok: boolean;
  reason?: "limit_reached" | "error";
};

export function useReadingTracker() {
  const history = useSyncExternalStore(
    subscribe,
    getHistorySnapshot,
    () => EMPTY_HISTORY,
  );

  const bookmarks = useSyncExternalStore(
    subscribe,
    getBookmarksSnapshot,
    () => EMPTY_BOOKMARKS,
  );

  const followedSeries = useSyncExternalStore(
    subscribe,
    getFollowedSeriesSnapshot,
    () => EMPTY_FOLLOWED_SERIES,
  );

  const followedCreators = useSyncExternalStore(
    subscribe,
    getFollowedCreatorsSnapshot,
    () => EMPTY_FOLLOWED_CREATORS,
  );

  const isReady = typeof window !== "undefined";

  const recordProgress = useCallback((item: SaveProgressInput) => {
    const current = getHistorySnapshot();
    const remaining = current.filter((h) => h.tweetId !== item.tweetId);
    const nextState: ReadingHistoryItem[] = [
      { ...item, updatedAt: Date.now() },
      ...remaining,
    ].slice(0, MAX_HISTORY_ITEMS);

    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(nextState));
      notifyStorageChange();
    } catch (e) {
      console.error("Failed to save history", e);
    }
  }, []);

  const toggleBookmark = useCallback(
    (item: ToggleBookmarkInput): ToggleBookmarkResult => {
      const current = getBookmarksSnapshot();
      const exists = current.some((b) => b.tweetId === item.tweetId);

      if (!exists && current.length >= MAX_BOOKMARKS_ITEMS) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("uma_bookmark_warning", {
              detail: {
                message: `Bookmark limit reached (${MAX_BOOKMARKS_ITEMS} max). Please remove older bookmarks to save new ones.`,
              },
            }),
          );
        }
        return { ok: false, reason: "limit_reached" };
      }

      const nextState: BookmarkItem[] = exists
        ? current.filter((b) => b.tweetId !== item.tweetId)
        : [{ ...item, bookmarkedAt: Date.now() }, ...current];

      try {
        localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(nextState));
        notifyStorageChange();
        return { ok: true };
      } catch (e) {
        console.error("Failed to update bookmarks", e);
        return { ok: false, reason: "error" };
      }
    },
    [],
  );

  const toggleFollowSeries = useCallback(
    (item: ToggleFollowSeriesInput): ToggleBookmarkResult => {
      const current = getFollowedSeriesSnapshot();
      const exists = current.some((s) => s.slug === item.slug);

      if (!exists && current.length >= MAX_FOLLOWED_SERIES) {
        return { ok: false, reason: "limit_reached" };
      }

      const nextState: FollowedSeriesItem[] = exists
        ? current.filter((s) => s.slug !== item.slug)
        : [{ ...item, followedAt: Date.now() }, ...current];

      try {
        localStorage.setItem(FOLLOWED_SERIES_KEY, JSON.stringify(nextState));
        notifyStorageChange();
        return { ok: true };
      } catch (e) {
        console.error("Failed to update followed series", e);
        return { ok: false, reason: "error" };
      }
    },
    [],
  );

  const toggleFollowCreator = useCallback(
    (item: ToggleFollowCreatorInput): ToggleBookmarkResult => {
      const normalizedKey = normalizeHandleKey(item.handle);
      if (!normalizedKey) return { ok: false, reason: "error" };

      const current = getFollowedCreatorsSnapshot();
      const exists = current.some(
        (c) => normalizeHandleKey(c.handle) === normalizedKey,
      );

      if (!exists && current.length >= MAX_FOLLOWED_CREATORS) {
        return { ok: false, reason: "limit_reached" };
      }

      const nextState: FollowedCreatorItem[] = exists
        ? current.filter((c) => normalizeHandleKey(c.handle) !== normalizedKey)
        : [
            {
              ...item,
              handle: item.handle.trim().replace(/^@+/, ""),
              followedAt: Date.now(),
            },
            ...current,
          ];

      try {
        localStorage.setItem(FOLLOWED_CREATORS_KEY, JSON.stringify(nextState));
        notifyStorageChange();
        return { ok: true };
      } catch (e) {
        console.error("Failed to update followed creators", e);
        return { ok: false, reason: "error" };
      }
    },
    [],
  );

  const isBookmarked = useCallback(
    (tweetId: string) => bookmarks.some((b) => b.tweetId === tweetId),
    [bookmarks],
  );

  const isSeriesFollowed = useCallback(
    (slug: string) => followedSeries.some((s) => s.slug === slug),
    [followedSeries],
  );

  const isCreatorFollowed = useCallback(
    (handle: string) => {
      const key = normalizeHandleKey(handle);
      if (!key) return false;
      return followedCreators.some((c) => normalizeHandleKey(c.handle) === key);
    },
    [followedCreators],
  );

  const getProgress = useCallback(
    (tweetId: string) => history.find((h) => h.tweetId === tweetId),
    [history],
  );

  const clearHistory = useCallback(() => {
    try {
      localStorage.removeItem(HISTORY_KEY);
      notifyStorageChange();
    } catch (e) {
      console.error("Failed to clear history", e);
    }
  }, []);

  const exportLibraryData = useCallback(() => {
    return {
      version: 3,
      exportedAt: new Date().toISOString(),
      bookmarks: getBookmarksSnapshot(),
      followedSeries: getFollowedSeriesSnapshot(),
      followedCreators: getFollowedCreatorsSnapshot(),
      history: getHistorySnapshot(),
    };
  }, []);

  const importLibraryData = useCallback(
    (
      raw: unknown,
    ): {
      ok: boolean;
      addedBookmarks: number;
      addedSeries: number;
      addedCreators: number;
      addedHistory: number;
      error?: string;
    } => {
      if (!raw || typeof raw !== "object") {
        return {
          ok: false,
          addedBookmarks: 0,
          addedSeries: 0,
          addedCreators: 0,
          addedHistory: 0,
          error: "Invalid backup file format.",
        };
      }

      const obj = raw as {
        bookmarks?: unknown;
        followedSeries?: unknown;
        followedCreators?: unknown;
        history?: unknown;
      };
      const incomingBookmarks = Array.isArray(obj.bookmarks)
        ? (obj.bookmarks as BookmarkItem[]).filter(
            (b) => b && typeof b.tweetId === "string" && b.tweetId.trim(),
          )
        : [];
      const incomingSeries = Array.isArray(obj.followedSeries)
        ? (obj.followedSeries as FollowedSeriesItem[]).filter(
            (s) => s && typeof s.slug === "string" && s.slug.trim(),
          )
        : [];
      const incomingCreators = Array.isArray(obj.followedCreators)
        ? (obj.followedCreators as FollowedCreatorItem[]).filter(
            (c) => c && typeof c.handle === "string" && c.handle.trim(),
          )
        : [];
      const incomingHistory = Array.isArray(obj.history)
        ? (obj.history as ReadingHistoryItem[]).filter(
            (h) => h && typeof h.tweetId === "string" && h.tweetId.trim(),
          )
        : [];

      if (
        incomingBookmarks.length === 0 &&
        incomingSeries.length === 0 &&
        incomingCreators.length === 0 &&
        incomingHistory.length === 0
      ) {
        return {
          ok: false,
          addedBookmarks: 0,
          addedSeries: 0,
          addedCreators: 0,
          addedHistory: 0,
          error:
            "Backup file contains no bookmarks, series, creators, or history.",
        };
      }

      const currentBookmarks = getBookmarksSnapshot();
      const existingBookmarkIds = new Set(
        currentBookmarks.map((b) => b.tweetId),
      );
      const mergedBookmarks = [...currentBookmarks];
      let addedBookmarks = 0;

      for (const b of incomingBookmarks) {
        if (mergedBookmarks.length >= MAX_BOOKMARKS_ITEMS) break;
        if (!existingBookmarkIds.has(b.tweetId)) {
          mergedBookmarks.push({
            ...b,
            bookmarkedAt:
              typeof b.bookmarkedAt === "number" ? b.bookmarkedAt : Date.now(),
          });
          existingBookmarkIds.add(b.tweetId);
          addedBookmarks++;
        }
      }

      const currentSeries = getFollowedSeriesSnapshot();
      const existingSeriesSlugs = new Set(currentSeries.map((s) => s.slug));
      const mergedSeries = [...currentSeries];
      let addedSeries = 0;

      for (const s of incomingSeries) {
        if (mergedSeries.length >= MAX_FOLLOWED_SERIES) break;
        if (!existingSeriesSlugs.has(s.slug)) {
          mergedSeries.push({
            ...s,
            followedAt:
              typeof s.followedAt === "number" ? s.followedAt : Date.now(),
          });
          existingSeriesSlugs.add(s.slug);
          addedSeries++;
        }
      }

      const currentCreators = getFollowedCreatorsSnapshot();
      const existingCreatorKeys = new Set(
        currentCreators.map((c) => normalizeHandleKey(c.handle)),
      );
      const mergedCreators = [...currentCreators];
      let addedCreators = 0;

      for (const c of incomingCreators) {
        if (mergedCreators.length >= MAX_FOLLOWED_CREATORS) break;
        const key = normalizeHandleKey(c.handle);
        if (key && !existingCreatorKeys.has(key)) {
          mergedCreators.push({
            ...c,
            handle: c.handle.trim().replace(/^@+/, ""),
            role:
              c.role === "ARTIST" || c.role === "TRANSLATOR" || c.role === "BOTH"
                ? c.role
                : "ARTIST",
            followedAt:
              typeof c.followedAt === "number" ? c.followedAt : Date.now(),
          });
          existingCreatorKeys.add(key);
          addedCreators++;
        }
      }

      const currentHistory = getHistorySnapshot();
      const existingHistoryIds = new Set(currentHistory.map((h) => h.tweetId));
      const mergedHistory = [...currentHistory];
      let addedHistory = 0;

      for (const h of incomingHistory) {
        if (!existingHistoryIds.has(h.tweetId)) {
          mergedHistory.push({
            ...h,
            updatedAt:
              typeof h.updatedAt === "number" ? h.updatedAt : Date.now(),
          });
          existingHistoryIds.add(h.tweetId);
          addedHistory++;
        }
      }

      mergedBookmarks.sort(
        (a, b) => (b.bookmarkedAt || 0) - (a.bookmarkedAt || 0),
      );
      mergedSeries.sort((a, b) => (b.followedAt || 0) - (a.followedAt || 0));
      mergedCreators.sort((a, b) => (b.followedAt || 0) - (a.followedAt || 0));
      mergedHistory.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

      try {
        localStorage.setItem(
          BOOKMARKS_KEY,
          JSON.stringify(mergedBookmarks.slice(0, MAX_BOOKMARKS_ITEMS)),
        );
        localStorage.setItem(
          FOLLOWED_SERIES_KEY,
          JSON.stringify(mergedSeries.slice(0, MAX_FOLLOWED_SERIES)),
        );
        localStorage.setItem(
          FOLLOWED_CREATORS_KEY,
          JSON.stringify(mergedCreators.slice(0, MAX_FOLLOWED_CREATORS)),
        );
        localStorage.setItem(
          HISTORY_KEY,
          JSON.stringify(mergedHistory.slice(0, MAX_HISTORY_ITEMS)),
        );
        notifyStorageChange();
        return {
          ok: true,
          addedBookmarks,
          addedSeries,
          addedCreators,
          addedHistory,
        };
      } catch {
        return {
          ok: false,
          addedBookmarks: 0,
          addedSeries: 0,
          addedCreators: 0,
          addedHistory: 0,
          error: "Browser storage is full or unavailable.",
        };
      }
    },
    [],
  );

  return {
    isReady,
    history,
    bookmarks,
    followedSeries,
    followedCreators,
    maxBookmarks: MAX_BOOKMARKS_ITEMS,
    maxFollowedSeries: MAX_FOLLOWED_SERIES,
    maxFollowedCreators: MAX_FOLLOWED_CREATORS,
    recordProgress,
    toggleBookmark,
    toggleFollowSeries,
    toggleFollowCreator,
    isBookmarked,
    isSeriesFollowed,
    isCreatorFollowed,
    getProgress,
    clearHistory,
    exportLibraryData,
    importLibraryData,
  };
}
