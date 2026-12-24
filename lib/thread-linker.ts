import { PrismaClient } from "@prisma/client";

export interface PartSignal {
  part?: number;
  total?: number;
  hasContinuationCue: boolean;
}

export interface ThreadLinkResolution {
  isChildPart: boolean;
  rootPostId?: string;
  rootTweetId?: string;
  inheritedOriginalPostId?: string;
  partNumber?: number;
  missingParentTweetId?: string;
}

function cleanHandle(handle?: string | null): string {
  return (handle || "").replace(/^@/, "").trim().toLowerCase();
}

/**
 * Sorts numeric Twitter snowflake IDs chronologically (oldest -> newest)
 * so Part 1 is always saved before Part 2, 3, ...
 */
export function sortTweetIdsOldestFirst(ids: string[]): string[] {
  return [...ids].sort((a, b) => {
    try {
      const biA = BigInt(a);
      const biB = BigInt(b);
      return biA < biB ? -1 : biA > biB ? 1 : 0;
    } catch {
      return a.localeCompare(b);
    }
  });
}

/**
 * Extracts multi-part thread indicators like "(1/2)", "[2/3]", "Part 2/3", "cont.", "続き", "🧵".
 * Guards against dates (e.g. 12/25) and figure scales (1/7 scale).
 */
export function extractExplicitPartSignal(text?: string | null): PartSignal {
  if (!text) return { hasContinuationCue: false };

  const normalized = text.trim();

  // 1. High-confidence bracketed fraction: (1/2), [2/3], （1/3）, 【2/4】
  const bracketFraction = normalized.match(
    /[(\[（【]\s*(?:part\s*|pt\.?\s*)?(\d{1,2})\s*\/\s*(\d{1,2})\s*[)\]）】]/i,
  );
  if (bracketFraction) {
    const part = Number(bracketFraction[1]);
    const total = Number(bracketFraction[2]);
    if (part >= 1 && total >= 2 && total <= 20 && part <= total) {
      return {
        part,
        total,
        hasContinuationCue: part === 1 && total >= 2,
      };
    }
  }

  // 2. Explicit "Part 2/3" or "Pt. 1/2"
  const labeledFraction = normalized.match(
    /\b(?:part|pt\.?)\s*(\d{1,2})\s*\/\s*(\d{1,2})\b/i,
  );
  if (labeledFraction) {
    const part = Number(labeledFraction[1]);
    const total = Number(labeledFraction[2]);
    if (part >= 1 && total >= 2 && total <= 20 && part <= total) {
      return {
        part,
        total,
        hasContinuationCue: part === 1 && total >= 2,
      };
    }
  }

  // 3. Standalone short fraction at start/end of line or isolated by whitespace (max total 6 to avoid dates & 1/7 scale)
  const bareFraction = normalized.match(
    /(?:^|[\s\n])(\d)\s*\/\s*([2-6])(?=$|[\s\n.!?)])/m,
  );
  if (
    bareFraction &&
    !/\b1\/[678]\s*(?:scale|figure)/i.test(normalized)
  ) {
    const part = Number(bareFraction[1]);
    const total = Number(bareFraction[2]);
    if (part >= 1 && part <= total) {
      return {
        part,
        total,
        hasContinuationCue: part === 1 && total >= 2,
      };
    }
  }

  // 4. Short reply-only labels like "(cont.)", "cont.", "continued", "(2)", "続き"
  const hasContinuationCue =
    /\b(?:cont\.?|continued\s+in\s+replies|thread)\b|[↓👇🧵]|リプ(?:欄)?に続|続きはリプ/i.test(
      normalized,
    );

  // If the caption is very short (typical of a self-reply like "Part 2" or "cont. (2)")
  if (normalized.length <= 60) {
    const shortPartMatch = normalized.match(
      /^(?:cont\.?\s*)?[(\[（]?(?:part|pt\.?|p)\s*(\d{1,2})[)\]）]?$/i,
    );
    if (shortPartMatch) {
      const part = Number(shortPartMatch[1]);
      if (part >= 1 && part <= 20) {
        return { part, hasContinuationCue: hasContinuationCue || part === 1 };
      }
    }
  }

  return { hasContinuationCue };
}

/**
 * Determines whether a newly scraped root tweet should trigger a Top-Down check
 * on its TweetDetail conversation to capture self-reply Part 2, 3, 4 tweets
 * (which frequently omit #UmaTranslations hashtags).
 */
export function shouldCheckTopDownSelfReplies(
  text: string | undefined | null,
  imageCount: number,
): boolean {
  // Standard X composer caps tweets at 4 images (and long-form posts at 20), so hitting either cap
  // is a strong indicator of self-reply Part 2/3 continuations even when captions omit "(1/2)".
  if (imageCount === 4 || imageCount >= 20) return true;
  const signal = extractExplicitPartSignal(text);
  if (signal.part === 1 && (signal.total || 0) >= 2) return true;
  return signal.hasContinuationCue;
}

