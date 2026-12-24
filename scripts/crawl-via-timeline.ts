import { PrismaClient } from "@prisma/client";
import { scrapeTweetMetadata, TweetData } from "../lib/scraper";
import { scrapePixivMetadata, PixivSeriesNavData } from "../lib/scraper-pixiv";
import { autoTagPost } from "../lib/tagger";
import { autoAssignSeriesForPost } from "../lib/series-detector";
import {
  resolveTranslatedThreadParent,
  sortTweetIdsOldestFirst,
} from "../lib/thread-linker";
import { chromium, Browser, BrowserContext, Page, Response } from "playwright";
import * as dotenv from "dotenv";

import translatorsData from "../config/translators.json";

dotenv.config();

const prisma = new PrismaClient();

interface TranslatorTarget {
  name?: string;
  handle: string;
  language: string;
  keywords: string[];
  requireKeywordMatch?: boolean;
}

interface ExtendedTweetData extends TweetData {
  photos?: string[];
}

const TARGET_TRANSLATORS: TranslatorTarget[] = translatorsData;

const DATE_WINDOWS = [
  // 2026
  { until: "2027-01-01", since: "2026-10-01" },
  { until: "2026-10-01", since: "2026-07-01" },
  { until: "2026-07-01", since: "2026-04-01" },
  { until: "2026-04-01", since: "2026-01-01" },

  // 2025
  { until: "2026-01-01", since: "2025-10-01" },
  { until: "2025-10-01", since: "2025-07-01" },
  { until: "2025-07-01", since: "2025-04-01" },
  { until: "2025-04-01", since: "2025-01-01" },

  // 2024
  { until: "2025-01-01", since: "2024-10-01" },
  { until: "2024-10-01", since: "2024-07-01" },
  { until: "2024-07-01", since: "2024-04-01" },
  { until: "2024-04-01", since: "2024-01-01" },

  // 2023
  { until: "2024-01-01", since: "2023-01-01" },
];

const MAX_SCROLLS_PER_WINDOW = 100;

// =========================================================================
// 🌟 KHU VỰC CẤU HÌNH BLACKLIST ĐỘNG TỪ DATABASE (ARTIST & TRANSLATOR)
// =========================================================================
const BLACKLISTED_ARTISTS = new Set<string>();
const BLACKLISTED_TRANSLATORS = new Set<string>();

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

async function loadBlacklistFromDB(): Promise<void> {
  BLACKLISTED_ARTISTS.clear();
  BLACKLISTED_TRANSLATORS.clear();

  const records = await prisma.blacklistedAccount.findMany({
    select: { handle: true, type: true },
  });

  for (const item of records) {
    const clean = normalizeHandle(item.handle);
    if (!clean) continue;

    if (item.type === "ARTIST" || item.type === "ALL") {
      BLACKLISTED_ARTISTS.add(clean);
    }
    if (item.type === "TRANSLATOR" || item.type === "ALL") {
      BLACKLISTED_TRANSLATORS.add(clean);
    }
  }

  console.log(
    `🛡️ Loaded blacklist from DB: ${BLACKLISTED_ARTISTS.size} artist(s), ${BLACKLISTED_TRANSLATORS.size} translator(s).`,
  );
}

// 1. Kiểm tra Translator bị chặn
function isTranslatorBlacklisted(identifier?: string | null): boolean {
  if (!identifier) return false;
  return BLACKLISTED_TRANSLATORS.has(normalizeHandle(identifier));
}

// 2. Kiểm tra chính xác handle hoặc tên tác giả
function isArtistBlacklisted(identifier?: string | null): boolean {
  if (!identifier) return false;
  return BLACKLISTED_ARTISTS.has(normalizeHandle(identifier));
}

