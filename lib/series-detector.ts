import { PrismaClient } from "@prisma/client";
import { CHARACTER_DICTIONARY } from "./tagger";
import type { PixivSeriesNavData } from "./scraper-pixiv";

export interface FractionOrderSignal {
  part: number;
  total: number;
}

export interface ExtractedSeriesSignal {
  seriesOrder?: number;
  chapterLabel?: string;
  fractionOrder?: FractionOrderSignal;
  trailingNumber?: number;
  enCandidate?: string;
  jpCandidate?: string;
  primaryStem?: string;
  secondaryStem?: string;
}

const GENERIC_HASHTAGS = new Set([
  "umamusume",
  "umatranslations",
  "umatranslation",
  "umamusumeprettydarby",
  "umamusumeprettyderby",
  "ウマ娘",
  "ウマ娘プリティーダービー",
  "ウマ娘英訳",
  "ウマ娘4コマ",
  "ウマ娘漫画",
  "ウマ娘マンガ",
  "4コマ漫画",
  "漫画",
  "マンガ",
  "4コマ",
  "4koma",
  "manga",
  "comic",
  "comics",
  "fanart",
  "translation",
  "translations",
  "translated",
  "englishtranslation",
  "akashitl",
  "tl",
  "art",
  "illust",
  "illustration",
  "pixiv",
  "rkgk",
  "落書き",
  "再掲",
]);

const GENERIC_STOP_TITLES = new Set([
  "umamusume",
  "uma musume",
  "pretty derby",
  "ウマ娘",
  "trainer",
  "torena",
  "トレーナー",
  "comic",
  "manga",
  "translation",
  "untitled",
  "extra",
  "omake",
  "bonus",
  "part",
  "chapter",
  "episode",
  "再掲",
  "漫画",
  "無題",
  "rkgk",
  "落書き",
]);

const BOILERPLATE_REGEXES: RegExp[] = [
  /^(?:en(?:glish)?\s*)?(?:tl|trans(?:lations?)?)(?:\s*(?:here|by\s*me|ver(?:sion)?))?$/i,
  /^english$/i,
  /英語版?|英訳|翻訳版?|和訳版?/,
  /\bplease\s+(?:like|follow|support|rt|retweet|bookmark|check\s+out)\b/i,
  /\boriginal\s+(?:work|post|art|artist|comic|tweet|source)\b/i,
  /^(?:uma\s*musume\s*)?4\s*koma$/i,
  /^ウマ娘\s*(?:4コマ|漫画|マンガ)$/,
  /^(?:source|original|artist|author|credits?|translated|translation|commission(?:ed)?)\b$/i,
  /\b(?:commissions?\s+open|skeb\s*募集|お仕事募集)\b/i,
  /\bakashi\s*tl\b/i,
];

// Build fast lookup of single character names/aliases (both spaced and compact hashtag form like "kinghalo")
const SINGLE_CHARACTER_NAMES = (() => {
  const set = new Set<string>();
  const addForms = (val?: string | null) => {
    if (!val) return;
    const norm = normalizeStem(val);
    if (norm) {
      set.add(norm);
      set.add(norm.replace(/\s+/g, ""));
    }
  };
  for (const c of CHARACTER_DICTIONARY) {
    addForms(c.name);
    addForms(c.slug);
    addForms(c.jp);
    for (const a of c.aliases || []) {
      addForms(a);
    }
  }
  return set;
})();

const CIRCLED_NUMBERS: Record<string, number> = {
  "①": 1,
  "②": 2,
  "③": 3,
  "④": 4,
  "⑤": 5,
  "⑥": 6,
  "⑦": 7,
  "⑧": 8,
  "⑨": 9,
  "⑩": 10,
  "⑪": 11,
  "⑫": 12,
  "⑬": 13,
  "⑭": 14,
  "⑮": 15,
  "⑯": 16,
  "⑰": 17,
  "⑱": 18,
  "⑲": 19,
  "⑳": 20,
};