/**
 * Checks if a tweet's reply metadata indicates the author is replying to themselves.
 */
export function isSelfReplyTweet(
  meta: {
    tweetId: string;
    conversationId?: string | null;
    inReplyToTweetId?: string | null;
    inReplyToHandle?: string | null;
  },
  authorHandle: string,
): boolean {
  const targetAuthor = cleanHandle(authorHandle);
  if (!targetAuthor) return false;

  if (meta.inReplyToTweetId && meta.inReplyToTweetId !== meta.tweetId) {
    const replyTarget = cleanHandle(meta.inReplyToHandle);
    if (!replyTarget || replyTarget === targetAuthor) {
      return true;
    }
  }

  if (
    meta.conversationId &&
    meta.conversationId !== meta.tweetId &&
    (!meta.inReplyToHandle || cleanHandle(meta.inReplyToHandle) === targetAuthor)
  ) {
    return true;
  }

  return false;
}

/**
 * Resolves the flat-tree root TranslatedPost in DB for a self-reply tweet.
 * Every Part 2, 3, 4 points directly to Part 1 (`parentPostId = root.id`), keeping a 1-level tree.
 */
export async function resolveTranslatedThreadParent(
  prisma: PrismaClient,
  params: {
    tweetId: string;
    translatorId: string;
    translatorHandle: string;
    conversationId?: string | null;
    inReplyToTweetId?: string | null;
    inReplyToHandle?: string | null;
    text?: string | null;
  },
): Promise<ThreadLinkResolution> {
  if (
    !isSelfReplyTweet(
      {
        tweetId: params.tweetId,
        conversationId: params.conversationId,
        inReplyToTweetId: params.inReplyToTweetId,
        inReplyToHandle: params.inReplyToHandle,
      },
      params.translatorHandle,
    )
  ) {
    return { isChildPart: false };
  }

  const candidateTweetIds = Array.from(
    new Set(
      [params.inReplyToTweetId, params.conversationId].filter(
        (id): id is string => Boolean(id && id !== params.tweetId),
      ),
    ),
  );

  if (candidateTweetIds.length === 0) {
    return { isChildPart: false };
  }

  const candidates = await prisma.translatedPost.findMany({
    where: {
      tweetId: { in: candidateTweetIds },
      translatorId: params.translatorId,
    },
    select: {
      id: true,
      tweetId: true,
      originalPostId: true,
      parentPostId: true,
      partNumber: true,
    },
  });

  if (candidates.length === 0) {
    return {
      isChildPart: true,
      missingParentTweetId:
        params.inReplyToTweetId || params.conversationId || undefined,
    };
  }

  // Prefer direct inReplyToTweetId match, fallback to conversationId match
  const matched =
    candidates.find((c) => c.tweetId === params.inReplyToTweetId) ||
    candidates[0];

  // Flatten to root (1-level hierarchy)
  let root = matched;
  if (matched.parentPostId) {
    const parentRecord = await prisma.translatedPost.findUnique({
      where: { id: matched.parentPostId },
      select: {
        id: true,
        tweetId: true,
        originalPostId: true,
        parentPostId: true,
        partNumber: true,
      },
    });
    if (parentRecord) {
      root = parentRecord;
    }
  }

  // Ensure root is marked as Part 1
  if (root.partNumber !== 1) {
    await prisma.translatedPost
      .update({
        where: { id: root.id },
        data: { partNumber: 1, parentPostId: null },
      })
      .catch(() => {});
  }

  // Check if this tweet already has an assigned partNumber under root
  const existingSelf = await prisma.translatedPost.findUnique({
    where: { tweetId: params.tweetId },
    select: { partNumber: true, parentPostId: true },
  });

  const signal = extractExplicitPartSignal(params.text);
  let partNumber =
    signal.part && signal.part >= 2
      ? signal.part
      : existingSelf?.parentPostId === root.id &&
          existingSelf.partNumber &&
          existingSelf.partNumber >= 2
        ? existingSelf.partNumber
        : undefined;

  if (!partNumber) {
    const siblings = await prisma.translatedPost.findMany({
      where: { parentPostId: root.id },
      select: { tweetId: true, partNumber: true },
    });
    const maxSiblingPart = siblings
      .filter((s) => s.tweetId !== params.tweetId)
      .reduce((max, s) => Math.max(max, s.partNumber || 1), 1);
    partNumber = maxSiblingPart + 1;
  }

  return {
    isChildPart: true,
    rootPostId: root.id,
    rootTweetId: root.tweetId,
    inheritedOriginalPostId: root.originalPostId,
    partNumber,
  };
}
