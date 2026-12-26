import { PrismaClient } from "@prisma/client";
import {
  hasExcludedLanguageKeyword,
  scrapeTweetMetadata,
  TweetData,
} from "../lib/scraper";
import { scrapePixivMetadata, PixivSeriesNavData } from "../lib/scraper-pixiv";
import { autoTagPost } from "../lib/tagger";
import { autoAssignSeriesForPost } from "../lib/series-detector";
import { scrapeSinglePost } from "../lib/scrape-single-api";
import {
  resolveTranslatedThreadParent,
  shouldCheckTopDownSelfReplies,
  sortTweetIdsOldestFirst,
} from "../lib/thread-linker";
import { chromium, Browser, BrowserContext, Page, Response } from "playwright";
import * as dotenv from "dotenv";
import * as fs from "fs";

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
  selfReplyChildren?: ExtendedTweetData[];
}

interface ScrapedResult {
  originalPostId: string;
  artistName: string;
  translatorHandle: string;
  tweetId: string;
  rootTweetId?: string;
  partNumber?: number;
  imageCount?: number;
  tweetUrl: string;
  imageUrl?: string;
}

const TARGET_TRANSLATORS: TranslatorTarget[] = translatorsData;
const ENABLE_PROFILE_FALLBACK = process.env.ENABLE_PROFILE_FALLBACK === "true";
const CHECKPOINT_SETTING_KEY = "crawler_checkpoint";
const CHECKPOINT_TTL_MS = 20 * 60 * 60 * 1000; // 20h (< 24h daily batch cycle)

interface ScopeCheckpoint {
  scope: string;
  stoppedHandle: string;
  completedHandles: string[];
  remainingHandles: string[];
  updatedAt: string;
}

interface CrawlerCheckpointStore {
  pendingByScope: Record<string, ScopeCheckpoint>;
}

// Calculate sliding window: from 3 days ago until tomorrow (current + 1 day)
const now = new Date();
const tomorrow = new Date(now.getTime() + 1 * 24 * 60 * 60 * 1000);
const UNTIL_DATE = tomorrow.toISOString().split("T")[0];

const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
const SINCE_DATE = threeDaysAgo.toISOString().split("T")[0];
const SINCE_CUTOFF_MS = new Date(`${SINCE_DATE}T00:00:00Z`).getTime();

const CURRENT_QUARTER_WINDOW = {
  since: SINCE_DATE,
  until: UNTIL_DATE,
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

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

async function loadBlacklistFromDB(maxRetries = 3): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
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
      return;
    } catch (err) {
      console.error(
        `⚠️ Failed to load blacklist (attempt ${attempt}/${maxRetries}):`,
        formatError(err),
      );
      if (attempt < maxRetries) {
        await sleep(3000 * attempt);
      } else {
        throw err;
      }
    }
  }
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

async function safeAutoTagPost(
  prismaClient: PrismaClient,
  postId: string,
  text: string,
): Promise<void> {
  try {
    await autoTagPost(prismaClient, postId, text);
  } catch (err) {
    console.warn(
      `   ⚠️ [AutoTag Warning] Failed to auto-tag post ${postId} (continuing):`,
      formatError(err),
    );
  }
}

async function handleUnknownOriginalPost(
  prismaClient: PrismaClient,
  transData: ExtendedTweetData,
): Promise<string> {
  const unknownArtist = await prismaClient.creator.upsert({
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
  const originalPost = await prismaClient.originalPost.upsert({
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

// --- DISCORD WEBHOOK INTEGRATION ---
async function sendDiscordNotification(posts: ScrapedResult[]) {
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (!webhookUrl) {
    console.warn(
      " ⚠️ DISCORD_WEBHOOK_URL is not set. Skipping Discord notification.",
    );
    return;
  }

  if (posts.length === 0) return;

  // Group multi-part thread tweets scraped in the same run into a single embed
  const groupedMap = new Map<
    string,
    ScrapedResult & { partsCount: number; totalImages: number }
  >();
  for (const p of posts) {
    const groupKey = p.rootTweetId || p.tweetId;
    const existing = groupedMap.get(groupKey);
    if (!existing) {
      groupedMap.set(groupKey, {
        ...p,
        tweetId: groupKey,
        partsCount: 1,
        totalImages: p.imageCount || 1,
      });
    } else {
      existing.partsCount += 1;
      existing.totalImages += p.imageCount || 1;
      // Prefer Part 1 URL, originalPostId, and cover image when root was also scraped
      if (p.tweetId === groupKey || p.partNumber === 1) {
        existing.originalPostId = p.originalPostId;
        existing.tweetUrl = p.tweetUrl;
        if (p.imageUrl) existing.imageUrl = p.imageUrl;
        if (p.artistName && p.artistName !== "Unknown Artist") {
          existing.artistName = p.artistName;
        }
      }
    }
  }
  const groupedPosts = Array.from(groupedMap.values());
  const siteBaseUrl = (
    process.env.NEXT_PUBLIC_SITE_URL || "https://www.uma-index.top"
  ).replace(/\/+$/, "");

  try {
    const CHUNK_SIZE = 10;
    const batches: (typeof groupedPosts)[] = [];
    for (let i = 0; i < groupedPosts.length; i += CHUNK_SIZE) {
      batches.push(groupedPosts.slice(i, i + CHUNK_SIZE));
    }

    for (let index = 0; index < batches.length; index++) {
      const batch = batches[index];
      const embeds = batch.map((p) => {
        const cleanImageUrl = p.imageUrl
          ? p.imageUrl.replace(/name=[a-zA-Z0-9]+/, "name=medium")
          : undefined;
        const partSuffix =
          p.partsCount > 1
            ? ` [${p.partsCount} parts · ${p.totalImages}P]`
            : "";
        const webUrl = `${siteBaseUrl}/post/${p.originalPostId}?tl=${p.tweetId}`;

        return {
          title: `${p.artistName} ➔ @${p.translatorHandle}${partSuffix}`,
          url: webUrl,
          description: `[📖 Read on Umazing Index](${webUrl})  •  [𝕏 View on X](${p.tweetUrl})`,
          color: 4044018,
          image: cleanImageUrl ? { url: cleanImageUrl } : undefined,
          footer: { text: `Tweet ID: ${p.tweetId}` },
        };
      });

      const content =
        index === 0
          ? `✅ **Update Complete!** Found and saved **${groupedPosts.length}** new translated comic(s) (${posts.length} tweet part(s)).`
          : undefined;

      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, embeds }),
      });

      if (!res.ok) {
        const errorText = await res.text();
        console.error(
          ` ❌ Discord rejected batch ${index + 1}/${batches.length} [Status ${res.status}]:`,
          errorText,
        );
      } else {
        console.log(
          ` 💬 Delivered batch ${index + 1}/${batches.length} (${batch.length} posts).`,
        );
      }

      if (index < batches.length - 1) {
        await sleep(1000);
      }
    }
  } catch (err) {
    console.error(" ⚠️ Failed to execute Discord webhook fetch:", err);
  }
}

async function sendDiscordAlert(
  errorMessage: string,
  isPartialWarning = false,
) {
  // Never post crawler errors into the public DISCORD_WEBHOOK_URL announcement channel.
  // Only send to a dedicated private DISCORD_ALERT_WEBHOOK_URL if explicitly configured.
  const webhookUrl = process.env.DISCORD_ALERT_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;

  const header = isPartialWarning
    ? "⚠️ **CRAWLER PARTIAL WARNING** ⚠️\nCompleted run, but some items failed:"
    : "🚨 **CRAWLER ALERT** 🚨\nExecution encountered an unexpected failure:";

  const truncated =
    errorMessage.length > 1750
      ? `${errorMessage.slice(0, 1750)}\n... (truncated)`
      : errorMessage;

  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `${header}\n\`\`\`${truncated}\`\`\``,
      }),
    });
  } catch (err) {
    console.error(" ⚠️ Failed to send Discord alert:", err);
  }
}

