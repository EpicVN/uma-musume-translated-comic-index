import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import Header from "@/components/Header";
import CharacterDirectoryClient from "@/components/CharacterDirectoryClient";
import rawCharactersData from "@/config/characters.json";
import rawVisualsData from "@/config/character-visuals.json";
import { getCharacterColor } from "@/lib/character-colors";
import { getThumbnailUrl } from "@/lib/image-url";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Characters Directory",
  description:
    "Browse translated Uma Musume comics by character portrait, Japanese name, birthday, or pair combinations.",
};

interface ConfigCharacter {
  slug: string;
  name: string;
  jp: string;
  aliases?: string[];
}

interface VisualData {
  thumbImg: string;
  colorMain: string;
  colorSub: string;
  category: "umamusume" | "staff";
  birthMonth?: number | null;
  birthDay?: number | null;
}

const configBySlug = new Map(
  (rawCharactersData as ConfigCharacter[]).map((c) => [c.slug, c]),
);

const visualsBySlug = rawVisualsData as Record<string, VisualData>;

const getCachedCharacterDirectory = unstable_cache(
  async () => {
    const tags = await prisma.tag.findMany({
      where: {
        category: "CHARACTER",
        slug: { not: "umamusume" },
      },
      select: {
        id: true,
        slug: true,
        name: true,
        jpName: true,
        colorCode: true,
        _count: {
          select: {
            posts: {
              where: {
                post: {
                  parentPostId: null,
                  translations: { some: { parentPostId: null } },
                },
              },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });

    // For the handful of manga-original characters without official Cygames portraits,
    // fetch their latest comic cover thumbnail as a graceful fallback.
    const missingVisualTagIds = tags
      .filter((t) => !visualsBySlug[t.slug])
      .map((t) => t.id);

    const fallbackCoverByTagId = new Map<string, string>();
    if (missingVisualTagIds.length > 0) {
      const samplePosts = await prisma.postTag.findMany({
        where: {
          tagId: { in: missingVisualTagIds },
          post: {
            parentPostId: null,
            translations: { some: { parentPostId: null } },
          },
        },
        orderBy: { post: { postedAt: "desc" } },
        select: {
          tagId: true,
          post: {
            select: {
              mediaUrls: true,
              translations: {
                where: { parentPostId: null },
                orderBy: { postedAt: "desc" },
                take: 1,
                select: { mediaUrls: true },
              },
            },
          },
        },
      });

      for (const sp of samplePosts) {
        if (fallbackCoverByTagId.has(sp.tagId)) continue;
        const rawUrl =
          sp.post.translations[0]?.mediaUrls?.[0] || sp.post.mediaUrls?.[0];
        if (rawUrl) {
          fallbackCoverByTagId.set(sp.tagId, getThumbnailUrl(rawUrl));
        }
      }
    }

    return tags.map((t) => {
      const cfg = configBySlug.get(t.slug);
      const vis = visualsBySlug[t.slug];
      const colorMain =
        vis?.colorMain || getCharacterColor(t.slug, t.colorCode);
      const colorSub = vis?.colorSub || "#fbbf24";

      return {
        id: t.id,
        slug: t.slug,
        name: t.name,
        jpName: t.jpName || cfg?.jp || null,
        colorMain,
        colorSub,
        thumbImg: vis?.thumbImg || null,
        fallbackCoverImg: fallbackCoverByTagId.get(t.id) || null,
        category: vis?.category || ("umamusume" as const),
        birthMonth: vis?.birthMonth ?? null,
        birthDay: vis?.birthDay ?? null,
        aliases: cfg?.aliases || [],
        comicCount: t._count.posts,
      };
    });
  },
  ["characters-directory-v2"],
  { revalidate: 60, tags: ["characters-directory"] },
);

export default async function CharactersPage() {
  const characters = await getCachedCharacterDirectory();

  return (
    <main className="xmas-page-main min-h-screen bg-[#0b1622] bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-[#182d4c] via-[#0b1622] to-[#0b1622] text-[#bcbedc] px-3 sm:px-8 md:px-12 py-4 sm:py-6 relative overflow-x-clip">
      {/* Soft Pastel Tracen Ambient Glows */}
      <div className="default-bg-glow absolute top-[-8%] left-[-4%] w-[28rem] h-[28rem] bg-[#f472b6] opacity-[0.05] blur-[130px] rounded-full pointer-events-none" />
      <div className="default-bg-glow absolute top-[5%] right-[-6%] w-[30rem] h-[30rem] bg-[#34d399] opacity-[0.05] blur-[130px] rounded-full pointer-events-none" />
      <div className="default-bg-glow absolute top-[35%] left-[40%] w-[24rem] h-[24rem] bg-[#3db4f2] opacity-[0.03] blur-[130px] rounded-full pointer-events-none" />

      <Header activeNav="characters" />

      <CharacterDirectoryClient characters={characters} />
    </main>
  );
}
