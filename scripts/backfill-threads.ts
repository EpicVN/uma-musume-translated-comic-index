/**
 * scripts/backfill-threads.ts
 *
 * Scans existing TranslatedPost records in small batches (no large $transaction)
 * to identify and link multi-part self-reply threads into a flat 1-level hierarchy
 * (`parentPostId` -> Part 1 root, `partNumber` = 1, 2, 3...).
 *
 * Usage:
 *   npx tsx scripts/backfill-threads.ts --dry-run
 *   npx tsx scripts/backfill-threads.ts --apply
 *   npx tsx scripts/backfill-threads.ts --dry-run --no-api   (offline DB-only heuristics)
 */

import { PrismaClient } from "@prisma/client";
import * as dotenv from "dotenv";
import {
  extractExplicitPartSignal,
  isSelfReplyTweet,
  sortTweetIdsOldestFirst,
} from "../lib/thread-linker";

dotenv.config();

const prisma = new PrismaClient();

const args = new Set(process.argv.slice(2));
const isApply = args.has("--apply");
const isDryRun = !isApply || args.has("--dry-run");
const skipApi = args.has("--no-api");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface PostRow {
  id: string;
  tweetId: string;
  content: string | null;
  postedAt: Date;
  mediaUrls: string[];
  translatorId: string;
  translatorHandle: string;
  originalPostId: string;
  originalTweetId: string;
  conversationId: string | null;
  inReplyToTweetId: string | null;
  parentPostId: string | null;
  partNumber: number | null;
}

interface ProposedLink {
  childId: string;
  childTweetId: string;
  rootId: string;
  rootTweetId: string;
  translatorHandle: string;
  partNumber: number;
  reason: string;
  conversationId?: string;
  inReplyToTweetId?: string;
  inheritOriginalPostId?: string;
}

async function probeSyndicationReplyMeta(tweetId: string): Promise<{
  conversationId?: string;
  inReplyToTweetId?: string;
  inReplyToHandle?: string;
} | null> {
  try {
    const res = await fetch(
      `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=0`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
        signal: AbortSignal.timeout(6000),
      },
    );
    if (res.ok) {
      const data = await res.json();
      return {
        conversationId:
          typeof data.conversation_id_str === "string"
            ? data.conversation_id_str
            : undefined,
        inReplyToTweetId:
          typeof data.in_reply_to_status_id_str === "string"
            ? data.in_reply_to_status_id_str
            : typeof data.parent?.id_str === "string"
              ? data.parent.id_str
              : undefined,
        inReplyToHandle:
          typeof data.in_reply_to_screen_name === "string"
            ? data.in_reply_to_screen_name
            : typeof data.parent?.user?.screen_name === "string"
              ? data.parent.user.screen_name
              : undefined,
      };
    }
  } catch {
    // Fallback to FxTwitter
  }

  try {
    const res = await fetch(`https://api.fxtwitter.com/status/${tweetId}`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; UmaIndexBot/1.0)" },
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = await res.json();
      const t = data.tweet;
      if (t) {
        return {
          inReplyToTweetId:
            typeof t.replying_to_status === "string"
              ? t.replying_to_status
              : undefined,
          inReplyToHandle:
            typeof t.replying_to === "string" ? t.replying_to : undefined,
        };
      }
    }
  } catch {
    // Ignore transient network errors
  }

  return null;
}

function hasLikelyContinuationCue(text?: string | null): boolean {
  if (!text) return false;
  const sig = extractExplicitPartSignal(text);
  if (sig.part && sig.part >= 2) return true;
  return /\b(?:part\s*[2-9]|pt\.?\s*[2-9]|cont\.?|continued)\b|[(\[（][2-9]\s*\/\s*\d+[)\]）]|続き/i.test(
    text,
  );
}