function appendGitHubStepSummary(markdown: string): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    fs.appendFileSync(summaryPath, `${markdown}\n`, "utf8");
  } catch (err) {
    console.warn(" ⚠️ Failed to write GITHUB_STEP_SUMMARY:", formatError(err));
  }
}

function parseCheckpointStore(raw: unknown): CrawlerCheckpointStore {
  const nowMs = Date.now();
  const pendingByScope: Record<string, ScopeCheckpoint> = {};

  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const rawMap = obj.pendingByScope;
    if (rawMap && typeof rawMap === "object") {
      for (const [scope, entry] of Object.entries(
        rawMap as Record<string, unknown>,
      )) {
        if (!entry || typeof entry !== "object") continue;
        const cp = entry as Record<string, unknown>;
        const updatedAt =
          typeof cp.updatedAt === "string" ? cp.updatedAt : "";
        const updatedMs = new Date(updatedAt).getTime();
        if (isNaN(updatedMs) || nowMs - updatedMs > CHECKPOINT_TTL_MS) {
          continue; // Expired (>20h old)
        }
        const remainingHandles = Array.isArray(cp.remainingHandles)
          ? cp.remainingHandles
              .filter((h): h is string => typeof h === "string" && h.length > 0)
              .map((h) => normalizeHandle(h))
          : [];
        if (remainingHandles.length === 0) continue;

        const completedHandles = Array.isArray(cp.completedHandles)
          ? cp.completedHandles
              .filter((h): h is string => typeof h === "string" && h.length > 0)
              .map((h) => normalizeHandle(h))
          : [];
        const stoppedHandle =
          typeof cp.stoppedHandle === "string"
            ? normalizeHandle(cp.stoppedHandle)
            : remainingHandles[0];

        pendingByScope[scope] = {
          scope,
          stoppedHandle,
          completedHandles,
          remainingHandles,
          updatedAt,
        };
      }
    }
  }

  return { pendingByScope };
}

async function loadCheckpointStore(): Promise<CrawlerCheckpointStore> {
  try {
    const setting = await prisma.siteSetting.findUnique({
      where: { key: CHECKPOINT_SETTING_KEY },
    });
    return parseCheckpointStore(setting?.value);
  } catch (err) {
    console.warn(
      "⚠️ Failed to load crawler checkpoint from DB (continuing without checkpoint):",
      formatError(err),
    );
    return { pendingByScope: {} };
  }
}

async function saveScopeCheckpoint(checkpoint: ScopeCheckpoint): Promise<void> {
  try {
    const store = await loadCheckpointStore();
    store.pendingByScope[checkpoint.scope] = checkpoint;
    await prisma.siteSetting.upsert({
      where: { key: CHECKPOINT_SETTING_KEY },
      update: {
        value: JSON.parse(JSON.stringify(store)),
        updatedBy: "crawler",
      },
      create: {
        key: CHECKPOINT_SETTING_KEY,
        value: JSON.parse(JSON.stringify(store)),
        updatedBy: "crawler",
      },
    });
    console.log(
      `💾 Saved resume checkpoint for [${checkpoint.scope}]: stopped at @${checkpoint.stoppedHandle} (${checkpoint.remainingHandles.length} remaining).`,
    );
  } catch (err) {
    console.error("⚠️ Failed to save crawler checkpoint:", formatError(err));
  }
}

async function clearScopeCheckpoint(scope: string): Promise<void> {
  try {
    const store = await loadCheckpointStore();
    if (!store.pendingByScope[scope]) return;
    delete store.pendingByScope[scope];

    if (Object.keys(store.pendingByScope).length === 0) {
      await prisma.siteSetting
        .delete({ where: { key: CHECKPOINT_SETTING_KEY } })
        .catch(() => {});
    } else {
      await prisma.siteSetting.upsert({
        where: { key: CHECKPOINT_SETTING_KEY },
        update: {
          value: JSON.parse(JSON.stringify(store)),
          updatedBy: "crawler",
        },
        create: {
          key: CHECKPOINT_SETTING_KEY,
          value: JSON.parse(JSON.stringify(store)),
          updatedBy: "crawler",
        },
      });
    }
    console.log(`🧹 Cleared resume checkpoint for [${scope}].`);
  } catch (err) {
    console.warn("⚠️ Failed to clear crawler checkpoint:", formatError(err));
  }
}

async function clearAllCheckpoints(): Promise<void> {
  try {
    await prisma.siteSetting
      .delete({ where: { key: CHECKPOINT_SETTING_KEY } })
      .catch(() => {});
    console.log("🧹 Cleared all saved crawler checkpoints.");
  } catch (err) {
    console.warn("⚠️ Failed to clear all checkpoints:", formatError(err));
  }
}

function sliceTranslatorsByBatch(
  all: TranslatorTarget[],
  batchIndex: number,
  totalBatches: number,
): TranslatorTarget[] {
  const base = Math.floor(all.length / totalBatches);
  const rem = all.length % totalBatches;
  const start = (batchIndex - 1) * base + Math.min(batchIndex - 1, rem);
  const size = base + (batchIndex <= rem ? 1 : 0);
  return all.slice(start, start + size);
}

function parseBatchSpec(
  raw?: string,
): { batchIndex: number; totalBatches: number } | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!m) return null;
  const batchIndex = parseInt(m[1], 10);
  const totalBatches = parseInt(m[2], 10);
  if (
    isNaN(batchIndex) ||
    isNaN(totalBatches) ||
    totalBatches < 1 ||
    batchIndex < 1 ||
    batchIndex > totalBatches
  ) {
    return null;
  }
  return { batchIndex, totalBatches };
}

function parseRunOptions(): {
  singleHandle?: string;
  batchArg: string;
  startFrom?: string;
  resetCheckpoint: boolean;
} {
  let singleHandle = process.env.CRAWLER_TRANSLATOR?.trim() || undefined;
  let batchArg = process.env.CRAWLER_BATCH?.trim() || "auto";
  let startFrom = process.env.CRAWLER_START_FROM?.trim() || undefined;
  let resetCheckpoint = process.env.CRAWLER_RESET_CHECKPOINT === "true";

  for (const arg of process.argv.slice(2)) {
    if (arg === "--reset-checkpoint") {
      resetCheckpoint = true;
    } else if (arg.startsWith("--batch=")) {
      batchArg = arg.slice("--batch=".length).trim();
    } else if (arg.startsWith("--start-from=")) {
      startFrom = arg.slice("--start-from=".length).trim();
    } else if (!arg.startsWith("--") && !singleHandle) {
      singleHandle = arg.trim();
    }
  }

  return {
    singleHandle: singleHandle ? normalizeHandle(singleHandle) : undefined,
    batchArg: batchArg.toLowerCase(),
    startFrom: startFrom ? normalizeHandle(startFrom) : undefined,
    resetCheckpoint,
  };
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
  return hasExcludedLanguageKeyword(text);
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
  // Support /artworks/<id>, /users/<uid>/artworks/<id>, /i/<id>, and member_illust.php?illust_id=<id>
  // Guard with negative lookahead so truncated "...123..." URLs aren't captured partially
  const match = text.match(
    /(?:https?:\/\/)?(?:www\.)?pixiv\.net\/(?:en\/)?(?:(?:users\/\d+\/)?artworks\/(\d+)|i\/(\d+)|member_illust\.php\?[^\s]*illust_id=(\d+))(?!\d|\.\.\.|…)/i,
  );
  const illustId = match?.[1] || match?.[2] || match?.[3];
  if (illustId) {
    return `https://www.pixiv.net/artworks/${illustId}`;
  }
  return undefined;
}

function hasTruncatedPixivArtworkUrl(text: string): boolean {
  if (!text) return false;
  return (
    /pixiv\.net\/[^\s]*(?:\.\.\.|…)/i.test(text) ||
    /pixiv\.net\/(?:en\/)?(?:(?:users\/\d+\/)?artworks|i|member_illust)/i.test(
      text,
    )
  );
}