// 3. Kiểm tra văn bản (nội dung tweet / URL) có nhắc tới tác giả bị chặn không
function containsBlacklistedArtist(text?: string | null): boolean {
  if (!text || BLACKLISTED_ARTISTS.size === 0) return false;
  const lower = text.toLowerCase();

  for (const handle of BLACKLISTED_ARTISTS) {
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
// =========================================================================

const EXCLUDED_LANG_KEYWORDS = [
  "traducción al español",
  "traduccion al español",
  "traducción al espanol",
  "traduccion al espanol",
  "traducción",
  "traduccion",
  "español",
  "espanol",
  "spanish",
  "スペイン訳版",
  "スペイン訳",
  "indonesian translation",
  "indonesian trans",
  "terjemahan indonesia",
  "terjemahan bahasa",
  "terjemahan",
  "bahasa indonesia",
  "bahasa",
  "indonesia",
  "indonesian",
  "インドネシア語翻訳",
  "インドネシア語訳",
  "インドネシア訳",
  "インドネシア語",
  "tradução",
  "traducao",
  "português",
  "portugues",
  "traduction",

  // Other games
  "fate grand order",
  "fate/grand order",
  "blue archive",
  "ブルーアーカイブ",
  "ブルアカ",
  "Kaguya",
  "gakumas",
  "arknights",
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleUnknownOriginalPost(
  prisma: PrismaClient,
  transData: ExtendedTweetData,
): Promise<string> {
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

  const placeholderTweetId = `unknown-${transData.tweetId}`;
  const originalPost = await prisma.originalPost.upsert({
    where: { tweetId: placeholderTweetId },
    update: {
      content: transData.text || "",
    },
    create: {
      tweetId: placeholderTweetId,
      tweetUrl: transData.tweetUrl,
      postedAt: parseValidDate(transData.postedAt, transData.tweetId),
      content: "Original post not found or not a quote tweet.",
      mediaUrls: [],
      artistId: unknownArtist.id,
    },
  });

  return originalPost.id;
}

function parseValidDate(dateStr?: string, tweetId?: string): Date {
  if (dateStr) {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) return d;
  }
  if (tweetId) {
    try {
      const epochMs = Number((BigInt(tweetId) >> 22n) + 1288834974657n);
      const d = new Date(epochMs);
      if (!isNaN(d.getTime())) return d;
    } catch {
      // Ignore conversion error
    }
  }
  return new Date();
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

function isExcludedLanguage(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return EXCLUDED_LANG_KEYWORDS.some((kw) => lower.includes(kw.toLowerCase()));
}

function matchesTranslationKeywords(
  text: string,
  target: TranslatorTarget,
): boolean {
  if (!target.requireKeywordMatch) return true;
  if (!text) return false;
  const lower = text.toLowerCase();
  return target.keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

function extractOriginalPixivUrl(text: string): string | undefined {
  if (!text) return undefined;
  // Thêm \d vào lookahead để chống regex backtracking nhả số cuối khi gặp "..."
  const match = text.match(
    /(?:https?:\/\/)?(?:www\.)?pixiv\.net\/(?:en\/)?artworks\/(\d+)(?!\d|\.\.\.|…)/i,
  );
  if (match) {
    return `https://www.pixiv.net/artworks/${match[1]}`;
  }
  return undefined;
}

async function expandTcoLinksInText(text: string): Promise<string> {
  if (!text || !text.includes("t.co/")) return text;
  const matches = Array.from(text.matchAll(/https?:\/\/t\.co\/[a-zA-Z0-9]+/gi));
  let updatedText = text;

  for (const m of matches) {
    const shortUrl = m[0];
    try {
      const res = await fetch(shortUrl, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      });

      if (res.url && !res.url.includes("t.co/")) {
        updatedText += ` ${res.url}`;
      } else {
        // Trường hợp t.co trả về 200 OK kèm HTML/JS redirect
        const html = await res.text();
        const urlMatch =
          html.match(/URL=(https?:\/\/[^"'\s>]+)/i) ||
          html.match(/<title>(https?:\/\/[^<]+)<\/title>/i) ||
          html.match(/location\.replace\(["'](https?:\/\/[^"']+)["']\)/i);

        if (urlMatch?.[1]) {
          updatedText += ` ${urlMatch[1].replace(/\\\//g, "/")}`;
        }
      }
    } catch {
      // Bỏ qua nếu mạng lỗi
    }
  }
  return updatedText;
}

interface QuotedResultContainer {
  quoted_status_result?: {
    result?: Record<string, unknown>;
  };
}

const findQuotedRecursive = (obj: unknown): Record<string, unknown> | null => {
  if (!obj || typeof obj !== "object") return null;
  const record = obj as Record<string, unknown> & QuotedResultContainer;
  if (record.quoted_status_result?.result) {
    return record.quoted_status_result.result;
  }
  for (const key of Object.keys(record)) {
    const res = findQuotedRecursive(record[key]);
    if (res) return res;
  }
  return null;
};

async function clickAllNSFWBypassButtons(page: Page): Promise<void> {
  const nsfwSelectors = [
    '[data-testid="empty_state_button_text"]',
    'div[aria-label*="sensitive" i] div[role="button"]',
    'div[aria-label*="warning" i] div[role="button"]',
    'article[data-testid="tweet"] button:has-text("Show")',
    'article[data-testid="tweet"] button:has-text("View")',
    'article[data-testid="tweet"] div[role="button"]:has-text("Show")',
    'article[data-testid="tweet"] div[role="button"]:has-text("View")',
  ];

  for (const sel of nsfwSelectors) {
    try {
      const elements = page.locator(sel);
      const count = await elements.count();
      for (let i = 0; i < count; i++) {
        const el = elements.nth(i);
        if (await el.isVisible().catch(() => false)) {
          await el.click({ force: true, timeout: 1500 }).catch(() => {});
          await sleep(250);
        }
      }
    } catch {
      // Ignore selector errors
    }
  }

  await page
    .evaluate(() => {
      const buttons = Array.from(
        document.querySelectorAll('div[role="button"], button'),
      );
      for (const b of buttons) {
        const txt = (b.textContent || "").trim().toLowerCase();
        if (
          txt === "show" ||
          txt === "view" ||
          txt === "xem" ||
          txt.includes("show content") ||
          txt.includes("view content") ||
          txt.includes("hiển thị")
        ) {
          (b as HTMLElement).click();
        }
      }
    })
    .catch(() => {});
}

async function fetchOriginalTweetUrlWithNetwork(
  context: BrowserContext,
  transTweetUrl: string,
  currentTweetId: string,
  translatorHandle: string,
): Promise<string | undefined> {
  const page = await context.newPage();
  let originalUrl: string | undefined = undefined;
  const cleanTranslator = translatorHandle.replace(/^@/, "").toLowerCase();

  const responseHandler = async (response: Response) => {
    try {
      const url = response.url();
      if (
        url.includes("/graphql/") &&
        (url.includes("Tweet") || url.includes("Status"))
      ) {
        const json: unknown = await response.json();
        const quotedResult = findQuotedRecursive(json);

        if (quotedResult) {
          const targetTweet = (quotedResult.tweet || quotedResult) as Record<
            string,
            unknown
          >;
          const restId =
            typeof targetTweet.rest_id === "string"
              ? targetTweet.rest_id
              : undefined;
          const coreResults = targetTweet.core as
            | Record<string, unknown>
            | undefined;
          const userResults = coreResults?.user_results as
            | Record<string, unknown>
            | undefined;
          const userResult = userResults?.result as
            | Record<string, unknown>
            | undefined;
          const legacy = userResult?.legacy as
            | Record<string, unknown>
            | undefined;
          const authorHandle = (legacy?.screen_name ||
            (userResult?.core as Record<string, unknown> | undefined)
              ?.screen_name) as string | undefined;

          if (
            restId &&
            restId !== currentTweetId &&
            authorHandle?.toLowerCase() !== cleanTranslator
          ) {
            const finalHandle = authorHandle || "i";
            originalUrl = `https://x.com/${finalHandle}/status/${restId}`;
          }
        }
      }
    } catch {
      // Ignore background parsing errors
    }
  };

  page.on("response", responseHandler);

  try {
    await page.goto(transTweetUrl, {
      waitUntil: "domcontentloaded",
      timeout: 25000,
    });

    for (let loop = 0; loop < 3; loop++) {
      await clickAllNSFWBypassButtons(page);
      await page.mouse.wheel(0, 400);
      await sleep(400);
    }

    let waitLoops = 0;
    while (!originalUrl && waitLoops < 8) {
      await sleep(250);
      waitLoops++;
    }

    if (!originalUrl) {
      originalUrl = await page.evaluate(
        ({ currId, transHandle }) => {
          const allArticles = Array.from(
            document.querySelectorAll('article[data-testid="tweet"]'),
          );
          const currentArticleIndex = allArticles.findIndex((art) =>
            art.querySelector(`a[href*="/status/${currId}"]`),
          );

          const currentArt =
            currentArticleIndex >= 0
              ? allArticles[currentArticleIndex]
              : allArticles[0];

          // 1. Tìm trong thẻ trích dẫn (Quote Tweet) NHƯNG CHỈ BÊN TRONG currentArt
          if (currentArt) {
            const quoteContainers = currentArt.querySelectorAll(
              '[data-testid="quoteTweet"], [data-testid="tweetQuote"], div[role="link"]',
            );

            for (const box of Array.from(quoteContainers)) {
              const links = Array.from(
                box.querySelectorAll('a[href*="/status/"]'),
              );
              for (const a of links) {
                const href = a.getAttribute("href") || "";
                const m = href.match(
                  /(?:twitter\.com|x\.com)?\/([a-zA-Z0-9_]+)\/status\/(\d+)/i,
                );
                if (
                  m &&
                  m[2] !== currId &&
                  m[1].toLowerCase() !== transHandle
                ) {
                  return `https://x.com/${m[1]}/status/${m[2]}`;
                }
              }
            }
          }

          // 2. Nếu là bài Reply: Chỉ lấy bài cha nằm NGAY TRƯỚC bài hiện tại
          if (currentArticleIndex > 0) {
            const parentArt = allArticles[currentArticleIndex - 1];
            const parentLink = parentArt.querySelector('a[href*="/status/"]');
            const href = parentLink?.getAttribute("href") || "";
            const m = href.match(
              /(?:twitter\.com|x\.com)?\/([a-zA-Z0-9_]+)\/status\/(\d+)/i,
            );
            if (m && m[2] !== currId && m[1].toLowerCase() !== transHandle) {
              return `https://x.com/${m[1]}/status/${m[2]}`;
            }
          }

          return undefined;
        },
        { currId: currentTweetId, transHandle: cleanTranslator },
      );
    }
  } catch (err) {
    console.error(
      `   ⚠️ Failed to discover original tweet URL via browser:`,
      err,
    );
  } finally {
    page.off("response", responseHandler);
    await page.close().catch(() => {});
  }

  return originalUrl;
}

// =========================================================================
// 🌟 CÁC INTERFACE ĐỊNH HÌNH DỮ LIỆU GRAPHQL (KHÔNG DÙNG ANY)
// =========================================================================
interface TwitterUrlEntity {
  url?: string;
  expanded_url?: string;
}

interface TwitterMediaEntity {
  type?: string;
  media_url_https?: string;
}

interface TwitterLegacyTweet {
  full_text?: string;
  created_at?: string;
  entities?: {
    urls?: TwitterUrlEntity[];
    media?: TwitterMediaEntity[];
  };
  extended_entities?: {
    media?: TwitterMediaEntity[];
  };
}

interface TwitterUserResult {
  core?: {
    screen_name?: string;
  };
  legacy?: {
    name?: string;
    screen_name?: string;
  };
}

interface TwitterTargetTweet {
  rest_id?: string;
  tweet?: {
    rest_id?: string;
  };
  legacy?: TwitterLegacyTweet;
  core?: {
    user_results?: {
      result?: TwitterUserResult;
    };
  };
  note_tweet?: {
    note_tweet_results?: {
      result?: {
        text?: string;
      };
    };
  };
}

// =========================================================================
// 🌟 HÀM CÀO DỮ LIỆU NSFW & GIẢI MÃ LINK QUA TRÌNH DUYỆT
// =========================================================================
async function scrapeNSFWWithBrowser(
  context: BrowserContext,
  tweetUrl: string,
): Promise<ExtendedTweetData | null> {
  const match = tweetUrl.match(/\/status\/(\d+)/) || tweetUrl.match(/^(\d+)$/);
  if (!match) return null;
  const tweetId = match[1];

  const page = await context.newPage();

  const captured = {
    graphqlTweetData: null as Partial<ExtendedTweetData> | null,
  };

  const responseHandler = async (response: Response) => {
    try {
      const url = response.url();
      if (
        url.includes("/graphql/") &&
        (url.includes("TweetDetail") ||
          url.includes("TweetResultByRestId") ||
          url.includes("Status"))
      ) {
        const json: unknown = await response.json();

        const findTweet = (obj: unknown): TwitterTargetTweet | null => {
          if (!obj || typeof obj !== "object") return null;
          const record = obj as Record<string, unknown>;

          if (record.rest_id === tweetId) {
            return record as unknown as TwitterTargetTweet;
          }

          if (record.tweet && typeof record.tweet === "object") {
            const nested = record.tweet as Record<string, unknown>;
            if (nested.rest_id === tweetId) {
              return nested as unknown as TwitterTargetTweet;
            }
          }

          for (const key of Object.keys(record)) {
            const res = findTweet(record[key]);
            if (res) return res;
          }
          return null;
        };

        const target = findTweet(json);
        if (target) {
          const legacy = target.legacy || {};
          const userResult = target.core?.user_results?.result || {};
          const userLegacy = userResult.legacy || {};
          const noteTweet = target.note_tweet?.note_tweet_results?.result?.text;

          // 1. Giải mã toàn bộ link rút gọn t.co thành expanded_url nguyên bản
          let fullText = noteTweet || legacy.full_text || "";
          if (legacy.entities?.urls?.length) {
            for (const u of legacy.entities.urls) {
              if (u.url && u.expanded_url) {
                fullText = fullText.replaceAll(u.url, u.expanded_url);
              }
            }
          }

          // 2. Lấy toàn bộ ảnh chất lượng gốc
          const photos: string[] = [];
          const mediaList =
            legacy.extended_entities?.media || legacy.entities?.media || [];
          for (const m of mediaList) {
            if (m.type === "photo" && m.media_url_https) {
              const orig = m.media_url_https.includes("?")
                ? m.media_url_https.replace(/name=[a-zA-Z0-9]+/, "name=orig")
                : `${m.media_url_https}?name=orig`;
              if (!photos.includes(orig)) photos.push(orig);
            }
          }

          captured.graphqlTweetData = {
            tweetId,
            tweetUrl: `https://x.com/i/status/${tweetId}`,
            name: userLegacy.name || userResult.core?.screen_name || "Unknown",
            handle: userLegacy.screen_name
              ? `@${userLegacy.screen_name}`
              : "@unknown",
            postedAt: legacy.created_at,
            text: fullText,
            photos,
            hasMedia: photos.length > 0,
          };
        }
      }
    } catch {
      // Bỏ qua lỗi bắt gói tin phụ
    }
  };

  page.on("response", responseHandler);

  try {
    await page.goto(tweetUrl, {
      waitUntil: "domcontentloaded",
      timeout: 25000,
    });

    await page
      .waitForSelector('article[data-testid="tweet"]', { timeout: 8000 })
      .catch(() => {});

    for (let attempt = 0; attempt < 3; attempt++) {
      await clickAllNSFWBypassButtons(page);
      await page.mouse.wheel(0, 300);
      await sleep(400);

      const hasImages = await page
        .locator('article[data-testid="tweet"] img[src*="pbs.twimg.com/media"]')
        .count();
      if (hasImages > 0) break;
    }

    await page.waitForTimeout(600);

    // 🌟 Quét DOM: Khóa chặt vào article của tweetId này (loại trừ hoàn toàn Discover more và reply khác)
    const domData = await page.evaluate((id: string) => {
      const allArticles = Array.from(
        document.querySelectorAll('article[data-testid="tweet"]'),
      );

      const art =
        allArticles.find((a) => {
          const link = a.querySelector(`a[href*="/status/${id}"]`);
          return Boolean(link);
        }) || allArticles[0];

      if (!art) return null;

      const quoteBlock = art.querySelector(
        '[data-testid="quoteTweet"], [data-testid="tweetQuote"]',
      );

      // 1. Tác giả
      const allUserBlocks = Array.from(
        art.querySelectorAll('[data-testid="User-Name"]'),
      );
      const userBlock =
        allUserBlocks.find((ub) => !quoteBlock || !quoteBlock.contains(ub)) ||
        allUserBlocks[0];

      const name =
        userBlock?.querySelector("span")?.textContent?.trim() || "Unknown";

      let handle = "@unknown";
      const profileLinks = Array.from(
        userBlock?.querySelectorAll('a[href^="/"]') || [],
      );
      for (const link of profileLinks) {
        const href = link.getAttribute("href") || "";
        if (!href.includes("/status") && !href.includes("/analytics")) {
          const clean = href.replace(/^\//, "").split("/")[0].split("?")[0];
          if (clean) {
            handle = `@${clean}`;
            break;
          }
        }
      }

      if (handle === "@unknown") {
        const spans = Array.from(userBlock?.querySelectorAll("span") || []);
        const handleSpan = spans.find((s) =>
          s.textContent?.trim().startsWith("@"),
        );
        if (handleSpan?.textContent) {
          handle = handleSpan.textContent.trim();
        }
      }

      // 2. Nội dung văn bản và gom các link t.co
      const allTextEls = Array.from(
        art.querySelectorAll('[data-testid="tweetText"]'),
      );
      const mainTextEl =
        allTextEls.find((el) => !quoteBlock || !quoteBlock.contains(el)) ||
        allTextEls[0];

      const text = mainTextEl?.textContent || "";

      const tCoLinks: string[] = [];
      if (mainTextEl) {
        const anchors = Array.from(mainTextEl.querySelectorAll("a"));
        for (const a of anchors) {
          const href = a.getAttribute("href") || "";
          if (href.includes("t.co/")) {
            tCoLinks.push(href);
          }
        }
      }

      // 3. Thời gian đăng bài
      const timeEl = art.querySelector("time");
      const postedAt =
        timeEl?.getAttribute("datetime") ||
        document.querySelector("article time")?.getAttribute("datetime") ||
        new Date().toISOString();

      // 4. Danh sách ảnh
      const photos: string[] = [];
      const images = Array.from(
        art.querySelectorAll('img[src*="pbs.twimg.com/media"]'),
      );
      images.forEach((img) => {
        if (quoteBlock && quoteBlock.contains(img)) return;
        const src = img.getAttribute("src");
        if (src) {
          const highRes = src.replace(/name=[a-zA-Z0-9]+/, "name=orig");
          if (!photos.includes(highRes)) {
            photos.push(highRes);
          }
        }
      });

      return {
        tweetId: id,
        tweetUrl: window.location.href,
        name,
        handle,
        postedAt,
        text,
        tCoLinks,
        hasMedia: photos.length > 0,
        photos,
      };
    }, tweetId);

    // 🌟 ƯU TIÊN 1: Dữ liệu bóc tách từ GraphQL
    const gqlData = captured.graphqlTweetData;
    if (gqlData && (gqlData.photos?.length || 0) > 0) {
      return {
        tweetId: gqlData.tweetId || tweetId,
        tweetUrl: gqlData.tweetUrl || tweetUrl,
        name: gqlData.name || domData?.name || "Unknown",
        handle: gqlData.handle || domData?.handle || "@unknown",
        postedAt:
          gqlData.postedAt || domData?.postedAt || new Date().toISOString(),
        text: gqlData.text || domData?.text || "",
        hasMedia: true,
        photos: gqlData.photos || domData?.photos || [],
      };
    }

    // 🌟 ƯU TIÊN 2: Dữ liệu DOM (giải mã thêm redirect link t.co nếu có)
    if (domData && domData.tCoLinks && domData.tCoLinks.length > 0) {
      for (const shortLink of domData.tCoLinks) {
        try {
          const headRes = await page.request.get(shortLink, {
            maxRedirects: 5,
            timeout: 5000,
          });
          const resolvedUrl = headRes.url();
          if (resolvedUrl && !resolvedUrl.includes("t.co/")) {
            domData.text += ` ${resolvedUrl}`;
          }
        } catch {
          // Bỏ qua lỗi phân giải link
        }
      }
    }

    if (domData) {
      return {
        tweetId: domData.tweetId,
        tweetUrl: domData.tweetUrl,
        name: domData.name,
        handle: domData.handle,
        postedAt: domData.postedAt,
        text: domData.text,
        hasMedia: domData.hasMedia,
        photos: domData.photos,
      };
    }

    return null;
  } catch (err) {
    console.error(
      `   ⚠️ Failed to scrape NSFW content via Browser [${tweetId}]:`,
      err,
    );
    return null;
  } finally {
    page.off("response", responseHandler);
    await page.close().catch(() => {});
  }
}

// =========================================================================
// 🌟 QUÉT TWEET ID THEO TỪNG KHUNG THỜI GIAN LỊCH SỬ (DATE_WINDOWS)
// =========================================================================
async function discoverTweetIds(
  context: BrowserContext,
  target: TranslatorTarget,
): Promise<string[]> {
  const page = await context.newPage();
  const discoveredIds = new Set<string>();
  const cleanHandle = target.handle.replace(/^@/, "");

  let keywordQuery = "";
  if (
    target.requireKeywordMatch &&
    target.keywords &&
    target.keywords.length > 0
  ) {
    const formattedKeywords = target.keywords
      .map((k) => (k.includes(" ") ? `"${k}"` : k))
      .join(" OR ");
    keywordQuery = ` (${formattedKeywords})`;
  }

  try {
    for (const timeWindow of DATE_WINDOWS) {
      const query = `(from:${cleanHandle})${keywordQuery} since:${timeWindow.since} until:${timeWindow.until}`;
      const searchUrl = `https://x.com/search?q=${encodeURIComponent(query)}&f=live`;

      console.log(
        `\n📅 [@${cleanHandle}] Window: [${timeWindow.since} -> ${timeWindow.until}]`,
      );

      try {
        await page.goto(searchUrl, {
          waitUntil: "domcontentloaded",
          timeout: 35000,
        });

        await sleep(3000);

        // Xử lý nút Retry nếu X báo tạm thời không tải được kết quả tìm kiếm
        const retryBtn = page
          .locator(
            'button:has-text("Retry"), div[role="button"]:has-text("Retry")',
          )
          .first();

        if (await retryBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
          console.log(`   🔄 Detected "Retry" button, clicking...`);
          await retryBtn.click().catch(() => {});
          await sleep(3000);
        }

        const tweetFound = await page
          .waitForSelector('article[data-testid="tweet"]', { timeout: 10000 })
          .then(() => true)
          .catch(() => false);

        if (!tweetFound) {
          console.log(
            `   ⚠️ No tweets found in window [${timeWindow.since} -> ${timeWindow.until}]`,
          );
          continue;
        }

        let emptyScrollCount = 0;

        for (let scroll = 1; scroll <= MAX_SCROLLS_PER_WINDOW; scroll++) {
          const tweetsOnPage = await page.evaluate((targetHandle) => {
            const articles = Array.from(
              document.querySelectorAll('article[data-testid="tweet"]'),
            );
            const results: { id: string; datetime?: string; text: string }[] =
              [];

            articles.forEach((art) => {
              const socialContext = art.querySelector(
                '[data-testid="socialContext"]',
              );
              if (
                socialContext &&
                socialContext.textContent?.toLowerCase().includes("repost")
              ) {
                return;
              }

              const link = art.querySelector('a[href*="/status/"]');
              const timeEl = art.querySelector("time");
              const textEl = art.querySelector('[data-testid="tweetText"]');

              if (link) {
                const href = link.getAttribute("href") || "";
                const match = href.match(
                  new RegExp(`^\\/${targetHandle}\\/status\\/(\\d+)`, "i"),
                );

                if (match) {
                  results.push({
                    id: match[1],
                    datetime: timeEl?.getAttribute("datetime") || undefined,
                    text: textEl?.textContent || "",
                  });
                }
              }
            });
            return results;
          }, cleanHandle);

          const prevSize = discoveredIds.size;

          for (const item of tweetsOnPage) {
            const textLower = item.text.toLowerCase();
            const matchesKeyword =
              !target.requireKeywordMatch ||
              target.keywords.length === 0 ||
              target.keywords.some((kw) =>
                textLower.includes(kw.toLowerCase()),
              );

            if (matchesKeyword) {
              discoveredIds.add(item.id);
            }
          }

          const newlyFound = discoveredIds.size - prevSize;
          if (newlyFound === 0) {
            emptyScrollCount++;
            if (emptyScrollCount >= 4) {
              break;
            }
          } else {
            emptyScrollCount = 0;
            console.log(
              `   [Scroll ${scroll}/${MAX_SCROLLS_PER_WINDOW}] +${newlyFound} new tweets (Total: ${discoveredIds.size})`,
            );
          }

          await page.mouse.wheel(0, 2500);
          await sleep(1800);
        }
      } catch (err) {
        console.error(
          `   ⚠️ Error accessing time window [${timeWindow.since} -> ${timeWindow.until}]:`,
          err,
        );
      }

      await sleep(1500);
    }
  } finally {
    await page.close().catch(() => {});
  }

  return Array.from(discoveredIds);
}

async function processTranslator(
  context: BrowserContext,
  target: TranslatorTarget,
): Promise<void> {
  const cleanHandle = target.handle.replace(/^@/, "");
  const translatorHandleWithAt = `@${cleanHandle}`;
  const displayName = target.name || cleanHandle;

  console.log(`\n=======================================================`);
  console.log(`🚀 STARTING CRAWL: ${displayName} (${translatorHandleWithAt})`);
  console.log(`=======================================================`);

  const existingTranslator = await prisma.creator.findUnique({
    where: { handle: translatorHandleWithAt },
  });

  const initialName = existingTranslator?.name || target.name || cleanHandle;

  const translator = await prisma.creator.upsert({
    where: { handle: translatorHandleWithAt },
    update: {
      isTarget: true,
      filterTags: target.keywords.join(", "),
      role: "TRANSLATOR",
    },
    create: {
      handle: translatorHandleWithAt,
      name: initialName,
      profileUrl: `https://x.com/${cleanHandle}`,
      isTarget: true,
      filterTags: target.keywords.join(", "),
      role: "TRANSLATOR",
    },
  });

  const tweetIdList = sortTweetIdsOldestFirst(
    await discoverTweetIds(context, target),
  );
  console.log(
    `\n📦 Discovered ${tweetIdList.length} tweet IDs. Checking existing posts in DB...`,
  );

  if (tweetIdList.length === 0) {
    console.log(`\n🏁 Finished @${cleanHandle}: Saved: 0 | Skipped: 0`);
    return;
  }

  const existingRecords = await prisma.translatedPost.findMany({
    where: {
      tweetId: { in: tweetIdList },
    },
    select: { tweetId: true, mediaUrls: true },
  });

  const existingTweetIds = new Set(
    existingRecords
      .filter((post) => post.mediaUrls && post.mediaUrls.length > 0)
      .map((post) => post.tweetId),
  );

  const repairingTweetIds = new Set(
    existingRecords
      .filter((post) => !post.mediaUrls || post.mediaUrls.length === 0)
      .map((post) => post.tweetId),
  );

  let savedCount = 0;
  let skippedCount = 0;
  let hasSyncedTranslatorName = false;

  for (let idx = 0; idx < tweetIdList.length; idx++) {
    const tId = tweetIdList[idx];

    if (existingTweetIds.has(tId)) {
      console.log(
        `   ⏭️ [${idx + 1}/${tweetIdList.length}] ID ${tId} already exists in DB, skipping...`,
      );
      skippedCount++;
      continue;
    }

    if (repairingTweetIds.has(tId)) {
      console.log(
        `   🛠️ [Repairing Media] ID ${tId} exists in DB with empty media. Re-fetching...`,
      );
    }

    const transTweetUrl = `https://x.com/${cleanHandle}/status/${tId}`;

    let transData: ExtendedTweetData | null = await scrapeTweetMetadata(
      transTweetUrl,
      false,
    );

    if (transData) {
      if (
        isExcludedLanguage(transData.text || "") ||
        transData.lang === "es" ||
        transData.lang === "id"
      ) {
        console.log(
          `   🚫 [Skip Excluded Lang] ID ${tId}: Blocked keyword/language detected.`,
        );
        skippedCount++;
        continue;
      }

      if (!matchesTranslationKeywords(transData.text || "", target)) {
        skippedCount++;
        continue;
      }
    }

    if (!transData || !transData.photos?.length) {
      console.log(
        `   🔞 [NSFW Detected] ID ${tId}: Unlocking content via browser...`,
      );
      transData = await scrapeNSFWWithBrowser(context, transTweetUrl);

      if (!transData) {
        skippedCount++;
        continue;
      }

      if (
        isExcludedLanguage(transData.text || "") ||
        !matchesTranslationKeywords(transData.text || "", target)
      ) {
        console.log(`   🚫 [Skip Excluded Lang (Browser)] ID ${tId}`);
        skippedCount++;
        continue;
      }
    }

    if (!transData.hasMedia || !transData.photos?.length) {
      continue;
    }

    // 🌟 CHỐT CHẶN 1: Quét thẳng text của bài dịch (nếu dịch giả ghi Art: @blacklisted)
    if (transData.text && containsBlacklistedArtist(transData.text)) {
      console.log(
        `   ⛔ [Blacklist - Text] ID ${tId}: Mentioned a blacklisted artist in text. Skipping...`,
      );
      skippedCount++;
      continue;
    }

    const authorHandle = (transData.handle || "")
      .replace(/^@/, "")
      .trim()
      .toLowerCase();

    if (authorHandle && authorHandle !== cleanHandle.toLowerCase()) {
      console.log(
        `   ⏭️ [Skip Repost] ID ${tId} is authored by @${authorHandle}, not @${cleanHandle}. Skipping...`,
      );
      skippedCount++;
      continue;
    }

    const isTargetHandle = authorHandle === cleanHandle.toLowerCase();

    if (
      !hasSyncedTranslatorName &&
      isTargetHandle &&
      transData.name &&
      transData.name !== "Unknown" &&
      transData.name !== "Unknown Artist" &&
      transData.name !== "Unknown Translator"
    ) {
      const cleanName = transData.name.trim();
      if (cleanName && cleanName !== translator.name) {
        await prisma.creator.update({
          where: { id: translator.id },
          data: { name: cleanName },
        });
        console.log(
          `   🔄 Synced new X display name: "${translator.name}" ➔ "${cleanName}"`,
        );
        translator.name = cleanName;
      }
      hasSyncedTranslatorName = true;
    }

    transData.text = await expandTcoLinksInText(transData.text || "");

    const threadRes = await resolveTranslatedThreadParent(prisma, {
      tweetId: transData.tweetId,
      translatorId: translator.id,
      translatorHandle: translatorHandleWithAt,
      conversationId: transData.conversationId,
      inReplyToTweetId: transData.inReplyToTweetId,
      inReplyToHandle: transData.inReplyToHandle,
      text: transData.text,
    });

    // --- TÌM LINK BÀI GỐC CỦA ARTIST (ƯU TIÊN PIXIV NẾU CÓ) ---
    let originalPixivUrl: string | undefined = extractOriginalPixivUrl(
      transData.text || "",
    );

    if (!originalPixivUrl && /pixiv\.net/i.test(transData.text || "")) {
      console.log(
        `   🔍 ID ${tId}: Phát hiện link Pixiv bị rút gọn (...), đang mở trình duyệt lấy full URL...`,
      );
      const fullBrowserData = await scrapeNSFWWithBrowser(
        context,
        transTweetUrl,
      );
      if (fullBrowserData?.text) {
        transData.text = await expandTcoLinksInText(fullBrowserData.text);
        originalPixivUrl = extractOriginalPixivUrl(transData.text);
      }
    }

    let originalTweetUrl: string | undefined = transData.quotedTweetUrl;

    // Chỉ tìm link Twitter nếu KHÔNG có link Pixiv và bài dịch KHÔNG ghi nguồn là pixiv.net
    if (!originalPixivUrl && !/pixiv\.net/i.test(transData.text || "")) {
      if (!originalTweetUrl) {
        originalTweetUrl = extractOriginalTweetUrl(
          transData.text || "",
          tId,
          target.handle,
        );
      }

      if (!originalTweetUrl && !(threadRes.isChildPart && threadRes.inheritedOriginalPostId)) {
        console.log(
          `   🔍 [${idx + 1}/${tweetIdList.length}] Original quote not found in text, resolving via Network/DOM...`,
        );
        originalTweetUrl = await fetchOriginalTweetUrlWithNetwork(
          context,
          transTweetUrl,
          tId,
          target.handle,
        );
      }

      // 🌟 CHỐT CHẶN: Quét URL bài gốc Twitter (loại trừ trường hợp x.com/i/status/...)
      if (originalTweetUrl) {
        const urlHandleMatch = originalTweetUrl.match(
          /(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]+)\/status/i,
        );
        const urlHandle = urlHandleMatch ? urlHandleMatch[1].toLowerCase() : "";

        if (urlHandle && urlHandle !== "i" && isArtistBlacklisted(urlHandle)) {
          console.log(
            `   ⛔ [Blacklist - URL] ID ${tId} points to blacklisted artist: @${urlHandle}. Skipping...`,
          );
          skippedCount++;
          continue;
        }
      }
    }

    let originalPostId: string;
    let pixivSeriesNav: PixivSeriesNavData | null | undefined = null;
    let fallbackArtistName = "Unknown Artist";

    // ==============================================================
    // TRƯỜNG HỢP 1: BÀI GỐC LÀ LINK PIXIV
    // ==============================================================
    if (originalPixivUrl) {
      console.log(
        `   🎨 [Pixiv Source] ID ${tId}: Tìm thấy link gốc Pixiv ➔ ${originalPixivUrl}`,
      );
      const pixivData = await scrapePixivMetadata(originalPixivUrl);

      if (pixivData) {
        if (
          isArtistBlacklisted(pixivData.artistAccount) ||
          isArtistBlacklisted(pixivData.artistName)
        ) {
          console.log(
            `   ⛔ [Blacklist - Pixiv] Tác giả Pixiv [${pixivData.artistName} (@${pixivData.artistAccount})] nằm trong blacklist. Bỏ qua...`,
          );
          skippedCount++;
          continue;
        }

        fallbackArtistName = pixivData.artistName;
        const artistHandle = `@${pixivData.artistAccount}`;

        const artist = await prisma.creator.upsert({
          where: { handle: artistHandle },
          update: {
            role: "ARTIST",
            name: pixivData.artistName,
            profileUrl: pixivData.profileUrl,
          },
          create: {
            handle: artistHandle,
            name: pixivData.artistName,
            profileUrl: pixivData.profileUrl,
            role: "ARTIST",
          },
        });

        const pixivPostId = `pixiv-${pixivData.illustId}`;
        const newPixivMedia = pixivData.mediaUrls || [];

        let originalPost = await prisma.originalPost.findUnique({
          where: { tweetId: pixivPostId },
        });

        if (!originalPost) {
          originalPost = await prisma.originalPost.create({
            data: {
              tweetId: pixivPostId,
              tweetUrl: originalPixivUrl,
              postedAt: new Date(pixivData.postedAt),
              content: pixivData.title || "",
              mediaUrls: newPixivMedia,
              mediaCount: newPixivMedia.length || 1,
              artistId: artist.id,
            },
          });
        } else if (newPixivMedia.length > originalPost.mediaUrls.length) {
          originalPost = await prisma.originalPost.update({
            where: { id: originalPost.id },
            data: {
              mediaUrls: newPixivMedia,
              mediaCount: newPixivMedia.length,
            },
          });
        }

        originalPostId = originalPost.id;
        pixivSeriesNav = pixivData.seriesNavData;

        const combinedText = `${transData.text || ""} ${pixivData.title || ""} ${pixivData.caption || ""}`;
        await autoTagPost(prisma, originalPost.id, combinedText);
      } else {
        if (containsBlacklistedArtist(originalPixivUrl)) {
          console.log(
            `   ⛔ [Blacklist - Pixiv Fail] Link Pixiv nằm trong blacklist. Bỏ qua...`,
          );
          skippedCount++;
          continue;
        }

        console.log(
          `   ⚠️ Không cào được dữ liệu Pixiv, chuyển sang gán Unknown Artist.`,
        );
        originalPostId = await handleUnknownOriginalPost(prisma, transData);
        await autoTagPost(prisma, originalPostId, transData.text || "");
      }
    }

    // ==============================================================
    // TRƯỜNG HỢP 2: BÀI GỐC LÀ LINK TWITTER / X
    // ==============================================================
    else if (originalTweetUrl) {
      let origData: ExtendedTweetData | null = await scrapeTweetMetadata(
        originalTweetUrl,
        false,
      );

      if (!origData || !origData.photos?.length) {
        console.log(
          `   🔞 Scraping original tweet photos via browser (NSFW)...`,
        );
        origData = await scrapeNSFWWithBrowser(context, originalTweetUrl);
      }

      if (origData) {
        const artistHandle = origData.handle.startsWith("@")
          ? origData.handle
          : `@${origData.handle}`;

        const validArtistName =
          origData.name &&
          origData.name !== "Unknown" &&
          origData.name !== "Unknown Artist"
            ? origData.name.trim()
            : undefined;

        if (
          isArtistBlacklisted(artistHandle) ||
          isArtistBlacklisted(validArtistName)
        ) {
          console.log(
            `   ⛔ [Blacklist - Artist] ID ${tId}: Original creator [${validArtistName || ""} (${artistHandle})] is blacklisted. Skipping...`,
          );
          skippedCount++;
          continue;
        }

        fallbackArtistName = validArtistName || artistHandle;

        const artist = await prisma.creator.upsert({
          where: { handle: artistHandle },
          update: {
            role: "ARTIST",
            ...(validArtistName ? { name: validArtistName } : {}),
          },
          create: {
            handle: artistHandle,
            name: validArtistName || artistHandle,
            profileUrl: `https://x.com/${artistHandle.replace("@", "")}`,
            role: "ARTIST",
          },
        });

        const newOrigPhotos = origData.photos || [];

        let originalPost = await prisma.originalPost.findUnique({
          where: { tweetId: origData.tweetId },
        });

        if (!originalPost) {
          originalPost = await prisma.originalPost.create({
            data: {
              tweetId: origData.tweetId,
              tweetUrl: origData.tweetUrl,
              postedAt: parseValidDate(origData.postedAt, origData.tweetId),
              content: origData.text || "",
              mediaUrls: newOrigPhotos,
              mediaCount: newOrigPhotos.length || 1,
              artistId: artist.id,
            },
          });
        } else if (newOrigPhotos.length > originalPost.mediaUrls.length) {
          originalPost = await prisma.originalPost.update({
            where: { id: originalPost.id },
            data: {
              mediaUrls: newOrigPhotos,
              mediaCount: newOrigPhotos.length,
            },
          });
        }

        originalPostId = originalPost.id;
        const combinedText = `${transData.text || ""} ${origData.text || ""}`;
        await autoTagPost(prisma, originalPost.id, combinedText);
      } else {
        if (containsBlacklistedArtist(originalTweetUrl)) {
          console.log(
            `   ⛔ [Blacklist - Fallback] Original tweet link matched blacklist on failed scrape. Skipping...`,
          );
          skippedCount++;
          continue;
        }

        originalPostId = await handleUnknownOriginalPost(prisma, transData);
        await autoTagPost(prisma, originalPostId, transData.text || "");
      }
    }

    // ==============================================================
    // TRƯỜNG HỢP 3: KẾ THỪA BÀI GỐC TỪ THREAD ROOT
    // ==============================================================
    else if (threadRes.isChildPart && threadRes.inheritedOriginalPostId) {
      originalPostId = threadRes.inheritedOriginalPostId;
      const rootOrig = await prisma.originalPost.findUnique({
        where: { id: originalPostId },
        include: { artist: true },
      });
      if (rootOrig) fallbackArtistName = rootOrig.artist.name;
      await autoTagPost(prisma, originalPostId, transData.text || "");
    }

    // ==============================================================
    // TRƯỜNG HỢP 4: KHÔNG TÌM THẤY BẤT KỲ LINK GỐC NÀO
    // ==============================================================
    else {
      console.log(
        `   ⚠️ [${idx + 1}/${tweetIdList.length}] ID ${tId}: Not a quote tweet and no Pixiv source. Fallback to Unknown Artist.`,
      );
      originalPostId = await handleUnknownOriginalPost(prisma, transData);
      await autoTagPost(prisma, originalPostId, transData.text || "");
    }

    // LƯU BÀI DỊCH VÀO DATABASE
    await prisma.translatedPost.upsert({
      where: { tweetId: transData.tweetId },
      update: {
        content: transData.text || "",
        mediaUrls: transData.photos || [],
        postedAt: parseValidDate(transData.postedAt, transData.tweetId),
        translatorId: translator.id,
        originalPostId: originalPostId,
        conversationId: transData.conversationId || undefined,
        inReplyToTweetId: transData.inReplyToTweetId || undefined,
        ...(threadRes.rootPostId
          ? {
              parentPostId: threadRes.rootPostId,
              partNumber: threadRes.partNumber,
            }
          : {}),
      },
      create: {
        tweetId: transData.tweetId,
        tweetUrl: transData.tweetUrl,
        language: target.language,
        content: transData.text || "",
        mediaUrls: transData.photos || [],
        postedAt: parseValidDate(transData.postedAt, transData.tweetId),
        translatorId: translator.id,
        originalPostId: originalPostId,
        conversationId: transData.conversationId || null,
        inReplyToTweetId: transData.inReplyToTweetId || null,
      parentPostId: threadRes.rootPostId || null,
      partNumber: threadRes.rootPostId ? threadRes.partNumber || 2 : null,
    },
  });

  if (!threadRes.rootPostId) {
    await autoAssignSeriesForPost(prisma, {
      originalPostId,
      pixivSeriesNav,
    }).catch((err) =>
      console.warn(`   ⚠️ [AutoSeries Warning] Failed on ${originalPostId}:`, err),
    );
  }

    savedCount++;
    const isUnknown = fallbackArtistName === "Unknown Artist";
    const artistDisplay = isUnknown ? "❓ Unknown Artist" : fallbackArtistName;
    const sourceStatus = isUnknown ? " [No Quote/Fallback]" : "";

    console.log(
      `   ✅ [${idx + 1}/${tweetIdList.length}] Saved: ${artistDisplay} ➔ @${cleanHandle} (${tId}) [${transData.photos?.length || 0} images]${sourceStatus}`,
    );

    await sleep(1000);
  }

  console.log(
    `\n🏁 Finished @${cleanHandle}: Saved: ${savedCount} | Skipped: ${skippedCount}`,
  );
}

async function launchRealBrowser(isHeadless: boolean): Promise<Browser> {
  const launchArgs = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-blink-features=AutomationControlled",
  ];

  for (const channel of ["chrome", "msedge", "chromium"] as const) {
    try {
      const browser = await chromium.launch({
        channel,
        headless: isHeadless,
        args: launchArgs,
      });
      console.log(`🌐 Launched browser: ${channel} (headless=${isHeadless})`);
      return browser;
    } catch {
      // Try next channel
    }
  }

  return chromium.launch({ headless: isHeadless, args: launchArgs });
}

async function main() {
  await loadBlacklistFromDB();

  const authToken = process.env.TWITTER_AUTH_TOKEN?.trim();
  const ct0 = process.env.TWITTER_CT0?.trim();

  console.log("🔍 Environment Check:");
  console.log(
    " - DATABASE_URL:",
    process.env.DATABASE_URL ? "Loaded" : "MISSING",
  );
  console.log(" - TWITTER_AUTH_TOKEN:", authToken ? "Loaded" : "MISSING");
  console.log(" - TWITTER_CT0:", ct0 ? "Loaded" : "MISSING");

  const isHeadless = process.env.HEADLESS !== "false";
  const browser = await launchRealBrowser(isHeadless);

  try {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      locale: "en-US",
      timezoneId: "Asia/Ho_Chi_Minh",
    });

    await context.addInitScript(`
      window.__name = (fn) => fn;
      Object.defineProperty(navigator, "webdriver", {
        get: () => undefined,
      });
    `);

    // Chặn font, analytics, video stream nhưng GIỮ LẠI toàn bộ ảnh pbs.twimg.com
    await context.route("**/*", (route) => {
      const resourceType = route.request().resourceType();
      const url = route.request().url();

      if (
        resourceType === "font" ||
        url.includes("google-analytics") ||
        url.includes("video.twimg.com") ||
        url.includes("/video.")
      ) {
        return route.abort();
      }
      return route.continue();
    });

    if (authToken && ct0) {
      const domains = [".x.com", ".twitter.com"];
      for (const domain of domains) {
        await context.addCookies([
          {
            name: "auth_token",
            value: authToken,
            domain,
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "None",
          },
          {
            name: "ct0",
            value: ct0,
            domain,
            path: "/",
            secure: true,
            sameSite: "Lax",
          },
        ]);
      }
    }

    const cliFilter = process.argv[2]?.replace(/^@/, "").toLowerCase();
    const targetsToRun = cliFilter
      ? TARGET_TRANSLATORS.filter((t) => normalizeHandle(t.handle) === cliFilter)
      : TARGET_TRANSLATORS;

    console.log(
      `🚀 Starting timeline crawl across ${targetsToRun.length} translator(s) (headless=${isHeadless})...`,
    );

    for (const target of targetsToRun) {
      if (isTranslatorBlacklisted(target.handle)) {
        console.log(
          `\n⛔ [Blacklist - Translator] Skipping @${normalizeHandle(target.handle)}...`,
        );
        continue;
      }

      try {
        await processTranslator(context, target);
      } catch (err) {
        console.error(
          `❌ Translator @${normalizeHandle(target.handle)} failed:`,
          err,
        );
      }
      console.log(`⏳ Cooldown for 3 seconds before next translator...`);
      await sleep(3000);
    }
  } finally {
    await browser.close().catch(() => {});
  }
  console.log(`\n🎉 COMPLETED CRAWLING ALL TARGET TRANSLATORS!`);
}

main()
  .catch((err) => {
    console.error("Execution error:", err);
    process.exit(1);
  })
  .finally(async () => await prisma.$disconnect());