export function normalizeStem(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .toLowerCase()
    .normalize("NFKC")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/@[a-z0-9_]+/gi, "")
    .replace(
      /[!?"'“”‘’`~@#$%^&*()_\-+=\[\]{}|\\:;,.<>/?「」『』【】《》〈〉（）・…〜～]/g,
      " ",
    )
    .replace(/\b(?:the|a|an)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugifySeriesTitle(title: string, fallbackSuffix: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFKC")
    .trim()
    .replace(/['’]/g, "")
    .replace(/[^\w\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

  return base ? `${base}-${fallbackSuffix}` : `series-${fallbackSuffix}`;
}

function isCJKText(str: string): boolean {
  return /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(str);
}

export function isValidSeriesStem(stem: string): boolean {
  if (!stem) return false;
  const compact = stem.replace(/\s+/g, "");
  if (GENERIC_STOP_TITLES.has(stem) || GENERIC_STOP_TITLES.has(compact)) {
    return false;
  }
  if (
    SINGLE_CHARACTER_NAMES.has(stem) ||
    SINGLE_CHARACTER_NAMES.has(compact)
  ) {
    return false;
  }
  if (BOILERPLATE_REGEXES.some((re) => re.test(stem) || re.test(compact))) {
    return false;
  }

  // Reject pure event tags like "c105", "c106", "comiket 105"
  if (/^c\d{2,3}(?:\s|$)/i.test(stem)) return false;

  if (isCJKText(compact)) {
    return compact.length >= 4;
  }
  return compact.length >= 6;
}

/**
 * Bigram Dice similarity coefficient (0..1) for Tier-3 fuzzy matching.
 */
export function diceSimilarity(a: string, b: string): number {
  const s1 = a.replace(/\s+/g, "");
  const s2 = b.replace(/\s+/g, "");
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const bigrams1 = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams1.set(bg, (bigrams1.get(bg) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = bigrams1.get(bg) || 0;
    if (count > 0) {
      bigrams1.set(bg, count - 1);
      intersection++;
    }
  }

  return (2 * intersection) / (s1.length - 1 + (s2.length - 1));
}

/**
 * Extracts fraction markers like "(1/2)", "[2/3]", "Part 1/2", or isolated "1/2"
 * BEFORE stripping them for title cleaning, so multi-day (1/2)-(2/2) series can still be detected.
 */
export function extractFractionOrder(
  text?: string | null,
): FractionOrderSignal | undefined {
  if (!text) return undefined;
  const noUrls = text.replace(/https?:\/\/\S+/gi, " ");

  // 1. Bracketed fraction: (1/2), [2/3], （1/3）, 【2/4】, (Part 1/2)
  const bracketed = noUrls.match(
    /[(\[（【]\s*(?:part\s*|pt\.?\s*|ch\.?\s*)?(\d{1,2})\s*\/\s*(\d{1,2})\s*[)\]）】]/i,
  );
  if (bracketed) {
    const part = Number(bracketed[1]);
    const total = Number(bracketed[2]);
    if (part >= 1 && total >= 2 && total <= 20 && part <= total) {
      return { part, total };
    }
  }

  // 2. Explicit "Part 1/2" or "Part 1 of 2"
  const labeled = noUrls.match(
    /\b(?:part|pt\.?)\s*(\d{1,2})\s*(?:\/|of)\s*(\d{1,2})\b/i,
  );
  if (labeled) {
    const part = Number(labeled[1]);
    const total = Number(labeled[2]);
    if (part >= 1 && total >= 2 && total <= 20 && part <= total) {
      return { part, total };
    }
  }

  // 3. Isolated small fraction like "1/2", "2/3" (total <= 6 to guard against dates & 1/7 figure scales)
  if (!/\b1\/[678]\s*(?:scale|figure)/i.test(noUrls)) {
    const bare = noUrls.match(/(?:^|[\s\n])(\d)\s*\/\s*([2-6])(?=$|[\s\n.!?)])/m);
    if (bare) {
      const part = Number(bare[1]);
      const total = Number(bare[2]);
      if (part >= 1 && part <= total) {
        return { part, total };
      }
    }
  }

  return undefined;
}

function stripNoiseAndMultiPartFractions(text: string): string {
  return (
    text
      .replace(/https?:\/\/\S+/gi, " ")
      // Strip bracketed multi-part indicators cleanly including surrounding parens/labels: (Part 1/2), (1/2), (Part 1 of 2)
      .replace(
        /[(\[（【]\s*(?:(?:part|pt\.?|ch\.?)\s*)?\d{1,2}\s*(?:\/|of)\s*\d{1,2}\s*[)\]）】]/gi,
        " ",
      )
      .replace(/\b(?:part|pt\.?)\s*\d{1,2}\s*(?:\/|of)\s*\d{1,2}\b/gi, " ")
      .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, " ")
      // Strip Comiket booth info like C109 1日目 東A-12b
      .replace(/\bC\d{2,3}\s*[123一二三]日目[^\s]*/gi, " ")
  );
}

/**
 * Extracts explicit chapter / episode / part number (excluding bare (1/2) fractions which are returned in fractionOrder).
 */
export function extractChapterOrder(text?: string | null): {
  order?: number;
  label?: string;
} {
  if (!text) return {};
  const cleaned = stripNoiseAndMultiPartFractions(text);

  // 1. Japanese explicit chapter: 第3話, 3話, その3
  const jpChap =
    cleaned.match(/第\s*(\d{1,3}(?:\.\d)?)\s*[話回章篇]/) ||
    cleaned.match(/(?:^|[\s「』】）])(\d{1,3})\s*話(?=$|[\s。！!？?])/m) ||
    cleaned.match(/その\s*(\d{1,3})/);
  if (jpChap) {
    const num = Number(jpChap[1]);
    if (num >= 1 && num <= 500) {
      return { order: num, label: `Ch. ${num}` };
    }
  }

  // 2. Japanese 前編 / 中編 / 後編
  if (/前編/.test(cleaned)) return { order: 1, label: "Part 1" };
  if (/中編/.test(cleaned)) return { order: 2, label: "Part 2" };
  if (/後編/.test(cleaned)) return { order: 3, label: "Part 3" };

  // 3. Circled numbers ①..⑳
  const circledMatch = cleaned.match(/[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/);
  if (circledMatch && CIRCLED_NUMBERS[circledMatch[0]]) {
    const num = CIRCLED_NUMBERS[circledMatch[0]];
    return { order: num, label: `Ch. ${num}` };
  }

  // 4. English Chapter / Episode / Part / Day / #N
  const enChap = cleaned.match(
    /\b(?:chapter|ch\.?|episode|ep\.?|part|pt\.?|day|entry)\s*(\d{1,3}(?:\.\d)?)\b/i,
  );
  if (enChap) {
    const num = Number(enChap[1]);
    if (num >= 1 && num <= 500) {
      const prefix = /day/i.test(enChap[0])
        ? "Day"
        : /part|pt/i.test(enChap[0])
          ? "Part"
          : "Ch.";
      return { order: num, label: `${prefix} ${num}` };
    }
  }

  const hashNum = cleaned.match(/(?:^|\s)#(\d{1,3})(?=$|[\s.!?)])/m);
  if (hashNum) {
    const num = Number(hashNum[1]);
    if (num >= 1 && num <= 500) {
      return { order: num, label: `#${num}` };
    }
  }

  return {};
}

function cleanLineForTitle(line: string): string {
  return line
    .replace(/#[^\s#]+/g, " ")
    .replace(
      /[(\[【（]\s*(?:en(?:glish)?(?:\s*(?:tl|trans(?:lations?)?))?|英訳版?|英語版?|翻訳)\s*[)\]】）]/gi,
      " ",
    )
    .replace(/英語版です[!！]?|英訳です[!！]?|English\s+Translations?/gi, " ")
    .replace(
      /\b(?:tl|trans(?:lated)?|art(?:ist)?|drawn|comic|manga|source|orig(?:inal)?)\s*(?:by|:)\s*@?[a-z0-9_]+/gi,
      " ",
    )
    .replace(/@[a-z0-9_]+/gi, " ")
    .replace(
      /\s+\b(?:(?:art|drawn|tl|translated|comic|written)\s+)?(?:by|from|source|orig(?:inal)?)\s*[:\-–—]?\s*$/i,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts a bare trailing chapter number from a cleaned title line, e.g.:
 *   "High-Humidity Gold City 1" -> 1
 *   "High-Humidity Gold City 2" -> 2
 *   "高湿度ゴールドシチー2" -> 2
 * Guards against years (2025), Comiket tags (C109), page/koma/age units (4koma, 4p, 18歳, 3rd).
 */
function extractTrailingNumberFromTitleLine(line: string): number | undefined {
  if (!line || line.length > 90) return undefined;

  // Guard: ignore lines ending with unit/ordinal suffixes right after a number
  if (
    /\d+\s*(?:st|nd|rd|th|koma|コマ|p|pg|pages?|%|kg|cm|mm|m|km|yen|円|歳|才|日|月|年|時|分)\s*[.!?。！？]*$/i.test(
      line,
    )
  ) {
    return undefined;
  }

  // Pattern 1: Spaced / bracketed / hyphenated trailing number (1..99 or X.5)
  // e.g. "High-Humidity Gold City 2", "Title - 3", "Title (2)", "Title 【2】"
  const spacedMatch = line.match(
    /(?:[\s\-–—:~]+|[(（【\[])\s*(\d{1,2}(?:\.5)?)\s*[)）】\]]?\s*[.!?。！？]*$/,
  );
  if (spacedMatch) {
    const rawNum = Number(spacedMatch[1]);
    if (rawNum >= 1 && rawNum <= 99) {
      // Ensure it's not something like "C 109" or "vol 2" false match, and stem before number is a real title
      const before = line.slice(0, spacedMatch.index).trim();
      if (isValidSeriesStem(normalizeStem(before))) {
        return rawNum;
      }
    }
  }

  // Pattern 2: Number directly attached after a CJK character (e.g. "重バ場ヘリオス2")
  const cjkAttached = line.match(
    /([\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff])(\d{1,2})\s*[.!?。！？]*$/,
  );
  if (cjkAttached) {
    const rawNum = Number(cjkAttached[2]);
    if (rawNum >= 1 && rawNum <= 99) {
      const before = line.slice(0, (cjkAttached.index || 0) + 1).trim();
      if (isValidSeriesStem(normalizeStem(before))) {
        return rawNum;
      }
    }
  }

  return undefined;
}

function extractTitleCandidateFromText(rawText?: string | null): {
  title?: string;
  trailingNumber?: number;
} {
  if (!rawText) return {};

  // 1. Check custom series hashtag first
  const hashtags = Array.from(
    rawText.matchAll(/#([^\s#.,!?;:()\[\]「」『』【】]+)/g),
  ).map((m) => m[1].trim());
  for (const tag of hashtags) {
    const lower = tag.toLowerCase();
    if (GENERIC_HASHTAGS.has(lower)) continue;
    const trailingNumber = extractTrailingNumberFromTitleLine(tag);
    const cleaned = stripChapterSuffixes(tag);
    const stem = normalizeStem(cleaned);
    if (isValidSeriesStem(stem)) {
      return { title: cleaned, trailingNumber };
    }
  }

  // 2. Check quoted/bracketed title: 『...』, 「...」, 《...》, "..."
  const bracketMatches = [
    ...Array.from(rawText.matchAll(/『([^』]{3,60})』/g)),
    ...Array.from(rawText.matchAll(/「([^」]{3,60})」/g)),
    ...Array.from(rawText.matchAll(/《([^》]{3,60})》/g)),
    ...Array.from(rawText.matchAll(/"([^"\n]{5,70})"/g)),
  ];
  for (const bm of bracketMatches) {
    const preCleaned = stripNoiseAndMultiPartFractions(bm[1]).trim();
    const trailingNumber = extractTrailingNumberFromTitleLine(preCleaned);
    const cleaned = stripChapterSuffixes(preCleaned);
    const stem = normalizeStem(cleaned);
    if (isValidSeriesStem(stem)) {
      return { title: cleaned, trailingNumber };
    }
  }

  // 3. Clean first meaningful line
  const lines = stripNoiseAndMultiPartFractions(rawText)
    .split(/\r?\n/)
    .map(cleanLineForTitle)
    .filter(Boolean);

  for (const line of lines.slice(0, 2)) {
    const trailingNumber = extractTrailingNumberFromTitleLine(line);
    const stripped = stripChapterSuffixes(line);
    if (stripped.length > 80) continue; // Long conversational paragraph, not a title
    const stem = normalizeStem(stripped);
    if (isValidSeriesStem(stem)) {
      return { title: stripped, trailingNumber };
    }
  }

  return {};
}

function stripChapterSuffixes(title: string): string {
  return title
    .replace(/第\s*\d+(?:\.\d)?\s*[話回章篇]/g, " ")
    .replace(/その\s*\d*|\b\d+\s*話/g, " ")
    .replace(/[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/g, " ")
    .replace(/[【\[（(]\s*\d{1,2}(?:\.5)?\s*[】\]）)]/g, " ")
    .replace(/(?:前編|中編|後編)/g, " ")
    .replace(
      /[(\[（]\s*(?:part|pt\.?|ch\.?|chapter|ep\.?)?(?:\s*of)?\s*[)\]）]/gi,
      " ",
    )
    .replace(
      /[-–—:|~]?\s*\b(?:chapter|ch\.?|episode|ep\.?|part|pt\.?|day|entry|#)\s*(?:\d+(?:\.\d)?)?\b.*$/i,
      " ",
    )
    .replace(
      /\s+\b(?:(?:art|drawn|tl|translated|comic|written)\s+)?(?:by|from|source|orig(?:inal)?)\s*[:\-–—]?\s*$/i,
      "",
    )
    // Strip bare trailing number: "High-Humidity Gold City 2" or "重バ場ヘリオス2"
    .replace(/(?:[\s\-–—:~]+)#?\d{1,2}(?:\.5)?\s*[.!?。！？]*$/g, "")
    .replace(
      /([\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff])\d{1,2}\s*[.!?。！？]*$/,
      "$1",
    )
    .trim()
    .replace(/[(\[【「『"'\-–—:|~+\s]+$/g, "")
    .replace(/^[)"'】\]」』]+|^["'](?![^"']*["'])/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractSeriesSignal(
  originalText?: string | null,
  translatedText?: string | null,
): ExtractedSeriesSignal {
  const origOrder = extractChapterOrder(originalText);
  const transOrder = extractChapterOrder(translatedText);

  const seriesOrder = origOrder.order ?? transOrder.order;
  const chapterLabel = origOrder.label ?? transOrder.label;

  const fractionOrder =
    extractFractionOrder(originalText) ?? extractFractionOrder(translatedText);

  const jpExtracted = extractTitleCandidateFromText(originalText);
  const enExtracted = extractTitleCandidateFromText(translatedText);

  const trailingNumber =
    enExtracted.trailingNumber ?? jpExtracted.trailingNumber;

  const enStem = normalizeStem(enExtracted.title);
  const jpStem = normalizeStem(jpExtracted.title);

  const validEn = isValidSeriesStem(enStem) ? enStem : undefined;
  const validJp = isValidSeriesStem(jpStem) ? jpStem : undefined;

  return {
    seriesOrder,
    chapterLabel,
    fractionOrder,
    trailingNumber,
    enCandidate: validEn ? enExtracted.title : undefined,
    jpCandidate: validJp ? jpExtracted.title : undefined,
    primaryStem: validEn || validJp,
    secondaryStem:
      validEn && validJp && validEn !== validJp ? validJp : undefined,
  };
}

/**
 * Resolves numeric chapter order and display label from an extracted signal,
 * falling back across explicit chapter -> trailing number -> fraction -> sequential index.
 */
export function resolveOrderAndLabel(
  sig: ExtractedSeriesSignal,
  fallbackOrder: number,
): { order: number; label: string } {
  if (sig.seriesOrder !== undefined) {
    return {
      order: sig.seriesOrder,
      label: sig.chapterLabel || `Ch. ${sig.seriesOrder}`,
    };
  }
  if (sig.trailingNumber !== undefined) {
    return {
      order: sig.trailingNumber,
      label: `Ch. ${sig.trailingNumber}`,
    };
  }
  if (sig.fractionOrder !== undefined) {
    return {
      order: sig.fractionOrder.part,
      label: `Part ${sig.fractionOrder.part}/${sig.fractionOrder.total}`,
    };
  }
  return {
    order: fallbackOrder,
    label: `Ch. ${fallbackOrder}`,
  };
}

/**
 * Shared Thread vs Series guardrail for Artist Self-Quote vs Self-Reply chains:
 * - Self-Quote (`quotedTweetId`) is almost always a deliberate reference to a previous chapter (Series).
 * - Self-Reply (`inReplyToTweetId`) is frequently a multi-part Thread of the SAME comic unless posted
 *   far apart (>= 12h) OR (>= 3h with an explicit chapter number / matching title stem).
 */
export function isValidSeriesChainLink(params: {
  isQuote: boolean;
  sameConversation: boolean;
  gapMinutes: number;
  childSig: ExtractedSeriesSignal;
  parentSig: ExtractedSeriesSignal;
}): boolean {
  const { isQuote, sameConversation, gapMinutes, childSig, parentSig } = params;

  const hasExplicitChapter = childSig.seriesOrder !== undefined;
  const hasSequencedTrailing =
    childSig.trailingNumber !== undefined && childSig.trailingNumber >= 2;
  const sharesTitleStem = Boolean(
    childSig.primaryStem &&
      parentSig.primaryStem &&
      childSig.primaryStem === parentSig.primaryStem,
  );

  // 1. Artist Self-Quote: very strong Series signal
  if (isQuote) {
    return gapMinutes >= 25 || hasExplicitChapter || hasSequencedTrailing;
  }

  // 2. Artist Self-Reply: guard against multi-part Thread of a single episode
  if (sameConversation && gapMinutes < 180 && !hasExplicitChapter) {
    return false;
  }

  // Next-day or multi-day self-reply chain (e.g., Daily Uma comic thread updated every day)
  if (gapMinutes >= 720) {
    return true;
  }

  // Medium gap (>= 3h) requires explicit chapter / trailing >= 2 / repeated title stem
  if (
    gapMinutes >= 180 &&
    (hasExplicitChapter || hasSequencedTrailing || sharesTitleStem)
  ) {
    return true;
  }

  // Even < 3h, an explicit non-fraction chapter label like "Ch. 2" / "第2話" is clearly a chapter
  return hasExplicitChapter;
}

/**
 * Shared qualification check for clustering >= 2 same-artist, same-stem posts into a Series:
 *  1. Explicit chapter order (`Ch. 2`, `Part 2`, `第2話`, `その2`, `②`, ...)
 *  2. Bare trailing number (`High-Humidity Gold City 1` & `2`, or `Title` & `Title 2`)
 *  3. Multi-day fraction series (`Title (1/2)` & `Title (2/2)` in different conversations, >= 3h apart)
 */
export function canClusterStemItemsAsSeries(
  items: {
    postedAt: Date;
    conversationId?: string | null;
    sig: ExtractedSeriesSignal;
  }[],
): boolean {
  if (items.length < 2) return false;

  // 1. Explicit chapter order
  if (items.some((it) => it.sig.seriesOrder !== undefined)) {
    return true;
  }

  // 2. Bare trailing numbers ("High-Humidity Gold City 1", "High-Humidity Gold City 2")
  const trailingNums = items
    .map((it) => it.sig.trailingNumber)
    .filter((n): n is number => n !== undefined);
  if (trailingNums.length > 0) {
    const distinctTrailing = new Set(trailingNums);
    if (distinctTrailing.size >= 2 || trailingNums.some((n) => n >= 2)) {
      return true;
    }
  }

  // 3. Fraction series ("Title (1/2)" and "Title (2/2)" posted as separate episodes >= 3h apart, not same thread)
  const fractionItems = items.filter((it) => it.sig.fractionOrder !== undefined);
  if (fractionItems.length >= 2) {
    const distinctParts = new Set(
      fractionItems.map((it) => it.sig.fractionOrder!.part),
    );
    const times = fractionItems.map((it) => it.postedAt.getTime());
    const spanMinutes = (Math.max(...times) - Math.min(...times)) / 60000;
    const convIds = fractionItems
      .map((it) => it.conversationId)
      .filter((c): c is string => Boolean(c));
    const allSameConv =
      convIds.length === fractionItems.length && new Set(convIds).size === 1;

    if (distinctParts.size >= 2 && !allSameConv && spanMinutes >= 180) {
      return true;
    }
  }

  return false;
}

/**
 * Source 1: Official Pixiv Series (`seriesNavData`) — ~100% precision, marked `isVerified: true`.
 */
export async function upsertPixivSeriesForPost(
  prisma: PrismaClient,
  params: {
    originalPostId: string;
    artistId: string;
    coverUrl?: string;
    seriesNavData: PixivSeriesNavData;
  },
): Promise<string> {
  const { originalPostId, artistId, coverUrl, seriesNavData } = params;
  const sourceKey = `pixiv-series:${seriesNavData.seriesId}`;
  const slug = slugifySeriesTitle(
    seriesNavData.title,
    `px${seriesNavData.seriesId}`,
  );

  const series = await prisma.series.upsert({
    where: { sourceKey },
    update: {
      jpTitle: seriesNavData.title,
      artistId,
      isVerified: true,
      ...(coverUrl ? { coverUrl } : {}),
    },
    create: {
      sourceKey,
      slug,
      title: seriesNavData.title,
      jpTitle: seriesNavData.title,
      coverUrl: coverUrl || null,
      artistId,
      isVerified: true,
      status: "ONGOING",
    },
  });

  await prisma.originalPost.update({
    where: { id: originalPostId },
    data: {
      seriesId: series.id,
      seriesOrder: seriesNavData.order,
      chapterLabel: `Ch. ${seriesNavData.order}`,
    },
  });

  return series.id;
}

/**
 * Hybrid Auto-Series classifier for a single root OriginalPost.
 * Safe to call at the end of `update-latest.ts`, `crawl-via-timeline.ts`, or `/scrape`.
 */
export async function autoAssignSeriesForPost(
  prisma: PrismaClient,
  params: {
    originalPostId: string;
    pixivSeriesNav?: PixivSeriesNavData | null;
  },
): Promise<string | null> {
  const post = await prisma.originalPost.findUnique({
    where: { id: params.originalPostId },
    include: {
      artist: true,
      series: true,
      tags: { select: { tagId: true } },
      translations: {
        where: { parentPostId: null },
        orderBy: { postedAt: "asc" },
        select: { id: true, content: true, mediaUrls: true },
      },
    },
  });

  if (!post || post.parentPostId) return null;

  // Guardrail: never overwrite a moderator-verified series assignment
  if (post.seriesId && post.series?.isVerified) {
    return post.seriesId;
  }

  const coverUrl =
    post.translations[0]?.mediaUrls?.[0] || post.mediaUrls?.[0] || undefined;

  // 1. Official Pixiv seriesNavData (100% precision)
  if (params.pixivSeriesNav?.seriesId) {
    return upsertPixivSeriesForPost(prisma, {
      originalPostId: post.id,
      artistId: post.artistId,
      coverUrl,
      seriesNavData: params.pixivSeriesNav,
    });
  }

  // Skip unknown artist placeholders for automatic X clustering
  if (
    post.artist.handle === "@unknown" ||
    post.tweetId.startsWith("unknown-")
  ) {
    return null;
  }

  const primaryTranslationText = post.translations[0]?.content || "";
  const signal = extractSeriesSignal(post.content, primaryTranslationText);

  // 2. Artist Self-Quote / Self-Reply Chain on X (with Thread vs Series guardrail)
  const linkedParentTweetIds = [post.quotedTweetId, post.inReplyToTweetId].filter(
    (id): id is string => Boolean(id && id !== post.tweetId),
  );

  if (linkedParentTweetIds.length > 0) {
    const prevOrig = await prisma.originalPost.findFirst({
      where: {
        tweetId: { in: linkedParentTweetIds },
        artistId: post.artistId,
      },
      include: {
        series: true,
        translations: {
          where: { parentPostId: null },
          take: 1,
          select: { content: true, mediaUrls: true },
        },
      },
    });

    if (prevOrig) {
      const prevSig = extractSeriesSignal(
        prevOrig.content,
        prevOrig.translations[0]?.content,
      );
      const isQuote = Boolean(
        post.quotedTweetId && post.quotedTweetId === prevOrig.tweetId,
      );
      const sameConversation = Boolean(
        post.conversationId &&
          prevOrig.conversationId &&
          post.conversationId === prevOrig.conversationId,
      );
      const gapMinutes =
        Math.abs(post.postedAt.getTime() - prevOrig.postedAt.getTime()) / 60000;

      if (
        isValidSeriesChainLink({
          isQuote,
          sameConversation,
          gapMinutes,
          childSig: signal,
          parentSig: prevSig,
        })
      ) {
        if (prevOrig.seriesId) {
          const resolved = resolveOrderAndLabel(
            signal,
            (prevOrig.seriesOrder || 1) + 1,
          );
          await prisma.originalPost.update({
            where: { id: post.id },
            data: {
              seriesId: prevOrig.seriesId,
              seriesOrder: resolved.order,
              chapterLabel: resolved.label,
            },
          });
          return prevOrig.seriesId;
        }

        const bestTitle =
          signal.enCandidate ||
          prevSig.enCandidate ||
          signal.jpCandidate ||
          prevSig.jpCandidate ||
          `${post.artist.name} Series`;
        const bestJp = signal.jpCandidate || prevSig.jpCandidate || null;
        const sourceKey = `chain:${post.artistId}:${prevOrig.tweetId}`;
        const slug = slugifySeriesTitle(
          bestTitle,
          prevOrig.tweetId.slice(-6),
        );

        const created = await prisma.series.upsert({
          where: { sourceKey },
          update: { updatedAt: new Date() },
          create: {
            sourceKey,
            slug,
            title: bestTitle,
            jpTitle: bestJp,
            coverUrl:
              prevOrig.translations[0]?.mediaUrls?.[0] ||
              prevOrig.mediaUrls?.[0] ||
              coverUrl ||
              null,
            artistId: post.artistId,
            isVerified: false,
            status: "ONGOING",
          },
        });

        const prevResolved = resolveOrderAndLabel(prevSig, 1);
        const currResolved = resolveOrderAndLabel(
          signal,
          prevResolved.order + 1,
        );

        await prisma.originalPost.update({
          where: { id: prevOrig.id },
          data: {
            seriesId: created.id,
            seriesOrder: prevResolved.order,
            chapterLabel: prevResolved.label,
          },
        });
        await prisma.originalPost.update({
          where: { id: post.id },
          data: {
            seriesId: created.id,
            seriesOrder: currResolved.order,
            chapterLabel: currResolved.label,
          },
        });
        return created.id;
      }
    }
  }

  // 3. 3-Tier Title / Pattern Matching within same artistId
  const existingArtistSeries = await prisma.series.findMany({
    where: { artistId: post.artistId },
    include: {
      posts: {
        select: {
          id: true,
          seriesOrder: true,
          conversationId: true,
          tags: { select: { tagId: true } },
        },
      },
    },
  });

  const fullSearchText = `${post.content || ""}\n${primaryTranslationText}`.toLowerCase();

  // Tier 1: Exact matchPatterns on verified series of the same artist
  for (const s of existingArtistSeries) {
    if (!s.isVerified || s.matchPatterns.length === 0) continue;
    const hit = s.matchPatterns.some(
      (pat) => pat.trim() && fullSearchText.includes(pat.trim().toLowerCase()),
    );
    if (hit) {
      const maxOrder = s.posts.reduce(
        (m, p) => Math.max(m, p.seriesOrder || 0),
        0,
      );
      const resolved = resolveOrderAndLabel(signal, maxOrder + 1);
      await prisma.originalPost.update({
        where: { id: post.id },
        data: {
          seriesId: s.id,
          seriesOrder: resolved.order,
          chapterLabel: resolved.label,
        },
      });
      return s.id;
    }
  }

  if (!signal.primaryStem) return null;

  const candidateStems = [signal.primaryStem, signal.secondaryStem].filter(
    (st): st is string => Boolean(st),
  );
  const myTagIds = new Set(post.tags.map((t) => t.tagId));

  // Tier 2 & 3 against existing Series of this artist
  for (const s of existingArtistSeries) {
    // Avoid attaching a same-conversation multi-part tweet to an existing series if it's purely a fraction continuation
    if (
      post.conversationId &&
      signal.seriesOrder === undefined &&
      s.posts.some((sp) => sp.conversationId === post.conversationId)
    ) {
      continue;
    }

    const sStems = [normalizeStem(s.title), normalizeStem(s.jpTitle)].filter(
      Boolean,
    );
    const exactMatch = candidateStems.some(
      (cs) =>
        sStems.includes(cs) ||
        s.sourceKey === `auto:${post.artistId}:${cs}`,
    );

    let fuzzyMatch = false;
    if (!exactMatch && myTagIds.size > 0) {
      const sharesCharacter = s.posts.some((sp) =>
        sp.tags.some((t) => myTagIds.has(t.tagId)),
      );
      if (sharesCharacter) {
        fuzzyMatch = candidateStems.some((cs) =>
          sStems.some((ss) => diceSimilarity(cs, ss) >= 0.84),
        );
      }
    }

    if (exactMatch || fuzzyMatch) {
      const maxOrder = s.posts.reduce(
        (m, p) => Math.max(m, p.seriesOrder || 0),
        0,
      );
      const resolved = resolveOrderAndLabel(signal, maxOrder + 1);
      await prisma.originalPost.update({
        where: { id: post.id },
        data: {
          seriesId: s.id,
          seriesOrder: resolved.order,
          chapterLabel: resolved.label,
        },
      });
      return s.id;
    }
  }

  // Tier 2 New Series Creation: Match against unassigned root OriginalPosts of the same artist
  const siblingPosts = await prisma.originalPost.findMany({
    where: {
      artistId: post.artistId,
      id: { not: post.id },
      parentPostId: null,
      seriesId: null,
    },
    orderBy: { postedAt: "asc" },
    take: 80,
    include: {
      tags: { select: { tagId: true } },
      translations: {
        where: { parentPostId: null },
        take: 1,
        select: { content: true, mediaUrls: true },
      },
    },
  });

  for (const sib of siblingPosts) {
    const sibSig = extractSeriesSignal(
      sib.content,
      sib.translations[0]?.content,
    );
    if (!sibSig.primaryStem) continue;

    const sibStems = [sibSig.primaryStem, sibSig.secondaryStem].filter(
      (st): st is string => Boolean(st),
    );
    const exactStem = candidateStems.find((cs) => sibStems.includes(cs));
    const sharesChar =
      myTagIds.size > 0 && sib.tags.some((t) => myTagIds.has(t.tagId));
    const fuzzyStem =
      !exactStem && sharesChar
        ? candidateStems.find((cs) =>
            sibStems.some((ss) => diceSimilarity(cs, ss) >= 0.85),
          )
        : undefined;

    const matchedStem = exactStem || fuzzyStem;
    if (!matchedStem) continue;

    // Validate with shared Thread-vs-Series & trailing-number / fraction guardrails
    if (
      !canClusterStemItemsAsSeries([
        { postedAt: sib.postedAt, conversationId: sib.conversationId, sig: sibSig },
        { postedAt: post.postedAt, conversationId: post.conversationId, sig: signal },
      ])
    ) {
      continue;
    }

    const displayTitle =
      signal.enCandidate ||
      sibSig.enCandidate ||
      signal.jpCandidate ||
      sibSig.jpCandidate ||
      matchedStem;
    const jpTitle = signal.jpCandidate || sibSig.jpCandidate || null;
    const sourceKey = `auto:${post.artistId}:${matchedStem.slice(0, 80)}`;
    const slug = slugifySeriesTitle(
      displayTitle,
      post.artistId.slice(-5) + sib.tweetId.slice(-3),
    );

    const older = sib.postedAt <= post.postedAt ? sib : post;
    const newer = older.id === sib.id ? post : sib;
    const olderSig = older.id === sib.id ? sibSig : signal;
    const newerSig = older.id === sib.id ? signal : sibSig;

    const created = await prisma.series.upsert({
      where: { sourceKey },
      update: { updatedAt: new Date() },
      create: {
        sourceKey,
        slug,
        title: displayTitle,
        jpTitle,
        coverUrl:
          older.translations[0]?.mediaUrls?.[0] ||
          older.mediaUrls?.[0] ||
          coverUrl ||
          null,
        artistId: post.artistId,
        isVerified: false,
        status: "ONGOING",
      },
    });

    const resolved1 = resolveOrderAndLabel(olderSig, 1);
    const resolved2 = resolveOrderAndLabel(newerSig, resolved1.order + 1);

    await prisma.originalPost.update({
      where: { id: older.id },
      data: {
        seriesId: created.id,
        seriesOrder: resolved1.order,
        chapterLabel: resolved1.label,
      },
    });
    await prisma.originalPost.update({
      where: { id: newer.id },
      data: {
        seriesId: created.id,
        seriesOrder: resolved2.order,
        chapterLabel: resolved2.label,
      },
    });

    return created.id;
  }

  return null;
}