async function triggerSiteRevalidate(): Promise<void> {
  const siteBaseUrl = (
    process.env.NEXT_PUBLIC_SITE_URL || "https://www.uma-index.top"
  ).replace(/\/+$/, "");
  const secret = process.env.REVALIDATE_SECRET || "umazing_secret_2026";
  const url = `${siteBaseUrl}/api/revalidate?secret=${encodeURIComponent(secret)}`;

  try {
    const res = await fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      console.log(`🔄 Revalidated live website cache (${siteBaseUrl}).`);
    } else {
      const body = await res.text().catch(() => "");
      console.warn(
        `⚠️ Website revalidate returned HTTP ${res.status}: ${body.slice(0, 150)}`,
      );
    }
  } catch (err) {
    console.warn(
      `⚠️ Failed to trigger website cache revalidation (non-fatal):`,
      formatError(err),
    );
  }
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

async function checkSessionAndClickRetry(
  page: Page,
  contextLabel: string,
): Promise<boolean> {
  const actualUrl = page.url();
  if (
    actualUrl.includes("/i/flow/login") ||
    actualUrl.includes("/login") ||
    actualUrl.includes("/account/access")
  ) {
    console.error(
      `   ❌ [${contextLabel}] Session invalid or challenged (redirected to ${actualUrl}). Check TWITTER_AUTH_TOKEN / TWITTER_CT0!`,
    );
    return false;
  }

  const retryBtn = page
    .locator('button:has-text("Retry"), div[role="button"]:has-text("Retry")')
    .first();

  if (await retryBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
    console.log(`   🔄 [${contextLabel}] Detected "Retry" button, clicking...`);
    await retryBtn.click().catch(() => {});
    await sleep(3000);
  }

  return true;
}

