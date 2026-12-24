export interface ScrapedTweet {
  id: string;
  text: string;
  artistName: string;
  artistHandle: string;
  mediaUrls: string[];
  postedAt?: Date;
  inReplyToTweetId?: string;
  inReplyToHandle?: string;
  quotedTweetId?: string;
  quotedTweetUrl?: string;
}

interface FxTweetPayload {
  text?: string;
  created_timestamp?: number;
  replying_to_status?: string;
  replying_to?: string;
  author?: { name?: string; screen_name?: string };
  media?: {
    photos?: { url?: string }[];
    all?: { type?: string; url?: string }[];
  };
  quote?: { id?: string; author?: { screen_name?: string } };
}

interface VxTweetPayload {
  tweetID?: string;
  text?: string;
  user_name?: string;
  user_screen_name?: string;
  date?: string;
  date_epoch?: number;
  replyingTo?: string;
  replyingToID?: string;
  mediaURLs?: string[];
  media_extended?: { type?: string; url?: string }[];
  qrt?: { tweetID?: string; user_screen_name?: string };
}

interface SyndicationPayload {
  text?: string;
  created_at?: string;
  in_reply_to_status_id_str?: string;
  in_reply_to_screen_name?: string;
  user?: { name?: string; screen_name?: string };
  entities?: { urls?: { url?: string; expanded_url?: string }[] };
  photos?: { url?: string }[];
  mediaDetails?: { media_url_https?: string }[];
  quoted_tweet?: { id_str?: string; user?: { screen_name?: string } };
  parent?: { id_str?: string; user?: { screen_name?: string } };
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function toOrigMediaUrl(url: string): string {
  if (!url.includes("pbs.twimg.com")) return url;
  if (url.includes("name=")) {
    return url.replace(/name=[a-zA-Z0-9]+/i, "name=orig");
  }
  return `${url}${url.includes("?") ? "&" : "?"}name=orig`;
}

async function fetchFromFxTwitter(tweetId: string): Promise<ScrapedTweet | null> {
  try {
    const res = await fetch(`https://api.fxtwitter.com/status/${tweetId}`, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      console.warn(`[scrapeTweetData] FxTwitter HTTP ${res.status} for ${tweetId}`);
      return null;
    }

    const data = (await res.json()) as { tweet?: FxTweetPayload };
    const tweet = data.tweet;
    if (!tweet) return null;

    const mediaUrls: string[] = [];
    if (Array.isArray(tweet.media?.photos)) {
      for (const p of tweet.media.photos) {
        if (p?.url) mediaUrls.push(toOrigMediaUrl(String(p.url)));
      }
    } else if (Array.isArray(tweet.media?.all)) {
      for (const item of tweet.media.all) {
        if (item?.type === "photo" && item?.url) {
          mediaUrls.push(toOrigMediaUrl(String(item.url)));
        }
      }
    }

    const quotedTweetId: string | undefined =
      typeof tweet.quote?.id === "string" ? tweet.quote.id : undefined;
    const quoteAuthor: string | undefined = tweet.quote?.author?.screen_name;
    const quotedTweetUrl = quotedTweetId
      ? quoteAuthor
        ? `https://x.com/${quoteAuthor}/status/${quotedTweetId}`
        : `https://x.com/i/status/${quotedTweetId}`
      : undefined;

    return {
      id: tweetId,
      text: tweet.text || "",
      artistName: tweet.author?.name || "",
      artistHandle: tweet.author?.screen_name || "",
      mediaUrls: Array.from(new Set(mediaUrls)),
      postedAt: tweet.created_timestamp
        ? new Date(tweet.created_timestamp * 1000)
        : undefined,
      inReplyToTweetId:
        typeof tweet.replying_to_status === "string"
          ? tweet.replying_to_status
          : undefined,
      inReplyToHandle:
        typeof tweet.replying_to === "string" ? tweet.replying_to : undefined,
      quotedTweetId,
      quotedTweetUrl,
    };
  } catch (err) {
    console.warn(`[scrapeTweetData] FxTwitter failed for ${tweetId}:`, err);
    return null;
  }
}

async function fetchFromVxTwitter(tweetId: string): Promise<ScrapedTweet | null> {
  try {
    const res = await fetch(`https://api.vxtwitter.com/i/status/${tweetId}`, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      console.warn(`[scrapeTweetData] VxTwitter HTTP ${res.status} for ${tweetId}`);
      return null;
    }

    const data = (await res.json()) as VxTweetPayload;
    if (!data || (!data.tweetID && !data.text && !data.mediaURLs)) return null;

    const mediaUrls: string[] = [];
    if (Array.isArray(data.media_extended)) {
      for (const m of data.media_extended) {
        if (m?.type === "image" && m?.url) {
          mediaUrls.push(toOrigMediaUrl(String(m.url)));
        }
      }
    }
    if (mediaUrls.length === 0 && Array.isArray(data.mediaURLs)) {
      for (const u of data.mediaURLs) {
        if (typeof u === "string" && u.includes("pbs.twimg.com")) {
          mediaUrls.push(toOrigMediaUrl(u));
        }
      }
    }

    const quotedTweetId: string | undefined =
      typeof data.qrt?.tweetID === "string" ? data.qrt.tweetID : undefined;
    const qrtAuthor: string | undefined = data.qrt?.user_screen_name;
    const quotedTweetUrl = quotedTweetId
      ? qrtAuthor
        ? `https://x.com/${qrtAuthor}/status/${quotedTweetId}`
        : `https://x.com/i/status/${quotedTweetId}`
      : undefined;

    return {
      id: tweetId,
      text: data.text || "",
      artistName: data.user_name || "",
      artistHandle: data.user_screen_name || "",
      mediaUrls: Array.from(new Set(mediaUrls)),
      postedAt: data.date_epoch
        ? new Date(Number(data.date_epoch) * 1000)
        : data.date
          ? new Date(data.date)
          : undefined,
      inReplyToTweetId:
        typeof data.replyingToID === "string" ? data.replyingToID : undefined,
      inReplyToHandle:
        typeof data.replyingTo === "string" ? data.replyingTo : undefined,
      quotedTweetId,
      quotedTweetUrl,
    };
  } catch (err) {
    console.warn(`[scrapeTweetData] VxTwitter failed for ${tweetId}:`, err);
    return null;
  }
}

async function fetchFromSyndication(
  tweetId: string,
): Promise<ScrapedTweet | null> {
  try {
    const res = await fetch(
      `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=0`,
      {
        headers: { "User-Agent": BROWSER_UA },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      },
    );

    if (!res.ok) {
      console.warn(
        `[scrapeTweetData] Syndication HTTP ${res.status} for ${tweetId}`,
      );
      return null;
    }

    const data = (await res.json()) as SyndicationPayload;
    if (!data || (!data.text && !data.photos && !data.mediaDetails)) return null;

    let text: string = data.text || "";
    if (Array.isArray(data.entities?.urls)) {
      for (const u of data.entities.urls) {
        if (u?.url && u?.expanded_url) {
          text = text.replaceAll(u.url, u.expanded_url);
        }
      }
    }

    const mediaUrls: string[] = [];
    if (Array.isArray(data.photos)) {
      for (const p of data.photos) {
        if (p?.url) mediaUrls.push(toOrigMediaUrl(String(p.url)));
      }
    } else if (Array.isArray(data.mediaDetails)) {
      for (const m of data.mediaDetails) {
        if (m?.media_url_https) {
          mediaUrls.push(toOrigMediaUrl(String(m.media_url_https)));
        }
      }
    }

    const quotedTweetId: string | undefined =
      typeof data.quoted_tweet?.id_str === "string"
        ? data.quoted_tweet.id_str
        : undefined;
    const quoteAuthor: string | undefined =
      data.quoted_tweet?.user?.screen_name;
    const quotedTweetUrl = quotedTweetId
      ? quoteAuthor
        ? `https://x.com/${quoteAuthor}/status/${quotedTweetId}`
        : `https://x.com/i/status/${quotedTweetId}`
      : undefined;

    return {
      id: tweetId,
      text,
      artistName: data.user?.name || "",
      artistHandle: data.user?.screen_name || "",
      mediaUrls: Array.from(new Set(mediaUrls)),
      postedAt: data.created_at ? new Date(data.created_at) : undefined,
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
      quotedTweetId,
      quotedTweetUrl,
    };
  } catch (err) {
    console.warn(`[scrapeTweetData] Syndication failed for ${tweetId}:`, err);
    return null;
  }
}

/**
 * 3-tier resilient tweet metadata & image scraper:
 * 1. FxTwitter API
 * 2. VxTwitter API (independent infrastructure — bypasses Render IP blocks on FxTwitter)
 * 3. Twitter Syndication CDN
 */
export async function scrapeTweetData(
  tweetUrl: string,
): Promise<ScrapedTweet | null> {
  const match = tweetUrl.match(/status\/(\d+)/) || tweetUrl.match(/^(\d+)$/);
  if (!match) return null;
  const tweetId = match[1];

  let bestPartial: ScrapedTweet | null = null;

  for (const fetcher of [
    fetchFromFxTwitter,
    fetchFromVxTwitter,
    fetchFromSyndication,
  ]) {
    const result = await fetcher(tweetId);
    if (result && result.mediaUrls.length > 0) {
      return result;
    }
    if (result && !bestPartial) {
      bestPartial = result;
    }
  }

  return bestPartial;
}
