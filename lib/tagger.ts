import { PrismaClient } from "@prisma/client";
import charactersData from "../config/characters.json";

export interface UmaCharacter {
  slug: string;
  name: string;
  jp: string;
  aliases?: string[];
}

export const CHARACTER_DICTIONARY: UmaCharacter[] = charactersData;

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchWordBoundary(text: string, keyword: string): boolean {
  const isCJK =
    /[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\uff00-\uff9f\u4e00-\u9faf]/.test(
      keyword,
    );
  if (isCJK) {
    return text.includes(keyword);
  }

  const escaped = escapeRegExp(keyword);
  const regex = new RegExp(`(?<!['’\\w])${escaped}(?!['’\\w])`, "i");
  return regex.test(text);
}

// Hàm thuần túy dùng cho cả test case lẫn autoTagPost
export function matchCharacters(
  fullText: string,
  dictionary: UmaCharacter[] = CHARACTER_DICTIONARY,
): UmaCharacter[] {
  if (!fullText) return [];

  const matchedChars: UmaCharacter[] = [];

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

export async function autoTagPost(
  prisma: PrismaClient,
  postId: string,
  fullText: string,
) {
  const matchedChars = matchCharacters(fullText);
  if (matchedChars.length === 0) return;

  const slugs = matchedChars.map((c) => c.slug);
  const names = matchedChars.map((c) => c.name);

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
  const missingChars = matchedChars.filter(
    (c) => !existingSlugs.has(c.slug) && !existingNames.has(c.name),
  );

  if (missingChars.length > 0) {
    await prisma.tag.createMany({
      data: missingChars.map((char) => ({
        slug: char.slug,
        name: char.name,
        jpName: char.jp,
        category: "CHARACTER",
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