function attachGraphQLErrorLogger(page: Page, contextLabel: string): void {
  page.on("response", (res) => {
    const u = res.url();
    if (!u.includes("/graphql/")) return;
    const status = res.status();
    if (status !== 200) {
      const op = u.split("/graphql/")[1]?.split("?")[0] || "unknown";
      console.warn(`   ⚠️ [${contextLabel}] GraphQL ${op} -> HTTP ${status}`);
    }
  });
}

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
  conversation_id_str?: string;
  in_reply_to_status_id_str?: string;
  in_reply_to_screen_name?: string;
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
    name?: string;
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
  quoted_status_result?: {
    result?: Record<string, unknown>;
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
    threadCandidates: new Map<string, ExtendedTweetData>(),
  };

  const parseGraphqlTweetNode = (
    node: TwitterTargetTweet,
  ): ExtendedTweetData | null => {
    const nodeId = node.rest_id || node.tweet?.rest_id;
    if (!nodeId) return null;

    const legacy = node.legacy || {};
    const userResult = node.core?.user_results?.result || {};
    const userLegacy = userResult.legacy || {};
    const noteTweet = node.note_tweet?.note_tweet_results?.result?.text;

    let fullText = noteTweet || legacy.full_text || "";
    if (legacy.entities?.urls?.length) {
      for (const u of legacy.entities.urls) {
        if (u.url && u.expanded_url) {
          fullText = fullText.replaceAll(u.url, u.expanded_url);
        }
      }
    }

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

    const resolvedHandle =
      userLegacy.screen_name || userResult.core?.screen_name;
    const resolvedName =
      userLegacy.name || userResult.core?.name || resolvedHandle;

    // Extract quoted tweet URL right from GraphQL
    let quotedTweetId: string | undefined;
    let quotedTweetUrl: string | undefined;
    const rawQuoted =
      node.quoted_status_result?.result || findQuotedRecursive(node);
    if (rawQuoted) {
      const qTarget = (rawQuoted.tweet || rawQuoted) as Record<string, unknown>;
      const qId =
        typeof qTarget.rest_id === "string" ? qTarget.rest_id : undefined;
      const qCore = qTarget.core as Record<string, unknown> | undefined;
      const qUserRes = (
        qCore?.user_results as Record<string, unknown> | undefined
      )?.result as Record<string, unknown> | undefined;
      const qLegacy = qUserRes?.legacy as Record<string, unknown> | undefined;
      const qAuthor = (qLegacy?.screen_name ||
        (qUserRes?.core as Record<string, unknown> | undefined)
          ?.screen_name) as string | undefined;
      if (
        qId &&
        qId !== nodeId &&
        (!resolvedHandle ||
          qAuthor?.toLowerCase() !== resolvedHandle.toLowerCase())
      ) {
        quotedTweetId = qId;
        quotedTweetUrl = `https://x.com/${qAuthor || "i"}/status/${qId}`;
      }
    }

    return {
      tweetId: nodeId,
      tweetUrl: `https://x.com/${resolvedHandle || "i"}/status/${nodeId}`,
      name: resolvedName || "Unknown",
      handle: resolvedHandle ? `@${resolvedHandle}` : "@unknown",
      postedAt: legacy.created_at || new Date().toISOString(),
      text: fullText,
      quotedTweetId,
      quotedTweetUrl,
      conversationId: legacy.conversation_id_str,
      inReplyToTweetId: legacy.in_reply_to_status_id_str,
      inReplyToHandle: legacy.in_reply_to_screen_name,
      photos,
      hasMedia: photos.length > 0,
    };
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

        const collectTweets = (obj: unknown): void => {
          if (!obj || typeof obj !== "object") return;
          const record = obj as Record<string, unknown>;

          if (
            typeof record.rest_id === "string" &&
            record.legacy &&
            typeof record.legacy === "object"
          ) {
            const parsed = parseGraphqlTweetNode(
              record as unknown as TwitterTargetTweet,
            );
            if (parsed) {
              if (parsed.tweetId === tweetId) {
                captured.graphqlTweetData = parsed;
              } else if (parsed.hasMedia) {
                captured.threadCandidates.set(parsed.tweetId, parsed);
              }
            }
          }

          for (const key of Object.keys(record)) {
            if (key === "quoted_status_result") continue;
            collectTweets(record[key]);
          }
        };

        collectTweets(json);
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

    // 🌟 Quét DOM: Khóa chặt vào article của tweetId này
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

      // 5. Trích sẵn quotedTweetUrl và parent article trên DOM nếu có
      let domQuotedUrl: string | undefined;
      let domQuotedId: string | undefined;
      const cleanSelfHandle = handle.replace(/^@/, "").toLowerCase();
      const quoteContainers = Array.from(
        art.querySelectorAll(
          '[data-testid="quoteTweet"], [data-testid="tweetQuote"], div[role="link"]',
        ),
      );
      for (const box of quoteContainers) {
        const qLinks = Array.from(box.querySelectorAll('a[href*="/status/"]'));
        for (const ql of qLinks) {
          const qHref = ql.getAttribute("href") || "";
          const qm = qHref.match(
            /(?:twitter\.com|x\.com)?\/([a-zA-Z0-9_]+)\/status\/(\d+)/i,
          );
          if (qm && qm[2] !== id && qm[1].toLowerCase() !== cleanSelfHandle) {
            domQuotedUrl = `https://x.com/${qm[1]}/status/${qm[2]}`;
            domQuotedId = qm[2];
            break;
          }
        }
        if (domQuotedUrl) break;
      }

      const currentIdx = allArticles.indexOf(art);
      let domInReplyToTweetId: string | undefined;
      let domInReplyToHandle: string | undefined;
      if (currentIdx > 0) {
        const parentArt = allArticles[currentIdx - 1];
        const pLink = parentArt?.querySelector('a[href*="/status/"]');
        const pHref = pLink?.getAttribute("href") || "";
        const pm = pHref.match(
          /(?:twitter\.com|x\.com)?\/([a-zA-Z0-9_]+)\/status\/(\d+)/i,
        );
        if (pm && pm[2] !== id) {
          domInReplyToHandle = pm[1];
          domInReplyToTweetId = pm[2];
        }
      }

      return {
        tweetId: id,
        tweetUrl: window.location.href,
        name,
        handle,
        postedAt,
        text,
        tCoLinks,
        quotedTweetId: domQuotedId,
        quotedTweetUrl: domQuotedUrl,
        inReplyToTweetId: domInReplyToTweetId,
        inReplyToHandle: domInReplyToHandle,
        hasMedia: photos.length > 0,
        photos,
      };
    }, tweetId);

    const gqlData = captured.graphqlTweetData;
    const cleanGqlHandle =
      gqlData?.handle && gqlData.handle !== "@unknown"
        ? gqlData.handle
        : undefined;
    const cleanGqlName =
      gqlData?.name && gqlData.name !== "Unknown" ? gqlData.name : undefined;

    const finalAuthorHandle = (
      cleanGqlHandle ||
      domData?.handle ||
      ""
    )
      .replace(/^@/, "")
      .toLowerCase();

    // Filter Top-Down self-reply children belonging to the exact same author & conversation
    const rootConvId = gqlData?.conversationId || tweetId;
    const selfReplyChildren = sortTweetIdsOldestFirst(
      Array.from(captured.threadCandidates.keys()),
    )
      .map((cid) => captured.threadCandidates.get(cid)!)
      .filter((child) => {
        const childAuthor = (child.handle || "")
          .replace(/^@/, "")
          .toLowerCase();
        if (!finalAuthorHandle || childAuthor !== finalAuthorHandle) {
          return false;
        }
        try {
          if (BigInt(child.tweetId) <= BigInt(tweetId)) return false;
        } catch {
          return false;
        }
        const sameConv =
          child.conversationId === rootConvId ||
          child.conversationId === tweetId ||
          child.inReplyToTweetId === tweetId;
        const replyToSelf =
          !child.inReplyToHandle ||
          child.inReplyToHandle.toLowerCase() === finalAuthorHandle;
        return sameConv && replyToSelf && Boolean(child.photos?.length);
      });

    // 🌟 ƯU TIÊN 1: Dữ liệu bóc tách từ GraphQL (chỉ lấy handle/name hợp lệ)
    if (gqlData && (gqlData.photos?.length || 0) > 0) {
      return {
        tweetId: gqlData.tweetId || tweetId,
        tweetUrl: gqlData.tweetUrl || tweetUrl,
        name: cleanGqlName || domData?.name || "Unknown",
        handle: cleanGqlHandle || domData?.handle || "@unknown",
        postedAt:
          gqlData.postedAt || domData?.postedAt || new Date().toISOString(),
        text: gqlData.text || domData?.text || "",
        quotedTweetId: gqlData.quotedTweetId || domData?.quotedTweetId,
        quotedTweetUrl: gqlData.quotedTweetUrl || domData?.quotedTweetUrl,
        conversationId: gqlData.conversationId,
        inReplyToTweetId: gqlData.inReplyToTweetId || domData?.inReplyToTweetId,
        inReplyToHandle: gqlData.inReplyToHandle || domData?.inReplyToHandle,
        hasMedia: true,
        photos: gqlData.photos || domData?.photos || [],
        selfReplyChildren,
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
      const gqlText = gqlData?.text || "";
      return {
        tweetId: domData.tweetId,
        tweetUrl: domData.tweetUrl,
        name:
          domData.name && domData.name !== "Unknown"
            ? domData.name
            : cleanGqlName || "Unknown",
        handle:
          domData.handle && domData.handle !== "@unknown"
            ? domData.handle
            : cleanGqlHandle || "@unknown",
        postedAt:
          domData.postedAt || gqlData?.postedAt || new Date().toISOString(),
        text: gqlText.length > domData.text.length ? gqlText : domData.text,
        quotedTweetId: gqlData?.quotedTweetId || domData.quotedTweetId,
        quotedTweetUrl: gqlData?.quotedTweetUrl || domData.quotedTweetUrl,
        conversationId: gqlData?.conversationId,
        inReplyToTweetId:
          gqlData?.inReplyToTweetId || domData.inReplyToTweetId,
        inReplyToHandle: gqlData?.inReplyToHandle || domData.inReplyToHandle,
        hasMedia: domData.hasMedia,
        photos: domData.photos,
        selfReplyChildren,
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
// 🌟 FALLBACK: QUÉT THẲNG TRANG PROFILE KHI X SEARCH TRẢ VỀ 0 BÀI
// =========================================================================
async function discoverProfileTweetIds(
  context: BrowserContext,
  target: TranslatorTarget,
): Promise<{ ids: string[]; sessionInvalid: boolean }> {
  const page = await context.newPage();
  const discoveredIds = new Set<string>();
  const seenProfileIds = new Set<string>();
  const cleanHandle = target.handle.replace(/^@/, "");
  const profileUrl = `https://x.com/${cleanHandle}`;
  let sessionInvalid = false;

  console.log(`   👤 [@${cleanHandle}] Fallback profile URL: ${profileUrl}`);
  attachGraphQLErrorLogger(page, `@${cleanHandle} profile`);

  try {
    await page.goto(profileUrl, {
      waitUntil: "domcontentloaded",
      timeout: 35000,
    });

    await sleep(3000);

    const sessionOk = await checkSessionAndClickRetry(
      page,
      `@${cleanHandle} profile`,
    );
    if (!sessionOk) {
      sessionInvalid = true;
      return { ids: [], sessionInvalid };
    }

    // Vượt cổng cảnh báo profile nhạy cảm (nếu có)
    const profileGateSelectors = [
      'button:has-text("Yes, view profile")',
      'div[role="button"]:has-text("Yes, view profile")',
      '[data-testid="empty_state_button_text"]',
    ];
    for (const sel of profileGateSelectors) {
      const btn = page.locator(sel).first();
      if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
        await btn.click({ force: true }).catch(() => {});
        await sleep(2000);
      }
    }

    const tweetFound = await page
      .waitForSelector('article[data-testid="tweet"]', { timeout: 15000 })
      .then(() => true)
      .catch(() => false);

    if (!tweetFound) {
      console.log(
        `   ⚠️ [@${cleanHandle}] No tweets rendered on profile fallback.`,
      );
      return { ids: [], sessionInvalid };
    }

    let emptyScrollCount = 0;
    let olderNonPinnedCount = 0;

    for (let scroll = 1; scroll <= 8; scroll++) {
      const tweetsOnPage = await page.evaluate((targetHandle) => {
        const articles = Array.from(
          document.querySelectorAll('article[data-testid="tweet"]'),
        );
        const results: {
          id: string;
          datetime?: string;
          text: string;
          isPinned: boolean;
          hasShowMore: boolean;
        }[] = [];

        articles.forEach((art) => {
          const socialContextText = (
            art.querySelector('[data-testid="socialContext"]')?.textContent ||
            ""
          ).toLowerCase();

          if (
            socialContextText.includes("repost") ||
            socialContextText.includes("retweet") ||
            socialContextText.includes("đăng lại")
          ) {
            return;
          }

          const isPinned =
            socialContextText.includes("pinned") ||
            socialContextText.includes("đã ghim");

          const timeEl = art.querySelector("time");
          const link =
            timeEl?.closest('a[href*="/status/"]') ||
            art.querySelector('a[href*="/status/"]');
          const textEl = art.querySelector('[data-testid="tweetText"]');
          const hasShowMore = Boolean(
            art.querySelector('[data-testid="tweet-text-show-more-link"]'),
          );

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
                isPinned,
                hasShowMore,
              });
            }
          }
        });
        return results;
      }, cleanHandle);

      const prevSeenSize = seenProfileIds.size;

      for (const item of tweetsOnPage) {
        if (seenProfileIds.has(item.id)) continue;
        seenProfileIds.add(item.id);

        const tweetTimeMs = parseValidDate(item.datetime, item.id).getTime();
        if (tweetTimeMs < SINCE_CUTOFF_MS) {
          if (!item.isPinned) {
            olderNonPinnedCount++;
          }
          continue;
        }

        const textLower = item.text.toLowerCase();
        const matchesKeyword =
          item.hasShowMore ||
          !target.requireKeywordMatch ||
          target.keywords.length === 0 ||
          target.keywords.some((kw) => textLower.includes(kw.toLowerCase()));

        if (matchesKeyword) {
          discoveredIds.add(item.id);
        }
      }

      if (olderNonPinnedCount >= 3) {
        break;
      }

      if (seenProfileIds.size === prevSeenSize) {
        emptyScrollCount++;
        if (emptyScrollCount >= 3) break;
      } else {
        emptyScrollCount = 0;
      }

      await page.mouse.wheel(0, 1800);
      await sleep(1800);
    }

    console.log(
      `   👤 [@${cleanHandle}] Profile fallback found ${discoveredIds.size} tweet(s) since ${SINCE_DATE}.`,
    );
  } catch (err) {
    console.error(
      `   ⚠️ Failed loading profile fallback for @${cleanHandle}:`,
      err,
    );
  } finally {
    await page.close().catch(() => {});
  }

  return { ids: Array.from(discoveredIds), sessionInvalid };
}

