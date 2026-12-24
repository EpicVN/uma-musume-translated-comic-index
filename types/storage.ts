export interface ReadingHistoryItem {
  tweetId: string;
  origId?: string;
  title?: string;
  coverImage?: string;
  artistName?: string;
  translatorHandle: string;
  lastReadPageIndex: number; // 0-based page index
  totalPages: number;
  seriesSlug?: string;
  chapterLabel?: string;
  tagSlugs?: string[];
  updatedAt: number; // Milliseconds timestamp
}

export interface BookmarkItem {
  tweetId: string;
  origId?: string;
  title?: string;
  coverImage?: string;
  artistName?: string;
  translatorHandle: string;
  tagSlugs?: string[];
  bookmarkedAt: number; // Milliseconds timestamp
}

export interface FollowedSeriesItem {
  slug: string;
  title: string;
  coverImage?: string;
  artistName?: string;
  chapterCount?: number;
  followedAt: number; // Milliseconds timestamp
}

export interface FollowedCreatorItem {
  handle: string; // normalized handle without leading '@'
  name: string;
  role: "ARTIST" | "TRANSLATOR" | "BOTH";
  avatarUrl?: string;
  coverImage?: string;
  comicsCount?: number;
  followedAt: number; // Milliseconds timestamp
}

export type SaveProgressInput = Omit<ReadingHistoryItem, "updatedAt">;
export type ToggleBookmarkInput = Omit<BookmarkItem, "bookmarkedAt">;
export type ToggleFollowSeriesInput = Omit<FollowedSeriesItem, "followedAt">;
export type ToggleFollowCreatorInput = Omit<FollowedCreatorItem, "followedAt">;
