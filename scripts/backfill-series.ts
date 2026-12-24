/**
 * scripts/backfill-series.ts
 *
 * Scans existing root OriginalPost records (parentPostId == null) grouped by Artist
 * to construct and link Series via:
 *   1. Pixiv official `seriesNavData` (when --probe-pixiv is enabled, default ON)
 *   2. Artist Self-Quote / Self-Reply Chains on X
 *   3. 3-Tier Title / Pattern + Character Tag Fuzzy Clustering (within same artistId)
 *
 * Respects Neon DB anti-patterns: cursor batches of 200, no large $transaction,
 * never overwrites moderator-verified (`isVerified: true`) series assignments.
 *
 * Usage:
 *   npx tsx scripts/backfill-series.ts --dry-run
 *   npx tsx scripts/backfill-series.ts --apply
 *   npx tsx scripts/backfill-series.ts --dry-run --no-pixiv
 */

import { PrismaClient } from "@prisma/client";
import * as dotenv from "dotenv";
import { scrapePixivMetadata, PixivSeriesNavData } from "../lib/scraper-pixiv";
import {
  canClusterStemItemsAsSeries,
  diceSimilarity,
  extractSeriesSignal,
  isValidSeriesChainLink,
  resolveOrderAndLabel,
  slugifySeriesTitle,
} from "../lib/series-detector";

dotenv.config();

const prisma = new PrismaClient();
const args = new Set(process.argv.slice(2));
const isApply = args.has("--apply");
const isDryRun = !isApply || args.has("--dry-run");
const skipPixiv = args.has("--no-pixiv");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface OrigRow {
  id: string;
  tweetId: string;
  tweetUrl: string;
  content: string | null;
  postedAt: Date;
  mediaUrls: string[];
  artistId: string;
  artistName: string;
  artistHandle: string;
  conversationId: string | null;
  inReplyToTweetId: string | null;
  quotedTweetId: string | null;
  seriesId: string | null;
  seriesIsVerified: boolean;
  tagIds: string[];
  firstTranslationText: string;
  coverUrl?: string;
}

interface ProposedSeriesCluster {
  sourceKey: string;
  slug: string;
  title: string;
  jpTitle: string | null;
  artistId: string;
  artistName: string;
  coverUrl: string | null;
  isVerified: boolean;
  method: "PIXIV" | "QUOTE_CHAIN" | "STEM_CLUSTER";
  chapters: {
    originalPostId: string;
    tweetId: string;
    order: number;
    label: string;
  }[];
}

