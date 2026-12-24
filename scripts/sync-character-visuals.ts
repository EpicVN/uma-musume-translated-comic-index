/**
 * scripts/sync-character-visuals.ts
 *
 * Fetches official Umamusume portrait thumbnails (`thumb_img`), dual theme colors
 * (`color_main`, `color_sub`), category, and birthdays from the public Umapyoi API
 * and maps them to our `config/characters.json` slugs in `config/character-visuals.json`.
 *
 * Usage:
 *   npx tsx scripts/sync-character-visuals.ts
 */

import * as fs from "fs";
import * as path from "path";
import rawCharacters from "../config/characters.json";

interface LocalCharacter {
  slug: string;
  name: string;
  jp: string;
  aliases?: string[];
}

interface UmapyoiCharacter {
  id: number;
  name_en?: string;
  name_jp?: string;
  name_en_internal?: string;
  preferred_url?: string;
  color_main?: string;
  color_sub?: string;
  thumb_img?: string;
  category_label_en?: string;
  birth_month?: number | null;
  birth_day?: number | null;
}

export interface CharacterVisualEntry {
  thumbImg: string;
  colorMain: string;
  colorSub: string;
  category: "umamusume" | "staff";
  birthMonth?: number | null;
  birthDay?: number | null;
}

function norm(s?: string | null): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g, "");
}

async function run() {
  console.log("⏳ Fetching official character visuals from umapyoi.net...");
  const res = await fetch("https://umapyoi.net/api/v1/character/list", {
    headers: { "User-Agent": "UmaIndex-VisualSync/1.0" },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from umapyoi.net`);
  }

  const apiList = (await res.json()) as UmapyoiCharacter[];
  console.log(`📦 Received ${apiList.length} characters from Umapyoi API.`);

  const byJp = new Map<string, UmapyoiCharacter>();
  const bySlug = new Map<string, UmapyoiCharacter>();
  const byEnNorm = new Map<string, UmapyoiCharacter>();

  for (const item of apiList) {
    if (item.name_jp) byJp.set(norm(item.name_jp), item);
    if (item.preferred_url) bySlug.set(item.preferred_url.toLowerCase(), item);
    if (item.name_en) byEnNorm.set(norm(item.name_en), item);
    if (item.name_en_internal) byEnNorm.set(norm(item.name_en_internal), item);
  }

  const locals = rawCharacters as LocalCharacter[];
  const output: Record<string, CharacterVisualEntry> = {};
  let matched = 0;
  const unmatched: string[] = [];

  for (const ch of locals) {
    const found =
      bySlug.get(ch.slug.toLowerCase()) ||
      byJp.get(norm(ch.jp)) ||
      byEnNorm.get(norm(ch.name)) ||
      byEnNorm.get(norm(ch.slug)) ||
      (ch.aliases || [])
        .map((a) => byJp.get(norm(a)) || byEnNorm.get(norm(a)))
        .find(Boolean);

    if (found && found.thumb_img) {
      output[ch.slug] = {
        thumbImg: found.thumb_img,
        colorMain: found.color_main || "#3db4f2",
        colorSub: found.color_sub || "#fbbf24",
        category:
          found.category_label_en === "Related parties" ? "staff" : "umamusume",
        birthMonth: found.birth_month ?? null,
        birthDay: found.birth_day ?? null,
      };
      matched++;
    } else {
      unmatched.push(`${ch.name} (${ch.slug})`);
    }
  }

  const outPath = path.join(process.cwd(), "config", "character-visuals.json");
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), "utf-8");

  console.log(
    `✅ Matched ${matched}/${locals.length} characters -> saved to config/character-visuals.json`,
  );
  if (unmatched.length > 0) {
    console.log(
      `ℹ️ Unmatched (${unmatched.length}, will use comic cover/emblem fallback): ${unmatched.slice(0, 20).join(", ")}${unmatched.length > 20 ? "..." : ""}`,
    );
  }
}

run().catch((err) => {
  console.error("❌ Sync failed:", err);
  process.exit(1);
});
