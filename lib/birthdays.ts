import charactersConfig from "@/config/characters.json";
import characterVisualsConfig from "@/config/character-visuals.json";

interface CharacterEntry {
  slug: string;
  name: string;
  jp?: string;
}

interface CharacterVisualEntry {
  thumbImg?: string | null;
  colorMain?: string | null;
  colorSub?: string | null;
  birthMonth?: number | null;
  birthDay?: number | null;
}

export interface BirthdayUmaItem {
  slug: string;
  name: string;
  jp?: string;
  thumbImg?: string;
  colorMain: string;
  colorSub: string;
}

const CHARACTERS = charactersConfig as CharacterEntry[];
const VISUALS = characterVisualsConfig as Record<string, CharacterVisualEntry>;

/**
 * Server-side birthday resolver (JST / UTC+9 Tracen Academy calendar)
 * Avoids shipping 97KB of characters.json + character-visuals.json to the Home Page client bundle!
 */
export function getTodayBirthdayUmas(now = new Date()): BirthdayUmaItem[] {
  // Use JST (+9) so Umamusume birthdays align cleanly with official game dates
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const month = jst.getUTCMonth() + 1;
  const day = jst.getUTCDate();

  const hits: BirthdayUmaItem[] = [];
  for (const char of CHARACTERS) {
    const vis = VISUALS[char.slug];
    if (vis && vis.birthMonth === month && vis.birthDay === day) {
      hits.push({
        slug: char.slug,
        name: char.name,
        jp: char.jp,
        thumbImg: vis.thumbImg || undefined,
        colorMain: vis.colorMain || "#f472b6",
        colorSub: vis.colorSub || "#3db4f2",
      });
    }
  }
  return hits;
}
