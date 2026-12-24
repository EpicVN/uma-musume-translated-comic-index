import { cache } from "react";

const REPO = process.env.REPO_URL || "fullmooncafe6015/full-moon-cafe-reader";
const DEFAULT_BRANCH = "main";
const FALLBACK_CUBARI_FILES = [
  "admirevegaissuki.json",
  "kimihaumamusume.json",
  "staranthology.json",
  "umamusumeshi.json",
];

// Process-level TTL cache (30m) that NEVER caches empty [] on transient errors/rate limits
const CACHE_TTL_MS = 30 * 60 * 1000;
let cachedCubariFiles: { files: CubariFile[]; expiresAt: number } | null = null;
let inFlightCubariFetch: Promise<CubariFile[]> | null = null;

interface GitTree {
  sha: string;
  truncated: boolean;
  tree: {
    path: string;
    type: string;
  }[];
}

export interface CubariChapter {
  groups: object;
  last_updated: string;
  title: string;
  volume: string;
}

export interface CubariData {
  cover: string;
  title: string;
  artist: string;
  author: string;
  description: string;
  chapters: Record<string, CubariChapter>;
}

export interface CubariFile {
  id: string;
  data: CubariData;
  cubariLink: string;
}

export interface CubariCardSummary {
  cover: string;
  title: string;
  artist: string;
  author: string;
  description: string;
  chapterCount: number;
  latestChapterTitle: string | null;
  latestUpdated: number | null;
}

export function toCubariCardSummary(data: CubariData): CubariCardSummary {
  const entries = Object.values(data.chapters || {});
  const latestChapter = entries.at(-1);
  const latestUpdatedNum = latestChapter?.last_updated
    ? Number(latestChapter.last_updated)
    : NaN;

  return {
    cover: data.cover,
    title: data.title,
    artist: data.artist,
    author: data.author,
    description: data.description,
    chapterCount: entries.length,
    latestChapterTitle: latestChapter?.title || null,
    latestUpdated: Number.isFinite(latestUpdatedNum) ? latestUpdatedNum : null,
  };
}

async function fetchJson<T>(
  url: string,
  options?: { skipAuth?: boolean },
): Promise<T> {
  const headers: HeadersInit = {
    Accept: "application/vnd.github.v3+json",
    // GitHub API requires a User-Agent header
    "User-Agent": "ComicIndexer-Reader/1.0",
  };

  // Attach personal access token for GitHub API requests to lift rate limit (from 60 to 5,000 req/hr)
  if (
    !options?.skipAuth &&
    process.env.GITHUB_TOKEN &&
    url.includes("api.github.com")
  ) {
    headers["Authorization"] = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
  }

  const response = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    // If a stale/expired GITHUB_TOKEN caused 401/403, retry once without Authorization
    if (
      !options?.skipAuth &&
      process.env.GITHUB_TOKEN &&
      url.includes("api.github.com") &&
      (response.status === 401 || response.status === 403)
    ) {
      return fetchJson<T>(url, { skipAuth: true });
    }
    const errorBody = await response.text().catch(() => "");
    throw new Error(
      `Failed to fetch ${url}: ${response.status} ${response.statusText} - ${errorBody.slice(0, 200)}`,
    );
  }

  return response.json();
}

/**
 * Resolve repo ref + list of .json files using 3 resilient tiers:
 * 1. GitHub Trees API (fast, exact commit SHA)
 * 2. GitHub Repo HTML page scrape (bypasses api.github.com 60 req/hr shared-IP rate limit on Render)
 * 3. Known default repo JSON filenames via raw.githubusercontent.com CDN
 */
