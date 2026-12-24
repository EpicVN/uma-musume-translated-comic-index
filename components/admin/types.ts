export interface AdminTagOption {
  slug: string;
  name: string;
  jpName: string | null;
  aliases: string[];
  colorCode: string;
  thumbImg: string | null;
  category?: "CHARACTER" | "THEME" | "EVENT";
  emoji?: string | null;
}

export interface AdminStats {
  totalComics: number;
  totalSeries: number;
  verifiedSeries: number;
  totalThreads: number;
  pendingReports: number;
  blacklistedCount: number;
  untaggedCount: number;
  auditActiveCount?: number;
}

export interface CompactSeriesOption {
  id: string;
  title: string;
  slug: string;
  isVerified: boolean;
  chaptersCount: number;
}

export interface EditableComicTarget {
  transId: string;
  transTweetId: string;
  transTweetUrl: string;
  origId: string;
  origTweetId: string;
  origTweetUrl: string;
  artistHandle: string;
  artistName: string;
  translatorHandle: string;
  translatorName?: string;
  thumbnail: string;
  mediaUrls: string[];
  origMediaUrls: string[];
  series: { id: string; title: string; slug: string; isVerified?: boolean } | null;
  seriesOrder: number | null;
  chapterLabel: string | null;
  tags: {
    id?: string;
    slug: string;
    name: string;
    jpName?: string | null;
    colorCode: string;
    isManual?: boolean;
  }[];
}

export type AdminTabKey =
  | "reports"
  | "posts"
  | "series"
  | "threads"
  | "blacklist"
  | "settings"
  | "audit";

export type NotifyFn = (message: string, tone?: "success" | "error") => void;

export function formatHandle(handle?: string | null): string {
  if (!handle) return "@unknown";
  const clean = handle.trim().replace(/^@+/, "");
  return clean ? `@${clean}` : "@unknown";
}
