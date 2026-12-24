// lib/scrape-single-api.ts
import { prisma } from "@/lib/prisma";
import { scrapeTweetData } from "@/lib/api-twitter-scraper";
import { scrapePixivMetadata, extractPixivId } from "@/lib/scraper-pixiv";
import { autoTagPost } from "@/lib/tagger";
import { hasExcludedLanguageKeyword } from "@/lib/scraper";
import { resolveTranslatedThreadParent } from "@/lib/thread-linker";
import { autoAssignSeriesForPost } from "@/lib/series-detector";
import type { PixivSeriesNavData } from "@/lib/scraper-pixiv";

// ============================================================================
// DYNAMIC DB BLACKLIST & EXCLUSION RULES (Synced with BlacklistedAccount table)
// ============================================================================
const BLACKLIST_CACHE_TTL_MS = 30 * 1000;
let cachedBlacklist: {
  artists: Set<string>;
  translators: Set<string>;
  expiresAt: number;
} | null = null;

function normalizeHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\//i, "")
    .split(/[/?#]/)[0]
    .replace(/^@/, "")
    .trim()
    .toLowerCase();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function getBlacklistSets(): Promise<{
  artists: Set<string>;
  translators: Set<string>;
}> {
  const now = Date.now();
  if (cachedBlacklist && cachedBlacklist.expiresAt > now) {
    return {
      artists: cachedBlacklist.artists,
      translators: cachedBlacklist.translators,
    };
  }

  const artists = new Set<string>();
  const translators = new Set<string>();

  try {
    const records = await prisma.blacklistedAccount.findMany({
      select: { handle: true, type: true },
    });
    for (const item of records) {
      const clean = normalizeHandle(item.handle);
      if (!clean) continue;
      if (item.type === "ARTIST" || item.type === "ALL") {
        artists.add(clean);
      }
      if (item.type === "TRANSLATOR" || item.type === "ALL") {
        translators.add(clean);
      }
    }
    cachedBlacklist = {
      artists,
      translators,
      expiresAt: now + BLACKLIST_CACHE_TTL_MS,
    };
  } catch (err) {
    console.warn("[scrape-single-api] Failed to load DB blacklist:", err);
    if (cachedBlacklist) {
      return {
        artists: cachedBlacklist.artists,
        translators: cachedBlacklist.translators,
      };
    }
  }

  return { artists, translators };
}

function isInBlacklistSet(
  set: Set<string>,
  identifier?: string | null,
): boolean {
  if (!identifier || set.size === 0) return false;
  return set.has(normalizeHandle(identifier));
}

function containsBlacklistedArtist(
  artistSet: Set<string>,
  text?: string | null,
): boolean {
  if (!text || artistSet.size === 0) return false;
  const lower = text.toLowerCase();
  for (const handle of artistSet) {
    const pattern = new RegExp(
      `(?:^|[^a-z0-9_])${escapeRegExp(handle)}(?:$|[^a-z0-9_])`,
      "i",
    );
    if (pattern.test(lower)) {
      return true;
    }
  }
  return false;
}

function isExcludedLanguage(text?: string | null): boolean {
  return hasExcludedLanguageKeyword(text);
}

function extractOriginalPixivUrl(text?: string | null): string | undefined {
  if (!text) return undefined;
  const match = text.match(
    /https?:\/\/(?:www\.)?pixiv\.net\/(?:en\/)?(?:(?:users\/\d+\/)?artworks\/(\d+)|i\/(\d+)|member_illust\.php\?[^\s]*illust_id=(\d+))(?!\d|\.\.\.|…)/i,
  );
  const illustId = match?.[1] || match?.[2] || match?.[3];
  return illustId ? `https://www.pixiv.net/artworks/${illustId}` : undefined;
}

function extractOriginalTweetUrl(
  text: string,
  currentTweetId: string,
  translatorHandle: string,
): string | undefined {
  if (!text) return undefined;
  const cleanTranslator = translatorHandle.replace(/^@/, "").toLowerCase();
  const matches = text.matchAll(
    /https?:\/\/(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]+)\/status\/(\d+)/gi,
  );
  for (const match of matches) {
    const handle = match[1].toLowerCase();
    const tweetId = match[2];
    if (tweetId !== currentTweetId && handle !== cleanTranslator) {
      return match[0];
    }
  }
  return undefined;
}

export interface ScrapeSingleOptions {
  inputUrl: string;
  explicitOriginalUrl?: string;
  targetLanguage?: string;
}

export interface ScrapeResultSummary {
  transTweetId: string;
  translatorHandle: string;
  translatorName: string;
  artistHandle: string;
  artistName: string;
  sourceType: "PIXIV" | "TWITTER" | "UNKNOWN";
  sourceUrl: string;
  translatedImagesCount: number;
  originalPostId: string;
}

// ============================================================================
// CORE SERVERLESS-SAFE SCRAPER (No Playwright dependency)
// ============================================================================
export async function scrapeSinglePost(
  options: ScrapeSingleOptions,
): Promise<ScrapeResultSummary> {
  const { inputUrl, explicitOriginalUrl, targetLanguage = "en" } = options;

  const match = inputUrl.match(/\/status\/(\d+)/) || inputUrl.match(/^(\d+)$/);
  if (!match) {
    throw new Error(`Invalid tweet URL or ID: "${inputUrl}"`);
  }
  const transTweetId = match[1];
  const transTweetUrl = inputUrl.startsWith("http")
    ? inputUrl
    : `https://x.com/i/status/${transTweetId}`;

  // 1. Scrape translated post via lightweight API + load live DB blacklist in parallel
  const [transData, blacklist] = await Promise.all([
    scrapeTweetData(transTweetUrl),
    getBlacklistSets(),
  ]);
  if (!transData || !transData.mediaUrls?.length) {
    throw new Error(`Failed to scrape translated tweet or post has no images.`);
  }

  // 2. Language & DB Blacklist checks
  if (isExcludedLanguage(transData.text || "")) {
    throw new Error(
      `[Blocked Language] Caption contains excluded non-Uma language keywords.`,
    );
  }

  if (isInBlacklistSet(blacklist.translators, transData.artistHandle)) {
    throw new Error(
      `[Blacklist - Translator] Translator @${normalizeHandle(transData.artistHandle || "")} is blacklisted.`,
    );
  }

  if (
    transData.text &&
    containsBlacklistedArtist(blacklist.artists, transData.text)
  ) {
    throw new Error(
      `[Blacklist - Text] Translated caption mentions a blacklisted artist.`,
    );
  }

  // 3. Upsert Translator record
  const cleanTranslator = (transData.artistHandle || "unknown")
    .replace(/^@/, "")
    .trim();
  const translatorHandle = `@${cleanTranslator}`;

  const translator = await prisma.creator.upsert({
    where: { handle: translatorHandle },
    update: {
      name: transData.artistName || cleanTranslator,
      role: "TRANSLATOR",
    },
    create: {
      handle: translatorHandle,
      name: transData.artistName || cleanTranslator,
      profileUrl: `https://x.com/${cleanTranslator}`,
      role: "TRANSLATOR",
    },
  });

  // 4. Resolve Original Source (Pixiv vs Twitter vs Fallback)
  let originalPostId: string;
  let pixivSeriesNav: PixivSeriesNavData | null | undefined = null;
  let finalArtistName = "Unknown Artist";
  let finalArtistHandle = "@unknown";
  let resolvedSourceType: "PIXIV" | "TWITTER" | "UNKNOWN" = "UNKNOWN";
  let resolvedSourceUrl = "";

  const originalPixivUrl =
    (explicitOriginalUrl && extractPixivId(explicitOriginalUrl)
      ? explicitOriginalUrl
      : null) || extractOriginalPixivUrl(transData.text || "");

  let originalTweetUrl: string | undefined = undefined;
  if (!originalPixivUrl) {
    originalTweetUrl =
      (explicitOriginalUrl && explicitOriginalUrl.match(/\/status\/(\d+)/)
        ? explicitOriginalUrl
        : null) ||
      transData.quotedTweetUrl ||
      extractOriginalTweetUrl(
        transData.text || "",
        transTweetId,
        transData.artistHandle,
      );
  }

  // Check if this tweet is a self-reply continuation of an existing translated thread root
  const threadRes = await resolveTranslatedThreadParent(prisma, {
    tweetId: transTweetId,
    translatorId: translator.id,
    translatorHandle: translatorHandle,
    inReplyToTweetId: transData.inReplyToTweetId,
    inReplyToHandle: transData.inReplyToHandle,
    text: transData.text,
  });

  // --- CASE A: PIXIV SOURCE ---
  if (originalPixivUrl) {
    const pixivData = await scrapePixivMetadata(originalPixivUrl);

    if (pixivData) {
      if (
        isInBlacklistSet(blacklist.artists, pixivData.artistAccount) ||
        isInBlacklistSet(blacklist.artists, pixivData.artistName)
      ) {
        throw new Error(
          `[Blacklist - Pixiv] Artist [${pixivData.artistName}] is blacklisted.`,
        );
      }

      finalArtistName = pixivData.artistName;
      finalArtistHandle = `@${pixivData.artistAccount}`;
      resolvedSourceType = "PIXIV";
      resolvedSourceUrl = originalPixivUrl;

      const artist = await prisma.creator.upsert({
        where: { handle: finalArtistHandle },
        update: {
          name: pixivData.artistName,
          profileUrl: pixivData.profileUrl,
        },
        create: {
          handle: finalArtistHandle,
          name: pixivData.artistName,
          profileUrl: pixivData.profileUrl,
          role: "ARTIST",
        },
      });

      const pixivUniqueId = `pixiv-${pixivData.illustId}`;
      const origPost = await prisma.originalPost.upsert({
        where: { tweetId: pixivUniqueId },
        update: {
          content: pixivData.title || "",
          ...(pixivData.mediaUrls.length > 0
            ? {
                mediaUrls: pixivData.mediaUrls,
                mediaCount: pixivData.mediaUrls.length,
              }
            : {}),
          artistId: artist.id,
        },
        create: {
          tweetId: pixivUniqueId,
          tweetUrl: originalPixivUrl,
          postedAt: new Date(pixivData.postedAt),
          content: pixivData.title || "",
          mediaUrls: pixivData.mediaUrls,
          mediaCount: pixivData.mediaUrls.length || pixivData.pageCount || 1,
          artistId: artist.id,
        },
      });

      originalPostId = origPost.id;
      pixivSeriesNav = pixivData.seriesNavData;
      const combinedText = `${transData.text || ""} ${pixivData.title || ""} ${pixivData.caption || ""}`;
      await autoTagPost(prisma, origPost.id, combinedText);
    } else {
      // Pixiv blocked or private artwork: still link the Pixiv URL so the translated comic indexes cleanly!
      const fallbackPixivId = extractPixivId(originalPixivUrl);
      const unknownArtist = await prisma.creator.upsert({
        where: { handle: "@unknown" },
        update: {},
        create: {
          handle: "@unknown",
          name: "Unknown Artist",
          profileUrl: "https://x.com",
          role: "ARTIST",
        },
      });

      const origPost = await prisma.originalPost.upsert({
        where: {
          tweetId: fallbackPixivId
            ? `pixiv-${fallbackPixivId}`
            : `unknown-${transTweetId}`,
        },
        update: { tweetUrl: originalPixivUrl },
        create: {
          tweetId: fallbackPixivId
            ? `pixiv-${fallbackPixivId}`
            : `unknown-${transTweetId}`,
          tweetUrl: originalPixivUrl,
          postedAt: transData.postedAt ? new Date(transData.postedAt) : new Date(),
          content: transData.text || "",
          mediaUrls: [],
          mediaCount: 1,
          artistId: unknownArtist.id,
        },
      });

      resolvedSourceType = "PIXIV";
      resolvedSourceUrl = originalPixivUrl;
      originalPostId = origPost.id;
      await autoTagPost(prisma, origPost.id, transData.text || "");
    }
  }

  // --- CASE B: TWITTER SOURCE ---
  else if (originalTweetUrl) {
    const urlHandleMatch = originalTweetUrl.match(
      /(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]+)\/status/i,
    );
    const urlHandle = urlHandleMatch ? urlHandleMatch[1].toLowerCase() : "";
    if (
      urlHandle &&
      urlHandle !== "i" &&
      isInBlacklistSet(blacklist.artists, urlHandle)
    ) {
      throw new Error(
        `[Blacklist - URL] Quote URL points to blacklisted artist: @${urlHandle}`,
      );
    }

    // 🌟 Bóc tách tweetId từ originalTweetUrl
    const origTweetMatch = originalTweetUrl.match(/\/status\/(\d+)/);
    const origTweetId = origTweetMatch ? origTweetMatch[1] : null;

    if (!origTweetId) {
      throw new Error(`Invalid original tweet URL format: ${originalTweetUrl}`);
    }

    const canonicalOrigTweetUrl = `https://x.com/i/status/${origTweetId}`;
    const origData = await scrapeTweetData(originalTweetUrl);

    if (origData && origData.mediaUrls.length > 0) {
      const artistHandle = origData.artistHandle?.startsWith("@")
        ? origData.artistHandle
        : `@${origData.artistHandle || "unknown"}`;

      if (
        isInBlacklistSet(blacklist.artists, artistHandle) ||
        isInBlacklistSet(blacklist.artists, origData.artistName)
      ) {
        throw new Error(
          `[Blacklist - Artist] Original creator [${artistHandle}] is blacklisted.`,
        );
      }

      finalArtistName = origData.artistName || artistHandle;
      finalArtistHandle = artistHandle;
      resolvedSourceType = "TWITTER";
      resolvedSourceUrl = canonicalOrigTweetUrl;

      const artist = await prisma.creator.upsert({
        where: { handle: artistHandle },
        update: {
          name: finalArtistName,
          profileUrl: `https://x.com/${artistHandle.replace("@", "")}`,
        },
        create: {
          handle: artistHandle,
          name: finalArtistName,
          profileUrl: `https://x.com/${artistHandle.replace("@", "")}`,
          role: "ARTIST",
        },
      });

      // 🌟 Dùng origTweetId và canonicalOrigTweetUrl thay cho origData.tweetId / origData.tweetUrl
      const origPost = await prisma.originalPost.upsert({
        where: { tweetId: origTweetId },
        update: {
          content: origData.text || "",
          mediaUrls: origData.mediaUrls,
          mediaCount: origData.mediaUrls.length,
          artistId: artist.id,
          inReplyToTweetId: origData.inReplyToTweetId,
          quotedTweetId: origData.quotedTweetId,
        },
        create: {
          tweetId: origTweetId,
          tweetUrl: canonicalOrigTweetUrl,
          postedAt: origData.postedAt
            ? new Date(origData.postedAt)
            : new Date(),
          content: origData.text || "",
          mediaUrls: origData.mediaUrls,
          mediaCount: origData.mediaUrls.length,
          artistId: artist.id,
          inReplyToTweetId: origData.inReplyToTweetId,
          quotedTweetId: origData.quotedTweetId,
        },
      });

      originalPostId = origPost.id;
      const combinedText = `${transData.text || ""} ${origData.text || ""}`;
      await autoTagPost(prisma, origPost.id, combinedText);
    } else {
      // Fallback unknown
      const unknownArtist = await prisma.creator.upsert({
        where: { handle: "@unknown" },
        update: {},
        create: {
          handle: "@unknown",
          name: "Unknown Artist",
          profileUrl: "https://x.com",
          role: "ARTIST",
        },
      });

      const origPost = await prisma.originalPost.upsert({
        where: { tweetId: `unknown-${transTweetId}` },
        update: { content: transData.text || "" },
        create: {
          tweetId: `unknown-${transTweetId}`,
          tweetUrl: transTweetUrl,
          postedAt: transData.postedAt
            ? new Date(transData.postedAt)
            : new Date(), // 👈 Thêm dòng này
          content: "Original post not found or unlinked.",
          mediaUrls: [],
          artistId: unknownArtist.id,
        },
      });

      originalPostId = origPost.id;
      await autoTagPost(prisma, origPost.id, transData.text || "");
    }
  }

  // --- CASE C: NO SOURCE FOUND (INHERIT FROM THREAD ROOT IF AVAILABLE) ---
  else if (threadRes.isChildPart && threadRes.inheritedOriginalPostId) {
    originalPostId = threadRes.inheritedOriginalPostId;
    const inheritedOrig = await prisma.originalPost.findUnique({
      where: { id: originalPostId },
      include: { artist: true },
    });
    if (inheritedOrig) {
      finalArtistName = inheritedOrig.artist.name;
      finalArtistHandle = inheritedOrig.artist.handle;
      resolvedSourceUrl = inheritedOrig.tweetUrl;
      resolvedSourceType = inheritedOrig.tweetId.startsWith("pixiv-")
        ? "PIXIV"
        : inheritedOrig.tweetId.startsWith("unknown-")
          ? "UNKNOWN"
          : "TWITTER";
    }
    await autoTagPost(prisma, originalPostId, transData.text || "");
  }

  // --- CASE D: NO SOURCE FOUND ---
  else {
    const unknownArtist = await prisma.creator.upsert({
      where: { handle: "@unknown" },
      update: {},
      create: {
        handle: "@unknown",
        name: "Unknown Artist",
        profileUrl: "https://x.com",
        role: "ARTIST",
      },
    });

    const origPost = await prisma.originalPost.upsert({
      where: { tweetId: `unknown-${transTweetId}` },
      update: { content: transData.text || "" },
      create: {
        tweetId: `unknown-${transTweetId}`,
        tweetUrl: transTweetUrl,
        postedAt: transData.postedAt
          ? new Date(transData.postedAt)
          : new Date(), // 👈 Thêm dòng này
        content: "Original post not found or unlinked.",
        mediaUrls: [],
        artistId: unknownArtist.id,
      },
    });

    originalPostId = origPost.id;
    await autoTagPost(prisma, origPost.id, transData.text || "");
  }

  // 5. Upsert TranslatedPost
  await prisma.translatedPost.upsert({
    where: { tweetId: transTweetId },
    update: {
      content: transData.text || "",
      mediaUrls: transData.mediaUrls,
      translatorId: translator.id,
      originalPostId,
      language: targetLanguage,
      inReplyToTweetId: transData.inReplyToTweetId,
      ...(threadRes.rootPostId
        ? {
            parentPostId: threadRes.rootPostId,
            partNumber: threadRes.partNumber,
          }
        : {}),
    },
    create: {
      tweetId: transTweetId,
      tweetUrl: transTweetUrl,
      language: targetLanguage,
      content: transData.text || "",
      mediaUrls: transData.mediaUrls,
      translatorId: translator.id,
      originalPostId,
      postedAt: transData.postedAt ? new Date(transData.postedAt) : new Date(),
      inReplyToTweetId: transData.inReplyToTweetId,
      parentPostId: threadRes.rootPostId || null,
      partNumber: threadRes.partNumber || null,
    },
  });

  if (!threadRes.rootPostId) {
    await autoAssignSeriesForPost(prisma, {
      originalPostId,
      pixivSeriesNav,
    }).catch((err) =>
      console.warn("[AutoSeries Warning] single scrape:", err),
    );
  }

  return {
    transTweetId,
    translatorHandle,
    translatorName: translator.name,
    artistHandle: finalArtistHandle,
    artistName: finalArtistName,
    sourceType: resolvedSourceType,
    sourceUrl: resolvedSourceUrl,
    translatedImagesCount: transData.mediaUrls.length,
    originalPostId,
  };
}