async function discoverCubariJsonFiles(): Promise<{
  ref: string;
  paths: string[];
}> {
  // Tier 1: GitHub Trees API
  try {
    const tree = await fetchJson<GitTree>(
      `https://api.github.com/repos/${REPO}/git/trees/HEAD?recursive=1`,
    );
    const jsonPaths = (tree.tree || [])
      .filter(
        (file) =>
          file.type === "blob" && file.path.toLowerCase().endsWith(".json"),
      )
      .map((file) => file.path);

    if (jsonPaths.length > 0 && tree.sha) {
      return { ref: tree.sha, paths: jsonPaths };
    }
  } catch (err) {
    console.warn(
      "⚠️ GitHub API tree lookup failed (likely shared-IP rate limit), falling back to raw CDN:",
      err instanceof Error ? err.message : err,
    );
  }

  // Tier 2: GitHub web repo page (no api.github.com rate limit)
  try {
    const res = await fetch(`https://github.com/${REPO}`, {
      headers: {
        "User-Agent": "ComicIndexer-Reader/1.0",
        Accept: "text/html",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const html = await res.text();
      const escapedRepo = REPO.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(
        `/${escapedRepo}/blob/[^/]+/([^"'\\s<>]+?\\.json)`,
        "gi",
      );
      const found = new Set<string>();
      for (const m of html.matchAll(regex)) {
        const p = decodeURIComponent(m[1]);
        if (p && !p.startsWith(".")) found.add(p);
      }
      if (found.size > 0) {
        return { ref: DEFAULT_BRANCH, paths: Array.from(found) };
      }
    }
  } catch (err) {
    console.warn(
      "⚠️ GitHub HTML fallback failed, using built-in Cubari manifest:",
      err instanceof Error ? err.message : err,
    );
  }

  // Tier 3: Guaranteed fallback manifest fetched directly from raw.githubusercontent.com
  return { ref: DEFAULT_BRANCH, paths: FALLBACK_CUBARI_FILES };
}

async function fetchReaderFilesFresh(): Promise<CubariFile[]> {
  if (!REPO) {
    console.warn("⚠️ REPO_URL is not configured in environment variables.");
    return [];
  }

  try {
    const { ref, paths } = await discoverCubariJsonFiles();

    // Fetch each JSON directly from raw.githubusercontent.com (Fastly CDN, no API rate limit)
    const results = await Promise.allSettled(
      paths.map(async (filePath) => {
        const encodedPath = filePath
          .split("/")
          .map(encodeURIComponent)
          .join("/");
        const rawUrl = `https://raw.githubusercontent.com/${REPO}/${ref}/${encodedPath}`;

        const data = await fetchJson<CubariData>(rawUrl);

        const id = Buffer.from(
          filePath.replace(/\.json$/i, ""),
          "utf-8",
        ).toString("base64");

        const gistSource = `raw/${REPO}/${ref}/${encodedPath}`;
        const gistSourceBase64 = Buffer.from(gistSource, "utf-8").toString(
          "base64",
        );
        const cubariLink = `https://cubari.moe/read/gist/${gistSourceBase64}`;

        return { id, data, cubariLink };
      }),
    );

    return results
      .filter(
        (res): res is PromiseFulfilledResult<CubariFile> =>
          res.status === "fulfilled" &&
          Boolean(res.value.data && res.value.data.title),
      )
      .map((res) => res.value);
  } catch (error) {
    console.error("❌ Failed to fetch reader files from GitHub:", error);
    return [];
  }
}

// Deduplicate concurrent requests across RSC render + safe 30-min process cache (never caches [])
export const getReaderFiles = cache(async (): Promise<CubariFile[]> => {
  const now = Date.now();
  if (cachedCubariFiles && cachedCubariFiles.expiresAt > now) {
    return cachedCubariFiles.files;
  }

  if (!inFlightCubariFetch) {
    inFlightCubariFetch = fetchReaderFilesFresh()
      .then((files) => {
        if (files.length > 0) {
          cachedCubariFiles = {
            files,
            expiresAt: Date.now() + CACHE_TTL_MS,
          };
          return files;
        }
        // On transient failure, return stale cached files if available instead of []
        return cachedCubariFiles?.files || [];
      })
      .finally(() => {
        inFlightCubariFetch = null;
      });
  }

  return inFlightCubariFetch;
});
