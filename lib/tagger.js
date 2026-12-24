"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.THEME_DICTIONARY = exports.CHARACTER_DICTIONARY = void 0;
exports.matchCharacters = matchCharacters;
exports.matchThemes = matchThemes;
exports.autoTagPost = autoTagPost;
const characters_json_1 = __importDefault(require("../config/characters.json"));
const themes_json_1 = __importDefault(require("../config/themes.json"));
exports.CHARACTER_DICTIONARY = characters_json_1.default;
exports.THEME_DICTIONARY = themes_json_1.default;
function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function matchWordBoundary(text, keyword) {
    const isCJK = /[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\uff00-\uff9f\u4e00-\u9faf]/.test(keyword);
    if (isCJK) {
        return text.includes(keyword);
    }
    const escaped = escapeRegExp(keyword);
    const regex = new RegExp(`(?<!['’\\w])${escaped}(?!['’\\w])`, "i");
    return regex.test(text);
}
// Hàm thuần túy dùng cho cả test case lẫn autoTagPost
function matchCharacters(fullText, dictionary = exports.CHARACTER_DICTIONARY) {
    if (!fullText)
        return [];
    const matchedChars = [];
    for (const char of dictionary) {
        let isMatched = false;
        if (char.jp && fullText.includes(char.jp)) {
            isMatched = true;
        }
        if (!isMatched && matchWordBoundary(fullText, char.name)) {
            isMatched = true;
        }
        if (!isMatched && char.aliases && char.aliases.length > 0) {
            for (const alias of char.aliases) {
                if (matchWordBoundary(fullText, alias)) {
                    isMatched = true;
                    break;
                }
            }
        }
        if (isMatched) {
            matchedChars.push(char);
        }
    }
    return matchedChars;
}
// Pure matcher for curated THEME & EVENT tags (UmaYome, Trainer x Uma, Christmas, 4-Koma, ...)
function matchThemes(fullText, dictionary = exports.THEME_DICTIONARY) {
    if (!fullText)
        return [];
    // Strip URLs & @handles so handles like "@santa_art" or URLs don't trigger false theme tags
    const cleanedText = fullText
        .replace(/https?:\/\/\S+/gi, " ")
        .replace(/@[a-z0-9_]+/gi, " ");
    const matched = [];
    for (const theme of dictionary) {
        let isMatched = false;
        if (theme.jp && cleanedText.includes(theme.jp)) {
            isMatched = true;
        }
        if (!isMatched) {
            for (const kw of theme.keywords) {
                if (kw && matchWordBoundary(cleanedText, kw)) {
                    isMatched = true;
                    break;
                }
            }
        }
        if (isMatched) {
            matched.push(theme);
        }
    }
    return matched;
}
async function autoTagPost(prisma, postId, fullText) {
    const matchedChars = matchCharacters(fullText);
    const matchedThemes = matchThemes(fullText);
    if (matchedChars.length === 0 && matchedThemes.length === 0)
        return;
    const desiredTags = [
        ...matchedChars.map((c) => ({
            slug: c.slug,
            name: c.name,
            jpName: c.jp || null,
            category: "CHARACTER",
        })),
        ...matchedThemes.map((t) => ({
            slug: t.slug,
            name: t.name,
            jpName: t.jp || null,
            category: t.category,
            colorCode: t.colorCode,
        })),
    ];
    const slugs = desiredTags.map((t) => t.slug);
    const names = desiredTags.map((t) => t.name);
    // 1. Lấy toàn bộ tag đã tồn tại trong 1 query duy nhất
    let existingTags = await prisma.tag.findMany({
        where: {
            OR: [{ slug: { in: slugs } }, { name: { in: names } }],
        },
        select: { id: true, slug: true, name: true },
    });
    const existingSlugs = new Set(existingTags.map((t) => t.slug));
    const existingNames = new Set(existingTags.map((t) => t.name));
    // 2. Chỉ tạo mới những tag chưa có (bỏ qua nếu trùng unique)
    const missingTags = desiredTags.filter((t) => !existingSlugs.has(t.slug) && !existingNames.has(t.name));
    if (missingTags.length > 0) {
        await prisma.tag.createMany({
            data: missingTags.map((t) => ({
                slug: t.slug,
                name: t.name,
                jpName: t.jpName,
                category: t.category,
                ...(t.colorCode ? { colorCode: t.colorCode } : {}),
            })),
            skipDuplicates: true,
        });
        // Truy vấn lại danh sách đầy đủ sau khi đã bổ sung tag mới
        existingTags = await prisma.tag.findMany({
            where: {
                OR: [{ slug: { in: slugs } }, { name: { in: names } }],
            },
            select: { id: true, slug: true, name: true },
        });
    }
    // 3. Gắn toàn bộ tag vào bài viết trong 1 query duy nhất
    const uniqueTagIds = Array.from(new Set(existingTags.map((t) => t.id)));
    if (uniqueTagIds.length > 0) {
        await prisma.postTag.createMany({
            data: uniqueTagIds.map((tagId) => ({
                postId,
                tagId,
                isManual: false,
            })),
            skipDuplicates: true,
        });
    }
}
