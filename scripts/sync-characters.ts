// scripts/sync-characters.ts
import { PrismaClient } from "@prisma/client";
import rawCharacters from "../config/characters.json";
import { getCharacterColor } from "../lib/character-colors";
import * as dotenv from "dotenv";

dotenv.config();

const prisma = new PrismaClient();

interface CharacterItem {
  slug: string;
  name: string;
  jp?: string;
  aliases?: string[];
  colorCode?: string;
}

const characters = rawCharacters as CharacterItem[];

async function syncCharacters() {
  console.log(
    `⏳ Syncing ${characters.length} Uma Musume character tags (with jpName & colorCode)...`,
  );

  let syncedCount = 0;

  for (const char of characters) {
    if (!char.name || !char.slug) continue;
    const colorCode = getCharacterColor(char.slug, char.colorCode);

    await prisma.tag.upsert({
      where: { name: char.name },
      update: {
        slug: char.slug,
        jpName: char.jp || undefined,
        colorCode,
        category: "CHARACTER",
      },
      create: {
        name: char.name,
        slug: char.slug,
        jpName: char.jp || null,
        colorCode,
        category: "CHARACTER",
      },
    });

    syncedCount++;
  }

  console.log(
    `✅ Character sync complete! Updated ${syncedCount} Tag record(s) with signature colors.`,
  );
}

syncCharacters()
  .catch((err) => {
    console.error("❌ Error syncing characters:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