async function runBackfillSeries() {
  console.log(
    `📚 Starting Hybrid Auto-Series Backfill [mode=${isDryRun ? "DRY-RUN" : "APPLY"}, probePixiv=${!skipPixiv}]`,
  );

  const allOrigPosts: OrigRow[] = [];
  let cursorId: string | undefined;
  const BATCH_SIZE = 200;

  while (true) {
    const batch = await prisma.originalPost.findMany({
      take: BATCH_SIZE,
      ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
      where: { parentPostId: null },
      orderBy: { id: "asc" },
      include: {
        artist: { select: { name: true, handle: true } },
        series: { select: { isVerified: true } },
        tags: { select: { tagId: true } },
        translations: {
          where: { parentPostId: null },
          orderBy: { postedAt: "asc" },
          take: 1,
          select: { content: true, mediaUrls: true },
        },
      },
    });

    if (batch.length === 0) break;

    for (const row of batch) {
      // Only consider OriginalPosts that have at least one root translation
      if (row.translations.length === 0) continue;

      allOrigPosts.push({
        id: row.id,
        tweetId: row.tweetId,
        tweetUrl: row.tweetUrl,
        content: row.content,
        postedAt: row.postedAt,
        mediaUrls: row.mediaUrls,
        artistId: row.artistId,
        artistName: row.artist.name,
        artistHandle: row.artist.handle,
        conversationId: row.conversationId,
        inReplyToTweetId: row.inReplyToTweetId,
        quotedTweetId: row.quotedTweetId,
        seriesId: row.seriesId,
        seriesIsVerified: Boolean(row.series?.isVerified),
        tagIds: row.tags.map((t) => t.tagId),
        firstTranslationText: row.translations[0]?.content || "",
        coverUrl:
          row.translations[0]?.mediaUrls?.[0] || row.mediaUrls?.[0] || undefined,
      });
    }

    cursorId = batch[batch.length - 1].id;
    if (batch.length < BATCH_SIZE) break;
  }

  console.log(
    `📦 Loaded ${allOrigPosts.length} root original comic post(s) from DB.`,
  );

  const clusters = new Map<string, ProposedSeriesCluster>();
  const assignedPostIds = new Set<string>();

  // Pre-exclude moderator-verified posts
  for (const p of allOrigPosts) {
    if (p.seriesId && p.seriesIsVerified) {
      assignedPostIds.add(p.id);
    }
  }

  // =========================================================================
  // PASS 1: PIXIV OFFICIAL `seriesNavData`
  // =========================================================================
  if (!skipPixiv) {
    const pixivPosts = allOrigPosts.filter(
      (p) => !assignedPostIds.has(p.id) && p.tweetId.startsWith("pixiv-"),
    );
    console.log(
      `🎨 Checking Pixiv seriesNavData across ${pixivPosts.length} Pixiv post(s)...`,
    );

    for (const p of pixivPosts) {
      const illustId = p.tweetId.replace(/^pixiv-/, "");
      const pixivUrl = `https://www.pixiv.net/artworks/${illustId}`;
      const meta = await scrapePixivMetadata(
        pixivUrl,
        process.env.PIXIV_PHPSESSID,
      );
      const nav: PixivSeriesNavData | null | undefined = meta?.seriesNavData;

      if (nav?.seriesId) {
        const sourceKey = `pixiv-series:${nav.seriesId}`;
        let cluster = clusters.get(sourceKey);
        if (!cluster) {
          cluster = {
            sourceKey,
            slug: slugifySeriesTitle(nav.title, `px${nav.seriesId}`),
            title: nav.title,
            jpTitle: nav.title,
            artistId: p.artistId,
            artistName: p.artistName,
            coverUrl: p.coverUrl || null,
            isVerified: true,
            method: "PIXIV",
            chapters: [],
          };
          clusters.set(sourceKey, cluster);
        }
        cluster.chapters.push({
          originalPostId: p.id,
          tweetId: p.tweetId,
          order: nav.order,
          label: `Ch. ${nav.order}`,
        });
        assignedPostIds.add(p.id);
      }
      await sleep(150);
    }
  }

  // Group remaining non-unknown posts by artistId
  const byArtist = new Map<string, OrigRow[]>();
  for (const p of allOrigPosts) {
    if (assignedPostIds.has(p.id)) continue;
    if (p.artistHandle === "@unknown" || p.tweetId.startsWith("unknown-")) {
      continue;
    }
    const list = byArtist.get(p.artistId) || [];
    list.push(p);
    byArtist.set(p.artistId, list);
  }

  // =========================================================================
  // PASS 2: ARTIST QUOTE / REPLY CHAINS & 3-TIER STEM/FUZZY CLUSTERING
  // =========================================================================
  for (const [artistId, posts] of byArtist) {
    if (posts.length < 2) continue;

    // Sort chronologically
    posts.sort((a, b) => a.postedAt.getTime() - b.postedAt.getTime());
    const byTweetId = new Map(posts.map((p) => [p.tweetId, p]));

    // 2A. Self-Quote / Self-Reply Chain within same artist (with Thread vs Series guardrail)
    const chainParent = new Map<string, string>(); // childOrigId -> rootOrigId
    for (const p of posts) {
      const parentTweet = p.quotedTweetId || p.inReplyToTweetId;
      if (!parentTweet || parentTweet === p.tweetId) continue;
      const target = byTweetId.get(parentTweet);
      if (!target) continue;

      const isQuote = Boolean(
        p.quotedTweetId && p.quotedTweetId === target.tweetId,
      );
      const sameConversation = Boolean(
        p.conversationId &&
          target.conversationId &&
          p.conversationId === target.conversationId,
      );
      const gapMinutes =
        Math.abs(p.postedAt.getTime() - target.postedAt.getTime()) / 60000;
      const childSig = extractSeriesSignal(p.content, p.firstTranslationText);
      const parentSig = extractSeriesSignal(
        target.content,
        target.firstTranslationText,
      );

      if (
        isValidSeriesChainLink({
          isQuote,
          sameConversation,
          gapMinutes,
          childSig,
          parentSig,
        })
      ) {
        const rootId = chainParent.get(target.id) || target.id;
        chainParent.set(p.id, rootId);
      }
    }

    const chainGroups = new Map<string, OrigRow[]>();
    for (const [childId, rootId] of chainParent) {
      const rootPost = posts.find((x) => x.id === rootId);
      const childPost = posts.find((x) => x.id === childId);
      if (!rootPost || !childPost) continue;
      const grp = chainGroups.get(rootId) || [rootPost];
      if (!grp.some((g) => g.id === childPost.id)) grp.push(childPost);
      chainGroups.set(rootId, grp);
    }

    for (const [, grp] of chainGroups) {
      if (grp.length < 2) continue;
      grp.sort((a, b) => a.postedAt.getTime() - b.postedAt.getTime());
      const rootPost = grp[0];
      const signals = grp.map((g) =>
        extractSeriesSignal(g.content, g.firstTranslationText),
      );
      const bestEn = signals.find((s) => s.enCandidate)?.enCandidate;
      const bestJp = signals.find((s) => s.jpCandidate)?.jpCandidate;
      const title = bestEn || bestJp || `${rootPost.artistName} Series`;
      const sourceKey = `chain:${artistId}:${rootPost.tweetId}`;

      clusters.set(sourceKey, {
        sourceKey,
        slug: slugifySeriesTitle(title, rootPost.tweetId.slice(-6)),
        title,
        jpTitle: bestJp || null,
        artistId,
        artistName: rootPost.artistName,
        coverUrl: rootPost.coverUrl || null,
        isVerified: false,
        method: "QUOTE_CHAIN",
        chapters: grp.map((g, idx) => {
          assignedPostIds.add(g.id);
          const resolved = resolveOrderAndLabel(signals[idx], idx + 1);
          return {
            originalPostId: g.id,
            tweetId: g.tweetId,
            order: resolved.order,
            label: resolved.label,
          };
        }),
      });
    }

    // 2B. Stem & Fuzzy Clustering on remaining posts of this artist
    const remaining = posts.filter((p) => !assignedPostIds.has(p.id));
    if (remaining.length < 2) continue;

    interface Bucket {
      stems: string[];
      tagIds: Set<string>;
      items: { post: OrigRow; sig: ReturnType<typeof extractSeriesSignal> }[];
    }
    const buckets: Bucket[] = [];

    for (const p of remaining) {
      const sig = extractSeriesSignal(p.content, p.firstTranslationText);
      if (!sig.primaryStem) continue;
      const pStems = [sig.primaryStem, sig.secondaryStem].filter(
        (s): s is string => Boolean(s),
      );

      let matchedBucket: Bucket | undefined;
      for (const b of buckets) {
        const exact = pStems.some((ps) => b.stems.includes(ps));
        const sharesChar =
          p.tagIds.length > 0 && p.tagIds.some((t) => b.tagIds.has(t));
        const fuzzy =
          !exact &&
          sharesChar &&
          pStems.some((ps) =>
            b.stems.some((bs) => diceSimilarity(ps, bs) >= 0.85),
          );
        if (exact || fuzzy) {
          matchedBucket = b;
          break;
        }
      }

      if (matchedBucket) {
        for (const ps of pStems) {
          if (!matchedBucket.stems.includes(ps)) matchedBucket.stems.push(ps);
        }
        for (const t of p.tagIds) matchedBucket.tagIds.add(t);
        matchedBucket.items.push({ post: p, sig });
      } else {
        buckets.push({
          stems: [...pStems],
          tagIds: new Set(p.tagIds),
          items: [{ post: p, sig }],
        });
      }
    }

    for (const b of buckets) {
      if (b.items.length < 2) continue;
      // Guardrail: explicit chapter order, bare trailing numbers (Title 1 / 2), or multi-day fraction series ((1/2) / (2/2))
      if (
        !canClusterStemItemsAsSeries(
          b.items.map((it) => ({
            postedAt: it.post.postedAt,
            conversationId: it.post.conversationId,
            sig: it.sig,
          })),
        )
      ) {
        continue;
      }

      b.items.sort(
        (a, c) => a.post.postedAt.getTime() - c.post.postedAt.getTime(),
      );
      const first = b.items[0];
      const bestEn = b.items.find((it) => it.sig.enCandidate)?.sig.enCandidate;
      const bestJp = b.items.find((it) => it.sig.jpCandidate)?.sig.jpCandidate;
      const title = bestEn || bestJp || b.stems[0];
      const sourceKey = `auto:${artistId}:${b.stems[0].slice(0, 80)}`;

      let runningOrder = 0;
      const chapters = b.items.map((it) => {
        assignedPostIds.add(it.post.id);
        const resolved = resolveOrderAndLabel(it.sig, runningOrder + 1);
        runningOrder = Math.max(runningOrder, resolved.order);
        return {
          originalPostId: it.post.id,
          tweetId: it.post.tweetId,
          order: resolved.order,
          label: resolved.label,
        };
      });

      clusters.set(sourceKey, {
        sourceKey,
        slug: slugifySeriesTitle(
          title,
          artistId.slice(-5) + first.post.tweetId.slice(-3),
        ),
        title,
        jpTitle: bestJp || null,
        artistId,
        artistName: first.post.artistName,
        coverUrl: first.post.coverUrl || null,
        isVerified: false,
        method: "STEM_CLUSTER",
        chapters,
      });
    }
  }

  const clusterList = Array.from(clusters.values());
  const totalChapters = clusterList.reduce(
    (sum, c) => sum + c.chapters.length,
    0,
  );

  console.log(
    `\n📊 Proposed Series: ${clusterList.length} series covering ${totalChapters} chapter(s)`,
  );
  for (const c of clusterList.slice(0, 35)) {
    console.log(
      ` - [${c.method}${c.isVerified ? " ✓" : ""}] "${c.title}" by ${c.artistName} (${c.chapters.length} ch)`,
    );
  }
  if (clusterList.length > 35) {
    console.log(`   ... and ${clusterList.length - 35} more series.`);
  }

  if (isDryRun) {
    console.log(
      `\n✅ Dry-run complete. Re-run with --apply to create/update ${clusterList.length} series in Neon DB.`,
    );
    return;
  }

  let savedSeriesCount = 0;
  let linkedPostsCount = 0;

  for (const c of clusterList) {
    // Ensure slug uniqueness safely
    let finalSlug = c.slug;
    const existingBySlug = await prisma.series.findUnique({
      where: { slug: finalSlug },
      select: { sourceKey: true },
    });
    if (existingBySlug && existingBySlug.sourceKey !== c.sourceKey) {
      finalSlug = `${c.slug}-${Date.now().toString(36).slice(-4)}`;
    }

    const seriesRecord = await prisma.series.upsert({
      where: { sourceKey: c.sourceKey },
      update: {
        title: c.title,
        ...(c.jpTitle ? { jpTitle: c.jpTitle } : {}),
        ...(c.coverUrl ? { coverUrl: c.coverUrl } : {}),
        artistId: c.artistId,
        ...(c.isVerified ? { isVerified: true } : {}),
      },
      create: {
        sourceKey: c.sourceKey,
        slug: finalSlug,
        title: c.title,
        jpTitle: c.jpTitle,
        coverUrl: c.coverUrl,
        artistId: c.artistId,
        isVerified: c.isVerified,
        status: "ONGOING",
      },
    });
    savedSeriesCount++;

    // Sort chapters so coverUrl reflects Ch. 1 if available
    c.chapters.sort((a, b) => a.order - b.order);
    for (const ch of c.chapters) {
      await prisma.originalPost.update({
        where: { id: ch.originalPostId },
        data: {
          seriesId: seriesRecord.id,
          seriesOrder: ch.order,
          chapterLabel: ch.label,
        },
      });
      linkedPostsCount++;
    }
  }

  console.log(
    `\n🎉 Applied ${savedSeriesCount} series across ${linkedPostsCount} comic chapter(s)!`,
  );
}

runBackfillSeries()
  .catch((err) => {
    console.error("❌ Series backfill failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