async function runBackfill() {
  console.log(
    `🧵 Starting Thread Backfill [mode=${isDryRun ? "DRY-RUN" : "APPLY"}, apiProbe=${!skipApi}]`,
  );

  // Fetch all posts in batches of 200 (cursor pagination to respect Neon DB timeouts)
  const allPosts: PostRow[] = [];
  let cursorId: string | undefined = undefined;
  const BATCH_SIZE = 200;

  while (true) {
    const batch = await prisma.translatedPost.findMany({
      take: BATCH_SIZE,
      ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
      orderBy: { id: "asc" },
      select: {
        id: true,
        tweetId: true,
        content: true,
        postedAt: true,
        mediaUrls: true,
        translatorId: true,
        originalPostId: true,
        conversationId: true,
        inReplyToTweetId: true,
        parentPostId: true,
        partNumber: true,
        translator: { select: { handle: true } },
        originalPost: { select: { tweetId: true } },
      },
    });

    if (batch.length === 0) break;

    for (const row of batch) {
      allPosts.push({
        id: row.id,
        tweetId: row.tweetId,
        content: row.content,
        postedAt: row.postedAt,
        mediaUrls: row.mediaUrls,
        translatorId: row.translatorId,
        translatorHandle: row.translator.handle,
        originalPostId: row.originalPostId,
        originalTweetId: row.originalPost.tweetId,
        conversationId: row.conversationId,
        inReplyToTweetId: row.inReplyToTweetId,
        parentPostId: row.parentPostId,
        partNumber: row.partNumber,
      });
    }

    cursorId = batch[batch.length - 1].id;
    if (batch.length < BATCH_SIZE) break;
  }

  console.log(`📦 Loaded ${allPosts.length} translated posts from DB.`);

  // Group by translator and sort chronologically by Snowflake ID
  const byTranslator = new Map<string, PostRow[]>();
  for (const post of allPosts) {
    const list = byTranslator.get(post.translatorId) || [];
    list.push(post);
    byTranslator.set(post.translatorId, list);
  }

  const proposals: ProposedLink[] = [];
  const rootMap = new Map<string, { rootId: string; rootTweetId: string; originalPostId: string }>();
  const childCountByRoot = new Map<string, number>();

  for (const [, posts] of byTranslator) {
    const idMap = new Map(posts.map((p) => [p.tweetId, p]));
    const sortedIds = sortTweetIdsOldestFirst(posts.map((p) => p.tweetId));
    const ordered = sortedIds.map((id) => idMap.get(id)!);

    for (let i = 0; i < ordered.length; i++) {
      const curr = ordered[i];
      if (curr.parentPostId) {
        // Already linked
        const existingRoot = posts.find((p) => p.id === curr.parentPostId);
        if (existingRoot) {
          rootMap.set(curr.tweetId, {
            rootId: existingRoot.id,
            rootTweetId: existingRoot.tweetId,
            originalPostId: existingRoot.originalPostId,
          });
          childCountByRoot.set(
            existingRoot.id,
            Math.max(
              childCountByRoot.get(existingRoot.id) || 1,
              curr.partNumber || 2,
            ),
          );
        }
        continue;
      }

      const prev = i > 0 ? ordered[i - 1] : null;
      const sig = extractExplicitPartSignal(curr.content);
      const prevSig = prev ? extractExplicitPartSignal(prev.content) : null;

      const timeDiffMinutes = prev
        ? Math.abs(curr.postedAt.getTime() - prev.postedAt.getTime()) / 60000
        : Infinity;

      const sharesKnownOriginal =
        prev &&
        curr.originalPostId === prev.originalPostId &&
        !curr.originalTweetId.startsWith("unknown-");

      const isCloseInTime = timeDiffMinutes <= 180; // <= 3 hours
      const shouldProbeApi =
        !skipApi &&
        !curr.inReplyToTweetId &&
        (hasLikelyContinuationCue(curr.content) ||
          (sharesKnownOriginal && isCloseInTime) ||
          (isCloseInTime &&
            curr.originalTweetId.startsWith("unknown-") &&
            (prev?.mediaUrls.length || 0) >= 4));

      let convId = curr.conversationId || undefined;
      let replyToId = curr.inReplyToTweetId || undefined;
      let replyToHandle: string | undefined;

      if (shouldProbeApi) {
        const meta = await probeSyndicationReplyMeta(curr.tweetId);
        if (meta) {
          convId = meta.conversationId || convId;
          replyToId = meta.inReplyToTweetId || replyToId;
          replyToHandle = meta.inReplyToHandle;
        }
        await sleep(120);
      }

      let matchedParent: PostRow | undefined;
      let reason = "";

      // 1. Direct reply/conversation match in DB
      if (
        (replyToId || convId) &&
        isSelfReplyTweet(
          {
            tweetId: curr.tweetId,
            conversationId: convId,
            inReplyToTweetId: replyToId,
            inReplyToHandle: replyToHandle,
          },
          curr.translatorHandle,
        )
      ) {
        matchedParent =
          (replyToId ? idMap.get(replyToId) : undefined) ||
          (convId && convId !== curr.tweetId ? idMap.get(convId) : undefined);
        if (matchedParent) {
          reason = `API/DB self-reply (${replyToId || convId})`;
        }
      }

      // 2. Fallback heuristic: same translator + same non-unknown originalPost + < 2h apart
      if (!matchedParent && prev && sharesKnownOriginal && timeDiffMinutes <= 120) {
        matchedParent = prev;
        reason = `Same OriginalPost + ${Math.round(timeDiffMinutes)}m apart`;
      }

      // 3. Fallback heuristic: explicit (k/N) following (k-1/N) by same translator within 2h
      if (
        !matchedParent &&
        prev &&
        sig.part &&
        sig.part >= 2 &&
        sig.total &&
        prevSig?.total === sig.total &&
        prevSig.part === sig.part - 1 &&
        timeDiffMinutes <= 120
      ) {
        matchedParent = prev;
        reason = `Sequential (${prevSig.part}/${prevSig.total}) -> (${sig.part}/${sig.total}) within ${Math.round(timeDiffMinutes)}m`;
      }

      if (!matchedParent || matchedParent.id === curr.id) continue;

      // Flatten to 1-level root
      const resolvedRoot = rootMap.get(matchedParent.tweetId) || {
        rootId: matchedParent.id,
        rootTweetId: matchedParent.tweetId,
        originalPostId: matchedParent.originalPostId,
      };

      const prevMaxPart = childCountByRoot.get(resolvedRoot.rootId) || 1;
      const assignedPart =
        sig.part && sig.part >= 2 ? sig.part : prevMaxPart + 1;

      childCountByRoot.set(
        resolvedRoot.rootId,
        Math.max(prevMaxPart, assignedPart),
      );
      rootMap.set(curr.tweetId, resolvedRoot);

      proposals.push({
        childId: curr.id,
        childTweetId: curr.tweetId,
        rootId: resolvedRoot.rootId,
        rootTweetId: resolvedRoot.rootTweetId,
        translatorHandle: curr.translatorHandle,
        partNumber: assignedPart,
        reason,
        conversationId: convId,
        inReplyToTweetId: replyToId,
        inheritOriginalPostId: curr.originalTweetId.startsWith("unknown-")
          ? resolvedRoot.originalPostId
          : undefined,
      });
    }
  }

  console.log(`\n📊 Proposed thread links: ${proposals.length}`);
  for (const p of proposals.slice(0, 40)) {
    console.log(
      ` - [${p.translatorHandle}] ${p.childTweetId} -> Root ${p.rootTweetId} (Part ${p.partNumber}) | ${p.reason}`,
    );
  }
  if (proposals.length > 40) {
    console.log(`   ... and ${proposals.length - 40} more.`);
  }

  if (isDryRun) {
    console.log(
      `\n✅ Dry-run complete. Re-run with --apply to write ${proposals.length} link(s) to Neon DB.`,
    );
    return;
  }

  // Apply in small individual updates (no large $transaction to avoid Neon P2028)
  const uniqueRootIds = Array.from(new Set(proposals.map((p) => p.rootId)));
  if (uniqueRootIds.length > 0) {
    await prisma.translatedPost.updateMany({
      where: { id: { in: uniqueRootIds } },
      data: { partNumber: 1, parentPostId: null },
    });
  }

  let applied = 0;
  for (const p of proposals) {
    await prisma.translatedPost.update({
      where: { id: p.childId },
      data: {
        parentPostId: p.rootId,
        partNumber: p.partNumber,
        ...(p.conversationId ? { conversationId: p.conversationId } : {}),
        ...(p.inReplyToTweetId ? { inReplyToTweetId: p.inReplyToTweetId } : {}),
        ...(p.inheritOriginalPostId
          ? { originalPostId: p.inheritOriginalPostId }
          : {}),
      },
    });
    applied++;
  }

  console.log(
    `\n🎉 Applied ${applied} thread child link(s) across ${uniqueRootIds.length} root comic(s)!`,
  );
}

runBackfill()
  .catch((err) => {
    console.error("❌ Backfill failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