async function discoverLatestTweetIds(
  context: BrowserContext,
  target: TranslatorTarget,
): Promise<{ ids: string[]; sessionInvalid: boolean }> {
  const page = await context.newPage();
  const discoveredIds = new Set<string>();
  const cleanHandle = target.handle.replace(/^@/, "");
  let sessionInvalid = false;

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

  const query = `(from:${cleanHandle})${keywordQuery} since:${CURRENT_QUARTER_WINDOW.since} until:${CURRENT_QUARTER_WINDOW.until}`;
  const searchUrl = `https://x.com/search?q=${encodeURIComponent(query)}&f=live`;

  console.log(
    `\n📅 [@${cleanHandle}] Timeline search window: [${CURRENT_QUARTER_WINDOW.since} -> ${CURRENT_QUARTER_WINDOW.until}]`,
  );
  attachGraphQLErrorLogger(page, `@${cleanHandle} search`);

  try {
    await page.goto(searchUrl, {
      waitUntil: "domcontentloaded",
      timeout: 35000,
    });

    await sleep(3000);

    const sessionOk = await checkSessionAndClickRetry(
      page,
      `@${cleanHandle} search`,
    );
    if (!sessionOk) {
      sessionInvalid = true;
      return { ids: [], sessionInvalid };
    }

    const tweetFound = await page
      .waitForSelector('article[data-testid="tweet"]', { timeout: 15000 })
      .then(() => true)
      .catch(() => false);

    if (!tweetFound) {
      console.log(
        `   ⚠️ No tweets found in search window for @${cleanHandle}.`,
      );
    } else {
      let emptyScrollCount = 0;

      for (let scroll = 1; scroll <= 10; scroll++) {
        const tweetsOnPage = await page.evaluate((targetHandle) => {
          const articles = Array.from(
            document.querySelectorAll('article[data-testid="tweet"]'),
          );
          const results: {
            id: string;
            datetime?: string;
            text: string;
            hasShowMore: boolean;
          }[] = [];

          articles.forEach((art) => {
            const socialContextText = (
              art.querySelector('[data-testid="socialContext"]')?.textContent ||
              ""
            ).toLowerCase();
            if (
              socialContextText.includes("repost") ||
              socialContextText.includes("retweet") ||
              socialContextText.includes("đăng lại")
            ) {
              return;
            }

            const timeEl = art.querySelector("time");
            const link =
              timeEl?.closest('a[href*="/status/"]') ||
              art.querySelector('a[href*="/status/"]');
            const textEl = art.querySelector('[data-testid="tweetText"]');
            const hasShowMore = Boolean(
              art.querySelector('[data-testid="tweet-text-show-more-link"]'),
            );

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
                  hasShowMore,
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
            item.hasShowMore ||
            !target.requireKeywordMatch ||
            target.keywords.length === 0 ||
            target.keywords.some((kw) => textLower.includes(kw.toLowerCase()));

          if (matchesKeyword) {
            discoveredIds.add(item.id);
          }
        }

        const newlyFound = discoveredIds.size - prevSize;
        if (newlyFound === 0) {
          emptyScrollCount++;
          if (emptyScrollCount >= 3) break;
        } else {
          emptyScrollCount = 0;
        }

        await page.mouse.wheel(0, 1500);
        await sleep(1800);
      }
    }
  } catch (err) {
    console.error(
      `   ⚠️ Failed loading search timeline for @${cleanHandle}:`,
      err,
    );
  } finally {
    await page.close().catch(() => {});
  }

  // 🌟 Fallback sang trang profile chỉ chạy khi ENABLE_PROFILE_FALLBACK=true
  if (!sessionInvalid && discoveredIds.size === 0) {
    if (ENABLE_PROFILE_FALLBACK) {
      console.log(
        `   🔄 [@${cleanHandle}] Search returned 0 tweets. Falling back to direct profile timeline...`,
      );
      return discoverProfileTweetIds(context, target);
    }
    console.log(
      `   ⏭️ [@${cleanHandle}] Search returned 0 tweets (profile fallback disabled).`,
    );
  }

  return { ids: Array.from(discoveredIds), sessionInvalid };
}

async function processTranslatorLatest(
  context: BrowserContext,
  target: TranslatorTarget,
  errorLog: string[],
): Promise<{ posts: ScrapedResult[]; sessionInvalid: boolean }> {
  const cleanHandle = target.handle.replace(/^@/, "");
  const translatorHandleWithAt = `@${cleanHandle}`;

  const displayName = target.name || cleanHandle;
  console.log(`\n-------------------------------------------------------`);
  console.log(
    `🔍 Checking latest posts: ${displayName} (${translatorHandleWithAt})`,
  );

  const newScrapedPosts: ScrapedResult[] = [];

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

  const discovery = await discoverLatestTweetIds(context, target);
  if (discovery.sessionInvalid) {
    return { posts: newScrapedPosts, sessionInvalid: true };
  }

  const tweetIdList = sortTweetIdsOldestFirst(discovery.ids);
  console.log(`   👉 Discovered ${tweetIdList.length} tweet IDs in window.`);

  if (tweetIdList.length === 0) {
    console.log(`   📊 Summary: Saved 0 | Existing/Skipped 0 | Failed 0`);
    return { posts: newScrapedPosts, sessionInvalid: false };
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

  const queuedIds = new Set(tweetIdList);
  const preCapturedChildren = new Map<string, ExtendedTweetData>();
  const verifiedThreadChildren = new Set<string>();
  const backFetchedParents = new Set<string>();

  let skippedCount = 0;
  let failedCount = 0;
  let hasSyncedTranslatorName = false;

  for (let idx = 0; idx < tweetIdList.length; idx++) {
    const tId = tweetIdList[idx];
    const isVerifiedChild = verifiedThreadChildren.has(tId);
    const isBackFetchedParent = backFetchedParents.has(tId);

    if (existingTweetIds.has(tId)) {
      console.log(
        `   ⏭️ [${idx + 1}/${tweetIdList.length}] ID ${tId} already exists in DB, skipping...`,
      );
      skippedCount++;
      continue;
    }

    if (isVerifiedChild) {
      const existingChild = await prisma.translatedPost.findUnique({
        where: { tweetId: tId },
        select: { id: true, mediaUrls: true, parentPostId: true },
      });
      if (
        existingChild &&
        existingChild.mediaUrls.length > 0 &&
        existingChild.parentPostId
      ) {
        existingTweetIds.add(tId);
        skippedCount++;
        continue;
      }
    }

    try {
      const transTweetUrl = `https://x.com/${cleanHandle}/status/${tId}`;

      let transData: ExtendedTweetData | null =
        preCapturedChildren.get(tId) ||
        (await scrapeTweetMetadata(transTweetUrl, false));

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

        if (
          !isVerifiedChild &&
          !isBackFetchedParent &&
          !matchesTranslationKeywords(transData.text || "", target)
        ) {
          skippedCount++;
          continue;
        }
      }

      let usedBrowserForTrans = Boolean(preCapturedChildren.has(tId));

      if (!transData || !transData.photos?.length) {
        console.log(
          `   🔞 [NSFW Detected] ID ${tId}: Unlocking content via browser...`,
        );
        transData = await scrapeNSFWWithBrowser(context, transTweetUrl);
        usedBrowserForTrans = true;

        if (!transData) {
          skippedCount++;
          continue;
        }

        if (
          isExcludedLanguage(transData.text || "") ||
          (!isVerifiedChild &&
            !isBackFetchedParent &&
            !matchesTranslationKeywords(transData.text || "", target))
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

      if (
        authorHandle &&
        authorHandle !== "unknown" &&
        authorHandle !== cleanHandle.toLowerCase()
      ) {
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
          try {
            await prisma.creator.update({
              where: { id: translator.id },
              data: { name: cleanName },
            });
            console.log(
              `   🔄 Synced new X display name: "${translator.name}" ➔ "${cleanName}"`,
            );
            translator.name = cleanName;
          } catch (syncErr) {
            console.warn(
              `   ⚠️ Failed to sync display name for @${cleanHandle}:`,
              formatError(syncErr),
            );
          }
        }
        hasSyncedTranslatorName = true;
      }

      transData.text = await expandTcoLinksInText(transData.text || "");

      // 🌟 RESOLVE THREAD PARENT (BOTTOM-UP)
      let threadRes = await resolveTranslatedThreadParent(prisma, {
        tweetId: transData.tweetId,
        translatorId: translator.id,
        translatorHandle: translatorHandleWithAt,
        conversationId: transData.conversationId,
        inReplyToTweetId: transData.inReplyToTweetId,
        inReplyToHandle: transData.inReplyToHandle,
        text: transData.text,
      });

      // If parent tweet was posted before the 3-day window and isn't in DB yet, try pulling it once
      if (
        threadRes.isChildPart &&
        !threadRes.rootPostId &&
        threadRes.missingParentTweetId &&
        !queuedIds.has(threadRes.missingParentTweetId) &&
        !backFetchedParents.has(threadRes.missingParentTweetId)
      ) {
        const missingId = threadRes.missingParentTweetId;
        backFetchedParents.add(missingId);
        console.log(
          `   🧵 [Thread Back-Fetch] ID ${tId} replies to older parent ${missingId}; pulling parent first...`,
        );
        try {
          await scrapeSinglePost({
            inputUrl: `https://x.com/${cleanHandle}/status/${missingId}`,
            targetLanguage: target.language,
          });
          threadRes = await resolveTranslatedThreadParent(prisma, {
            tweetId: transData.tweetId,
            translatorId: translator.id,
            translatorHandle: translatorHandleWithAt,
            conversationId: transData.conversationId,
            inReplyToTweetId: transData.inReplyToTweetId,
            inReplyToHandle: transData.inReplyToHandle,
            text: transData.text,
          });
        } catch (parentErr) {
          const errMsg = formatError(parentErr);
          const isPolicyBlocked =
            errMsg.includes("[Blacklist") || errMsg.includes("[Blocked Language");

          if (isPolicyBlocked) {
            console.log(
              `   ⛔ [Thread Back-Fetch] Parent ${missingId} was rejected by policy (${errMsg}). Skipping child ${tId}...`,
            );
            skippedCount++;
            continue;
          }

          // Public API often fails on NSFW/Sensitive tweets — queue parent right BEFORE this child
          // so our logged-in Playwright browser scrapes Part 1 first, then re-processes this child!
          console.warn(
            `   ⚠️ API back-fetch failed for parent ${missingId} (${errMsg}); queuing for logged-in browser scrape ahead of ${tId}...`,
          );
          queuedIds.add(missingId);
          tweetIdList.splice(idx, 0, missingId);
          idx--;
          continue;
        }
      }

      // --- TÌM LINK BÀI GỐC CỦA ARTIST (ƯU TIÊN PIXIV NẾU CÓ) ---
      let originalPixivUrl: string | undefined = extractOriginalPixivUrl(
        transData.text || "",
      );

      if (
        !usedBrowserForTrans &&
        !originalPixivUrl &&
        hasTruncatedPixivArtworkUrl(transData.text || "")
      ) {
        console.log(
          `   🔍 ID ${tId}: Phát hiện link Pixiv bị rút gọn (...), đang mở trình duyệt lấy full URL...`,
        );
        const fullBrowserData = await scrapeNSFWWithBrowser(
          context,
          transTweetUrl,
        );
        usedBrowserForTrans = true;
        if (fullBrowserData) {
          if (fullBrowserData.selfReplyChildren?.length) {
            transData.selfReplyChildren = fullBrowserData.selfReplyChildren;
          }
          if (fullBrowserData.quotedTweetUrl && !transData.quotedTweetUrl) {
            transData.quotedTweetUrl = fullBrowserData.quotedTweetUrl;
          }
          if (
            fullBrowserData.inReplyToTweetId &&
            !transData.inReplyToTweetId
          ) {
            transData.inReplyToTweetId = fullBrowserData.inReplyToTweetId;
            transData.inReplyToHandle = fullBrowserData.inReplyToHandle;
          }
          if (fullBrowserData.text) {
            transData.text = await expandTcoLinksInText(fullBrowserData.text);
            originalPixivUrl = extractOriginalPixivUrl(transData.text);
          }
        }
      }

      let originalTweetUrl: string | undefined = transData.quotedTweetUrl;

      if (!originalPixivUrl) {
        if (!originalTweetUrl) {
          originalTweetUrl = extractOriginalTweetUrl(
            transData.text || "",
            tId,
            target.handle,
          );
        }

        // Direct reply-to-artist detection: translator replied directly under the original artist's tweet
        if (
          !originalTweetUrl &&
          transData.inReplyToTweetId &&
          transData.inReplyToTweetId !== tId &&
          transData.inReplyToHandle &&
          normalizeHandle(transData.inReplyToHandle) !==
            cleanHandle.toLowerCase()
        ) {
          const replyAuthor = transData.inReplyToHandle.replace(/^@/, "");
          originalTweetUrl = `https://x.com/${replyAuthor}/status/${transData.inReplyToTweetId}`;
        }

        // Skip extra browser quote lookup if we already inspected this exact tweet in Playwright,
        // or if this is a thread child part that can inherit Part 1's source
        if (
          !originalTweetUrl &&
          !usedBrowserForTrans &&
          !(threadRes.isChildPart && threadRes.inheritedOriginalPostId)
        ) {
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

        if (originalTweetUrl) {
          const urlHandleMatch = originalTweetUrl.match(
            /(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]+)\/status/i,
          );
          const urlHandle = urlHandleMatch
            ? urlHandleMatch[1].toLowerCase()
            : "";

          if (
            urlHandle &&
            urlHandle !== "i" &&
            isArtistBlacklisted(urlHandle)
          ) {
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
                postedAt: parseValidDate(pixivData.postedAt),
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
          await safeAutoTagPost(prisma, originalPost.id, combinedText);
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
          await safeAutoTagPost(prisma, originalPostId, transData.text || "");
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
                conversationId: origData.conversationId || null,
                inReplyToTweetId: origData.inReplyToTweetId || null,
                quotedTweetId: origData.quotedTweetId || null,
              },
            });
          } else {
            const origUpdates: Record<string, unknown> = {};
            if (newOrigPhotos.length > originalPost.mediaUrls.length) {
              origUpdates.mediaUrls = newOrigPhotos;
              origUpdates.mediaCount = newOrigPhotos.length;
            }
            if (origData.conversationId && !originalPost.conversationId) {
              origUpdates.conversationId = origData.conversationId;
            }
            if (origData.inReplyToTweetId && !originalPost.inReplyToTweetId) {
              origUpdates.inReplyToTweetId = origData.inReplyToTweetId;
            }
            if (origData.quotedTweetId && !originalPost.quotedTweetId) {
              origUpdates.quotedTweetId = origData.quotedTweetId;
            }
            if (Object.keys(origUpdates).length > 0) {
              originalPost = await prisma.originalPost.update({
                where: { id: originalPost.id },
                data: origUpdates,
              });
            }
          }

          originalPostId = originalPost.id;
          const combinedText = `${transData.text || ""} ${origData.text || ""}`;
          await safeAutoTagPost(prisma, originalPost.id, combinedText);
        } else {
          if (containsBlacklistedArtist(originalTweetUrl)) {
            console.log(
              `   ⛔ [Blacklist - Fallback] Original tweet link matched blacklist on failed scrape. Skipping...`,
            );
            skippedCount++;
            continue;
          }

          originalPostId = await handleUnknownOriginalPost(prisma, transData);
          await safeAutoTagPost(prisma, originalPostId, transData.text || "");
        }
      }

      // ==============================================================
      // TRƯỜNG HỢP 3: KẾ THỪA BÀI GỐC TỪ PART 1 CỦA THREAD (NẾU LÀ SELF-REPLY)
      // ==============================================================
      else if (threadRes.isChildPart && threadRes.inheritedOriginalPostId) {
        originalPostId = threadRes.inheritedOriginalPostId;
        const rootOrig = await prisma.originalPost.findUnique({
          where: { id: originalPostId },
          include: { artist: true },
        });
        if (rootOrig) {
          fallbackArtistName = rootOrig.artist.name;
        }
        await safeAutoTagPost(prisma, originalPostId, transData.text || "");
      }

      // ==============================================================
      // TRƯỜNG HỢP 4: KHÔNG TÌM THẤY BẤT KỲ LINK GỐC NÀO
      // ==============================================================
      else {
        console.log(
          `   ⚠️ [${idx + 1}/${tweetIdList.length}] ID ${tId}: Not a quote tweet and no Pixiv source. Fallback to Unknown Artist.`,
        );
        originalPostId = await handleUnknownOriginalPost(prisma, transData);
        await safeAutoTagPost(prisma, originalPostId, transData.text || "");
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

      existingTweetIds.add(transData.tweetId);

      // 🌟 AUTO-SERIES DETECTION (Only on root posts, never on child thread parts)
      if (!threadRes.rootPostId) {
        await autoAssignSeriesForPost(prisma, {
          originalPostId,
          pixivSeriesNav,
        }).catch((seriesErr) =>
          console.warn(
            `   ⚠️ [AutoSeries Warning] Failed on post ${originalPostId}:`,
            formatError(seriesErr),
          ),
        );
      }

      // 🌟 TOP-DOWN THREAD DISCOVERY: Nếu bài gốc có 4 ảnh hoặc ký hiệu (1/N), kiểm tra TweetDetail để gom luôn Part 2, 3 (dù không có hashtag)
      if (
        !threadRes.rootPostId &&
        shouldCheckTopDownSelfReplies(
          transData.text,
          transData.photos?.length || 0,
        )
      ) {
        let children = transData.selfReplyChildren;
        if (!children && !usedBrowserForTrans) {
          const detailData = await scrapeNSFWWithBrowser(
            context,
            transTweetUrl,
          );
          children = detailData?.selfReplyChildren;
        }

        if (children && children.length > 0) {
          const newlyQueued: string[] = [];
          for (const child of children) {
            if (
              !queuedIds.has(child.tweetId) &&
              !existingTweetIds.has(child.tweetId)
            ) {
              queuedIds.add(child.tweetId);
              preCapturedChildren.set(child.tweetId, child);
              verifiedThreadChildren.add(child.tweetId);
              newlyQueued.push(child.tweetId);
            }
          }

          if (newlyQueued.length > 0) {
            const orderedNew = sortTweetIdsOldestFirst(newlyQueued);
            tweetIdList.splice(idx + 1, 0, ...orderedNew);
            console.log(
              `   🧵 [Thread Top-Down] Queued ${orderedNew.length} self-reply continuation part(s) for ${tId}: [${orderedNew.join(", ")}]`,
            );
          }
        }
      }

      newScrapedPosts.push({
        originalPostId,
        artistName: fallbackArtistName,
        translatorHandle: cleanHandle,
        tweetId: transData.tweetId,
        rootTweetId: threadRes.rootTweetId || transData.tweetId,
        partNumber: threadRes.rootPostId ? threadRes.partNumber : 1,
        imageCount: transData.photos?.length || 0,
        tweetUrl: transData.tweetUrl,
        imageUrl: transData.photos?.[0],
      });

      const isUnknown = fallbackArtistName === "Unknown Artist";
      const artistDisplay = isUnknown
        ? "❓ Unknown Artist"
        : fallbackArtistName;
      const sourceStatus = isUnknown ? " [No Quote/Fallback]" : "";
      const threadBadge = threadRes.rootPostId
        ? ` [🧵 Part ${threadRes.partNumber} of ${threadRes.rootTweetId}]`
        : "";

      console.log(
        `   ✅ [New] ${artistDisplay} ➔ @${cleanHandle} (${tId}) [${transData.photos?.length || 0} images]${threadBadge}${sourceStatus}`,
      );
    } catch (tweetErr) {
      failedCount++;
      const msg = `@${cleanHandle} tweet ${tId}: ${formatError(tweetErr)}`;
      errorLog.push(msg);
      console.error(
        `   ❌ [${idx + 1}/${tweetIdList.length}] Error processing ID ${tId} (skipping to next):`,
        tweetErr,
      );
    }

    await sleep(200);
  }

  console.log(
    `   📊 Summary: Saved ${newScrapedPosts.length} | Existing/Skipped ${skippedCount} | Failed ${failedCount}`,
  );

  return { posts: newScrapedPosts, sessionInvalid: false };
}

const isHeadless = process.env.HEADLESS !== "false";

async function launchRealBrowser(): Promise<Browser> {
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
      // Thử channel kế tiếp
    }
  }

  console.log(`🌐 Launched default bundled Chromium (headless=${isHeadless})`);
  return chromium.launch({ headless: isHeadless, args: launchArgs });
}

