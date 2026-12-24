"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hasExcludedLanguageKeyword = hasExcludedLanguageKeyword;
exports.scrapeTweetMetadata = scrapeTweetMetadata;
const EXCLUDED_LANG_KEYWORDS = [
    // Spanish keywords & phrases (avoid bare "spanish" which matches EN dialogue like "Spanish guitar")
    "traducción al español",
    "traduccion al español",
    "traducción al espanol",
    "traduccion al espanol",
    "traducción",
    "traduccion",
    "español",
    "espanol",
    "spanish tl",
    "spanish trans",
    "spanish translation",
    "spanish version",
    "in spanish",
    "スペイン訳版",
    "スペイン訳",
    // Indonesian keywords & phrases (avoid bare "indonesia"/"bahasa" false positives)
    "indonesian translation",
    "indonesian trans",
    "indonesian tl",
    "indo tl",
    "indo trans",
    "terjemahan indonesia",
    "terjemahan bahasa",
    "terjemahan",
    "bahasa indonesia",
    "#idtl",
    "インドネシア語翻訳",
    "インドネシア語訳",
    "インドネシア訳",
    "インドネシア語",
    // Other non-English languages
    "tradução",
    "traducao",
    "português",
    "portugues",
    "traduction française",
    "traduction fr",
    // Other games / franchises (avoid bare "Kaguya" which matches Princess Kaguya folktale)
    "fate grand order",
    "fate/grand order",
    "#gakumas",
    "gakumas",
    "学マス",
    "kaguya-sama",
    "#kaguyasama",
    "かぐや様は告らせたい",
    "blue archive",
    "ブルーアーカイブ",
    "ブルアカ",
    "arknights",
];
function hasExcludedLanguageKeyword(text) {
    if (!text)
        return false;
    const lower = text.toLowerCase();
    if (EXCLUDED_LANG_KEYWORDS.some((kw) => lower.includes(kw.toLowerCase()))) {
        return true;
    }
    return /\bidtl\b/i.test(text);
}
async function scrapeTweetMetadata(tweetUrl, isTranslationPost = false) {
    const tweetIdMatch = tweetUrl.match(/status\/(\d+)/);
    const tweetId = tweetIdMatch ? tweetIdMatch[1] : null;
    if (!tweetId)
        return null;
    try {
        const syndicationUrl = `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=0`;
        const res = await fetch(syndicationUrl, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            },
            next: { revalidate: 0 },
        });
        if (!res.ok)
            return null;
        const data = await res.json();
        const tweetText = (data.text || "").toLowerCase();
        // CHỈ áp dụng bộ lọc ngôn ngữ cho bài dịch
        if (isTranslationPost) {
            // 1. Kiểm tra từ khóa Blacklist (Tây Ban Nha, Indo, Bồ Đào Nha, game khác...)
            if (hasExcludedLanguageKeyword(tweetText)) {
                console.log(`🚫 [Chặn Blacklist] Tweet ${tweetId} chứa từ khóa Non-EN`);
                return null;
            }
            // 2. Chặn nếu Twitter nhận diện dứt khoát là tiếng Tây Ban Nha ('es') hoặc tiếng Indo ('id')
            if (data.lang === "es" || data.lang === "id") {
                console.log(`🚫 [Chặn Twitter Lang] Tweet ${tweetId} có lang = '${data.lang}'`);
                return null;
            }
        }
        // Bóc tách Quote Tweet nếu có
        let quotedTweetId = undefined;
        let quotedTweetUrl = undefined;
        if (data.quoted_tweet) {
            quotedTweetId = data.quoted_tweet.id_str;
            const authorScreenName = data.quoted_tweet.user?.screen_name;
            quotedTweetUrl = authorScreenName
                ? `https://x.com/${authorScreenName}/status/${quotedTweetId}`
                : `https://x.com/i/status/${quotedTweetId}`;
        }
        // Trích xuất link ảnh gốc độ phân giải cao
        const photos = [];
        if (data.photos && Array.isArray(data.photos)) {
            data.photos.forEach((p) => {
                if (p.url) {
                    const orig = p.url.replace(/name=[a-zA-Z0-9]+/, "name=orig");
                    if (!photos.includes(orig))
                        photos.push(orig);
                }
            });
        }
        else if (data.mediaDetails && Array.isArray(data.mediaDetails)) {
            data.mediaDetails.forEach((m) => {
                if (m.media_url_https) {
                    const orig = `${m.media_url_https}?name=orig`;
                    if (!photos.includes(orig))
                        photos.push(orig);
                }
            });
        }
        const hasMedia = photos.length > 0;
        const conversationId = typeof data.conversation_id_str === "string"
            ? data.conversation_id_str
            : undefined;
        const inReplyToTweetId = typeof data.in_reply_to_status_id_str === "string"
            ? data.in_reply_to_status_id_str
            : typeof data.parent?.id_str === "string"
                ? data.parent.id_str
                : undefined;
        const inReplyToHandle = typeof data.in_reply_to_screen_name === "string"
            ? data.in_reply_to_screen_name
            : typeof data.parent?.user?.screen_name === "string"
                ? data.parent.user.screen_name
                : undefined;
        return {
            tweetId,
            tweetUrl: `https://x.com/${data.user?.screen_name || "i"}/status/${tweetId}`,
            name: data.user?.name || "Unknown",
            handle: `@${data.user?.screen_name || "unknown"}`,
            postedAt: data.created_at,
            text: data.text || "",
            lang: data.lang,
            quotedTweetId,
            quotedTweetUrl,
            conversationId,
            inReplyToTweetId,
            inReplyToHandle,
            hasMedia,
            photos,
        };
    }
    catch (error) {
        console.error(`Lỗi bóc tách metadata tweet ${tweetId}:`, error);
        return null;
    }
}
