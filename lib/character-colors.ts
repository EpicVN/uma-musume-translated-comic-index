/**
 * Official-inspired Uma Musume image colors (optimized for crisp contrast on dark #0b1622 surfaces)
 * plus a deterministic jewel-tone fallback for any newly added character.
 */

export const UMA_CHARACTER_COLORS: Record<string, string> = {
  "special-week": "#f472b6", // Sakura Pink
  "silence-suzuka": "#34d399", // Emerald Turf Green
  "tokai-teio": "#38bdf8", // Sky Royal Blue
  maruzensky: "#ef4444", // Sports Car Red
  "fuji-kiseki": "#60a5fa", // Starlight Slate Blue
  "oguri-cap": "#94a3b8", // Silver Ash
  "gold-ship": "#f43f5e", // Crimson Rose
  vodka: "#eab308", // Biker Gold
  "daiwa-scarlet": "#fb7185", // Scarlet Rose
  "taiki-shuttle": "#22c55e", // Prairie Green
  "grass-wonder": "#818cf8", // Wisteria Indigo
  "hishi-amazon": "#fb923c", // Blazing Orange
  "mejiro-mcqueen": "#a78bfa", // Noble Lavender
  "el-condor-pasa": "#f97316", // Sunburst Orange
  "tm-opera-o": "#f59e0b", // Overlord Gold
  "narita-brian": "#c084fc", // Shadow Purple
  "symboli-rudolf": "#10b981", // Emperor Jade
  "air-groove": "#3b82f6", // Empress Sapphire
  "agnes-digital": "#ec4899", // Otaku Magenta
  "seiun-sky": "#2dd4bf", // Mint Breeze Sky
  "tamamo-cross": "#38bdf8", // Lightning Cyan
  "fine-motion": "#4ade80", // Shamrock Green
  "biwa-hayahide": "#a855f7", // Plum Violet
  "mayano-top-gun": "#fb923c", // Top Gun Sunset
  "manhattan-cafe": "#facc15", // Espresso Amber Accent
  "mihono-bourbon": "#e879f9", // Cyborg Neon Fuchsia
  "mejiro-ryan": "#2dd4bf", // Teal Mint
  "hishi-akebono": "#f472b6", // Candy Pink
  "yukino-bijin": "#fbbf24", // Snow Amber
  "rice-shower": "#818cf8", // Blue Rose Indigo
  "ines-fujin": "#34d399", // Twin-Turbo Mint
  "agnes-tachyon": "#a3e635", // Mad Scientist Lime
  "admire-vega": "#60a5fa", // Vega Starlight Blue
  "inari-one": "#f59e0b", // Edo Festival Gold
  "winning-ticket": "#ef4444", // Derby Passion Red
  "air-shakur": "#38bdf8", // Logic Cyan
  "eishin-flash": "#f43f5e", // Schwarzwälder Cherry
  "curren-chan": "#fb7185", // Cute Coral Pink
  "kawakami-princess": "#f472b6", // Princess Rose
  "gold-city": "#fbbf24", // Runway Champagne Gold
  "sakura-bakushin-o": "#ec4899", // Bakushin Hot Pink
  "seeking-the-pearl": "#38bdf8", // Pearl Aqua
  "shinko-windy": "#22d3ee", // Windy Cyan
  "sweep-tosho": "#c084fc", // Witch Amethyst
  "super-creek": "#60a5fa", // Gentle Ocean Blue
  "smart-falcon": "#fb7185", // Umadol Pink
  "zenno-rob-roy": "#4ade80", // Highlands Green
  "tosen-jordan": "#f472b6", // Gyaru Nail Pink
  "nakayama-festa": "#f97316", // Gambler Rust Orange
  "narita-taishin": "#2dd4bf", // Sharp Teal
  "nishino-flower": "#f9a8d4", // Petal Pink
  "haru-urara": "#fb7185", // Cherry Blossom Coral
  "bamboo-memory": "#22c55e", // Kendo Bamboo Green
  biko_pegasus: "#ef4444",
  "biko-pegasus": "#ef4444", // Hero Red
  "marvelous-sunday": "#facc15", // Marvelous Sunshine
  "matikanefukukitaru": "#fb923c", // Fortune Mandarin
  "mr-cb": "#10b981", // Triple Crown Emerald
  "meisho-doto": "#818cf8", // Shy Periwinkle
  "mejiro-dober": "#2dd4bf", // Dober Seafoam
  "nice-nature": "#ef4444", // Poinsettia Red-Green
  "king-halo": "#22c55e", // First-Rate Emerald
  "matikanetannhauser": "#f43f5e", // Mambo Mun-Mun Red
  "ikuno-dictus": "#34d399", // Glasses Mint
  "mejiro-palmer": "#38bdf8", // Escape Sky
  "daitaku-helios": "#60a5fa", // Wei-Wei Electric Blue
  "twin-turbo": "#06b6d4", // Turbo Nitrous Cyan
  "satono-diamond": "#4ade80", // Diamond Peridot Green
  "kitasan-black": "#f97316", // Festival Lantern Orange
  "sakura-chiyono-o": "#f9a8d4", // Chiyo Sakura Pink
  "sirius-symboli": "#34d399", // Sirius Star Green
  "mejiro-ardan": "#67e8f9", // Glass Aqua
  "yaeno-muteki": "#ef4444", // Martial Crimson
  "tsurumaru-tsuyoshi": "#a78bfa", // Violet
  "mejiro-bright": "#86efac", // Soft Mint
  "sakura-laurel": "#f472b6", // Laurel Blossom Pink
  "narita-top-road": "#c084fc", // Top Road Lilac
  "yamanin-zephyr": "#38bdf8", // Zephyr Breeze Blue
  "aston-machan": "#fb7185", // Mascot Crimson Pink
  "satono-crown": "#22c55e", // Crown Emerald
  "cheval-grand": "#38bdf8", // Grand Mariner Blue
  verxina: "#60a5fa", // Queen Royal Blue
  vivlos: "#22d3ee", // Resort Tropical Cyan
  "daiichi-ruby": "#e11d48", // Brilliant Ruby
  "ks-miracle": "#93c5fd", // Miracle Ice Blue
  "copano-rickey": "#facc15", // Feng Shui Lucky Yellow
  "hokko-tarumae": "#f87171", // Tomakomai Coral Red
  "wonder-acute": "#fda4af", // Soft Peach Rose
  "neo-universe": "#818cf8", // Cosmic Indigo
  "hishi-miracle": "#60a5fa", // Poolside Sky
  "tap-dance-city": "#f59e0b", // Broadway Brass
  duramente: "#ef4444", // Volcanic Crimson
  "jungle-pocket": "#f59e0b", // Roaring Amber
  "dream-journey": "#a855f7", // Twilight Violet
  orfevre: "#f59e0b", // Tyrant Sovereign Gold
  gentildonna: "#e11d48", // Donna Noble Rose
  "buena-vista": "#fb7185", // Buena Warm Rose
  "still-in-love": "#f43f5e", // Crimson Obsession
  "almond-eye": "#38bdf8", // Nine-Crown Sapphire
  "win-variation": "#34d399", // Ballet Mint
  "daring-tact": "#60a5fa", // Triple Tiara Blue
  "rhein-kraft": "#4ade80", // Kraft Clover
  "cesario": "#3b82f6", // Deep Ocean Blue
  "air-messiah": "#a78bfa", // Messiah Orchid
  "chrono-genesis": "#2dd4bf", // Genesis Turquoise
  "loves-only-you": "#f472b6", // Bouquet Pink
};

const FALLBACK_PALETTE = [
  "#3db4f2",
  "#f472b6",
  "#34d399",
  "#a78bfa",
  "#fb923c",
  "#2dd4bf",
  "#fb7185",
  "#60a5fa",
  "#facc15",
  "#c084fc",
];

export function getCharacterColor(
  slug?: string | null,
  dbColor?: string | null,
): string {
  if (dbColor && /^#[0-9a-fA-F]{6}$/.test(dbColor)) {
    return dbColor;
  }
  const cleanSlug = (slug || "").trim().toLowerCase();
  if (!cleanSlug || cleanSlug === "umamusume") {
    return "#3db4f2";
  }
  if (UMA_CHARACTER_COLORS[cleanSlug]) {
    return UMA_CHARACTER_COLORS[cleanSlug];
  }

  let hash = 0;
  for (let i = 0; i < cleanSlug.length; i++) {
    hash = (hash * 31 + cleanSlug.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length];
}