async function runQuickUpdate() {
  await loadBlacklistFromDB();

  const authToken = process.env.TWITTER_AUTH_TOKEN?.trim();
  const ct0 = process.env.TWITTER_CT0?.trim();

  const runOptions = parseRunOptions();

  console.log("🔍 Environment Check:");
  console.log(
    " - DATABASE_URL:",
    process.env.DATABASE_URL ? "Loaded" : "MISSING",
  );
  console.log(" - TWITTER_AUTH_TOKEN:", authToken ? "Loaded" : "MISSING");
  console.log(" - TWITTER_CT0:", ct0 ? "Loaded" : "MISSING");
  console.log(
    " - DISCORD_WEBHOOK_URL:",
    process.env.DISCORD_WEBHOOK_URL ? "Loaded" : "MISSING",
  );
  console.log(
    " - ENABLE_PROFILE_FALLBACK:",
    ENABLE_PROFILE_FALLBACK ? "true" : "false (default)",
  );
  console.log(" - CRAWLER_BATCH:", runOptions.batchArg);

  if (runOptions.resetCheckpoint) {
    await clearAllCheckpoints();
  }

  let activeScope = "all";
  let useCheckpoint = true;
  let baseTargets: TranslatorTarget[] = TARGET_TRANSLATORS;
  let targetsToRun: TranslatorTarget[] = [];
  let priorCompletedHandles: string[] = [];
  let resumedFromHandle: string | undefined;

  if (runOptions.singleHandle) {
    useCheckpoint = false;
    activeScope = `single:${runOptions.singleHandle}`;
    targetsToRun = TARGET_TRANSLATORS.filter(
      (t) => normalizeHandle(t.handle) === runOptions.singleHandle,
    );
    if (targetsToRun.length === 0) {
      console.warn(
        `⚠️ No translator matched filter "@${runOptions.singleHandle}".`,
      );
      return;
    }
  } else {
    const checkpointStore = await loadCheckpointStore();
    const batchSpec = parseBatchSpec(runOptions.batchArg);

    if (batchSpec) {
      activeScope = `batch:${batchSpec.batchIndex}/${batchSpec.totalBatches}`;
      baseTargets = sliceTranslatorsByBatch(
        TARGET_TRANSLATORS,
        batchSpec.batchIndex,
        batchSpec.totalBatches,
      );
    } else if (
      runOptions.batchArg === "auto" ||
      runOptions.batchArg === "resume"
    ) {
      const pendingList = Object.values(checkpointStore.pendingByScope).sort(
        (a, b) =>
          new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime(),
      );
      if (pendingList.length > 0 && !runOptions.startFrom) {
        const chosen = pendingList[0];
        activeScope = chosen.scope;
        const chosenBatch = parseBatchSpec(chosen.scope.replace(/^batch:/, ""));
        baseTargets = chosenBatch
          ? sliceTranslatorsByBatch(
              TARGET_TRANSLATORS,
              chosenBatch.batchIndex,
              chosenBatch.totalBatches,
            )
          : TARGET_TRANSLATORS;
      } else {
        activeScope = "all";
        baseTargets = TARGET_TRANSLATORS;
      }
    } else {
      activeScope = "all";
      baseTargets = TARGET_TRANSLATORS;
    }

    if (runOptions.startFrom) {
      const startIdx = baseTargets.findIndex(
        (t) => normalizeHandle(t.handle) === runOptions.startFrom,
      );
      if (startIdx < 0) {
        console.warn(
          `⚠️ Start-from handle "@${runOptions.startFrom}" was not found in scope [${activeScope}].`,
        );
        return;
      }
      priorCompletedHandles = baseTargets
        .slice(0, startIdx)
        .map((t) => normalizeHandle(t.handle));
      targetsToRun = baseTargets.slice(startIdx);
      console.log(
        `⏩ Manual start-from @${runOptions.startFrom} in [${activeScope}]: running ${targetsToRun.length}/${baseTargets.length} translator(s).`,
      );
    } else {
      const savedCheckpoint = checkpointStore.pendingByScope[activeScope];
      if (savedCheckpoint && savedCheckpoint.remainingHandles.length > 0) {
        const remainingSet = new Set(savedCheckpoint.remainingHandles);
        const resumed = baseTargets.filter((t) =>
          remainingSet.has(normalizeHandle(t.handle)),
        );
        if (resumed.length > 0) {
          targetsToRun = resumed;
          priorCompletedHandles = savedCheckpoint.completedHandles;
          resumedFromHandle = savedCheckpoint.stoppedHandle;
          console.log(
            `🔁 Resuming [${activeScope}] from saved checkpoint (@${savedCheckpoint.stoppedHandle}): ${targetsToRun.length}/${baseTargets.length} remaining translator(s).`,
          );
        } else {
          targetsToRun = baseTargets;
        }
      } else {
        targetsToRun = baseTargets;
      }
    }
  }

  if (targetsToRun.length === 0) {
    console.warn(`⚠️ No translators selected for scope [${activeScope}].`);
    return;
  }

  const browser = await launchRealBrowser();

  let totalNewPosts: ScrapedResult[] = [];
  const errorLog: string[] = [];
  let sessionAborted = false;
  let abortedAtHandle: string | undefined;
  let remainingHandlesOnAbort: string[] = [];
  const completedHandles = new Set<string>(priorCompletedHandles);

  try {
    let customUserAgent: string | undefined;
    if (isHeadless) {
      const probePage = await browser.newPage();
      const rawUa = await probePage.evaluate(() => navigator.userAgent);
      await probePage.close();
      if (rawUa.includes("HeadlessChrome/")) {
        customUserAgent = rawUa.replace(/HeadlessChrome\//g, "Chrome/");
      }
    }

    const context = await browser.newContext({
      ...(customUserAgent ? { userAgent: customUserAgent } : {}),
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

    console.log(
      `🚀 Starting quick update [${activeScope}] across ${targetsToRun.length} translator(s)${resumedFromHandle ? ` (resumed from @${resumedFromHandle})` : ""}...`,
    );

    for (let i = 0; i < targetsToRun.length; i++) {
      const target = targetsToRun[i];
      const normalizedTarget = normalizeHandle(target.handle);

      if (isTranslatorBlacklisted(target.handle)) {
        console.log(
          `\n⛔ [Blacklist - Translator] Skipping @${normalizedTarget}...`,
        );
        completedHandles.add(normalizedTarget);
        continue;
      }

      try {
        const result = await processTranslatorLatest(
          context,
          target,
          errorLog,
        );
        totalNewPosts = totalNewPosts.concat(result.posts);

        if (result.sessionInvalid) {
          sessionAborted = true;
          abortedAtHandle = normalizedTarget;
          remainingHandlesOnAbort = targetsToRun
            .slice(i)
            .map((t) => normalizeHandle(t.handle));
          errorLog.push(
            `X session expired or challenged while checking @${normalizedTarget} (${activeScope}, ${remainingHandlesOnAbort.length} remaining). Please refresh TWITTER_AUTH_TOKEN and TWITTER_CT0!`,
          );
          console.error(
            `🚨 Aborting remaining ${remainingHandlesOnAbort.length} translator(s) in [${activeScope}] because X session is invalid or challenged.`,
          );
          break;
        }

        completedHandles.add(normalizedTarget);
      } catch (translatorErr) {
        const msg = `Translator @${normalizedTarget} failed: ${formatError(translatorErr)}`;
        errorLog.push(msg);
        console.error(`❌ ${msg}`, translatorErr);
      }

      if (i < targetsToRun.length - 1) {
        console.log(`⏳ Cooldown for 5 seconds before next translator...`);
        await sleep(5000);
      }
    }

    if (useCheckpoint) {
      if (sessionAborted && abortedAtHandle) {
        await saveScopeCheckpoint({
          scope: activeScope,
          stoppedHandle: abortedAtHandle,
          completedHandles: Array.from(completedHandles),
          remainingHandles: remainingHandlesOnAbort,
          updatedAt: new Date().toISOString(),
        });
      } else {
        await clearScopeCheckpoint(activeScope);
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }

  if (totalNewPosts.length > 0) {
    await triggerSiteRevalidate();
    await sendDiscordNotification(totalNewPosts);
  }

  if (errorLog.length > 0) {
    console.warn(
      `\n⚠️ Completed with ${errorLog.length} error(s):\n - ${errorLog.join("\n - ")}`,
    );
    await sendDiscordAlert(errorLog.join("\n"), true);
  }

  if (sessionAborted && abortedAtHandle) {
    const remainingPreview = remainingHandlesOnAbort
      .map((h) => `@${h}`)
      .join(", ");
    appendGitHubStepSummary(
      [
        `### ❌ X Session Challenged / Expired`,
        `- **Scope:** \`${activeScope}\``,
        `- **Stopped at:** \`@${abortedAtHandle}\``,
        `- **New posts saved before stopping:** **${totalNewPosts.length}**`,
        `- **Remaining translators (${remainingHandlesOnAbort.length}):** ${remainingPreview}`,
        ``,
        `#### 👉 How to resume`,
        `1. Verify your X session in your browser and update \`TWITTER_AUTH_TOKEN\` & \`TWITTER_CT0\` in **Repository Secrets**.`,
        `2. Click **Re-run failed jobs** (or **Run workflow** with \`batch = auto\`) — the crawler will automatically resume from \`@${abortedAtHandle}\`.`,
      ].join("\n"),
    );

    console.error(
      `::error title=X Session Challenged::Stopped at @${abortedAtHandle} in [${activeScope}] (${remainingHandlesOnAbort.length} remaining). Update TWITTER_AUTH_TOKEN & TWITTER_CT0 in GitHub Secrets, then click "Re-run failed jobs" or "Run workflow" (batch=auto) to resume.`,
    );
    // Exit non-zero so GitHub Actions automatically sends a failure email alert
    process.exitCode = 1;
    return;
  }

  appendGitHubStepSummary(
    [
      `### ✅ Auto Update Complete`,
      `- **Scope:** \`${activeScope}\``,
      `- **Translators checked:** ${targetsToRun.length}`,
      `- **New posts saved:** **${totalNewPosts.length}**`,
      `- **Non-fatal errors:** ${errorLog.length}`,
    ].join("\n"),
  );

  console.log(
    `\n🎉 UPDATE COMPLETE [${activeScope}]! Total new posts: ${totalNewPosts.length} | Partial errors: ${errorLog.length}`,
  );
}

runQuickUpdate()
  .catch(async (err) => {
    console.error("Update failed:", err);
    await sendDiscordAlert(formatError(err));
    process.exit(1);
  })
  .finally(async () => await prisma.$disconnect());
