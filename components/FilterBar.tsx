"use client";

import { useState, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import SearchBar from "./SearchBar";
import CreatorSearchSelect from "./CreatorSearchSelect";
import CharacterSearchSelect from "./CharacterSearchSelect";
import SortSelect from "./SortSelect";
import ResetFilterButton from "./ResetFilterButton";
import { usePageNavigation } from "./PageLoadingOverlay";
import SnowCapOverlay from "./SnowCapOverlay";
import { getCharacterColor } from "@/lib/character-colors";
import { useHideReadPreference } from "@/hooks/useHideReadPreference";
import rawThemesConfig from "@/config/themes.json";

interface ThemeConfigMeta {
  slug: string;
  name: string;
  category: "THEME" | "EVENT";
  emoji: string;
  colorCode: string;
}

const THEME_CONFIG_LIST = rawThemesConfig as ThemeConfigMeta[];
const THEME_META_BY_SLUG = new Map(
  THEME_CONFIG_LIST.map((t, idx) => [t.slug, { ...t, order: idx }]),
);

interface Tag {
  id: string;
  name: string;
  slug: string;
  jpName?: string | null;
  category?: "CHARACTER" | "THEME" | "EVENT" | string;
  colorCode?: string | null;
}

interface Creator {
  id: string;
  name: string;
  handle: string;
}

interface FilterBarProps {
  tags: Tag[];
  themeTags?: Tag[];
  artists: Creator[];
  translators: Creator[];
}

const FORMAT_TYPES = [
  { key: "all", label: "All Comics" },
  { key: "series", label: "📚 Series" },
  { key: "multipart", label: "🧵 Multi-Part" },
  { key: "oneshot", label: "📄 One-Shot" },
] as const;

export default function FilterBar({
  tags,
  themeTags = [],
  artists,
  translators,
}: FilterBarProps) {
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [isRollingRandom, setIsRollingRandom] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { navigate, isPending } = usePageNavigation();
  const { hideRead, toggleHideRead } = useHideReadPreference();

  const selectedTag = searchParams.get("tag") || "all";
  const selectedArtist = searchParams.get("artist") || "all";
  const selectedTranslator = searchParams.get("translator") || "all";
  const selectedSort = searchParams.get("sort") || "newest";
  const selectedType = searchParams.get("type") || "all";
  const isCubariMode = searchParams.get("mode") === "cubari";

  const orderedThemeTags = useMemo(() => {
    return [...themeTags].sort((a, b) => {
      const oa = THEME_META_BY_SLUG.get(a.slug)?.order ?? 999;
      const ob = THEME_META_BY_SLUG.get(b.slug)?.order ?? 999;
      return oa - ob || a.name.localeCompare(b.name);
    });
  }, [themeTags]);

  const allCombinedTags = useMemo(
    () => [...tags, ...orderedThemeTags],
    [tags, orderedThemeTags],
  );

  const selectedTagSlugs = useMemo(() => {
    if (!selectedTag || selectedTag === "all" || selectedTag === "untagged") {
      return [];
    }
    return selectedTag
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }, [selectedTag]);

  const selectedTagObjects = useMemo(() => {
    return selectedTagSlugs
      .map((slug) => allCombinedTags.find((t) => t.slug === slug))
      .filter((t): t is Tag => Boolean(t));
  }, [selectedTagSlugs, allCombinedTags]);

  const handleToggleTagSlug = (slug: string) => {
    const exists = selectedTagSlugs.includes(slug);
    const nextSlugs = exists
      ? selectedTagSlugs.filter((s) => s !== slug)
      : [...selectedTagSlugs, slug];
    const params = new URLSearchParams(searchParams.toString());
    if (nextSlugs.length > 0) {
      params.set("tag", nextSlugs.join(","));
    } else {
      params.delete("tag");
    }
    params.set("page", "1");
    navigate(`/?${params.toString()}`);
  };

  const activeFiltersCount = [
    selectedTag !== "all",
    selectedArtist !== "all",
    selectedTranslator !== "all",
    selectedSort !== "newest",
    selectedType !== "all",
  ].filter(Boolean).length;

  const handleSetFormatType = (typeKey: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (typeKey === "all") {
      params.delete("type");
    } else {
      params.set("type", typeKey);
    }
    params.set("page", "1");
    navigate(`/?${params.toString()}`);
  };

  const handleRemoveTagChip = (slugToRemove: string) => {
    const remaining = selectedTagObjects
      .map((t) => t.slug)
      .filter((s) => s !== slugToRemove);
    const params = new URLSearchParams(searchParams.toString());
    if (remaining.length > 0) {
      params.set("tag", remaining.join(","));
    } else {
      params.delete("tag");
    }
    params.set("page", "1");
    navigate(`/?${params.toString()}`);
  };

  const handleRandomComic = async () => {
    if (isRollingRandom) return;
    setIsRollingRandom(true);
    try {
      const apiParams = new URLSearchParams();
      for (const key of ["q", "tag", "artist", "translator", "type"]) {
        const val = searchParams.get(key);
        if (val && val !== "all") apiParams.set(key, val);
      }
      const res = await fetch(`/api/random?${apiParams.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (data.origId) {
          const readerParams = new URLSearchParams(searchParams.toString());
          if (data.tlTweetId) readerParams.set("tl", data.tlTweetId);
          router.push(`/post/${data.origId}?${readerParams.toString()}`, {
            scroll: false,
          });
        }
      }
    } catch (err) {
      console.error("Failed to roll random comic:", err);
    } finally {
      setIsRollingRandom(false);
    }
  };

  return (
    <div
      className={`xmas-filter-bar relative bg-[#0f1724]/65 backdrop-blur-md border border-[#1e2d42] rounded-[1.25rem] p-3 sm:p-5 mb-6 sm:mb-8 shadow-[0_8px_30px_rgba(0,0,0,0.3)] hover:shadow-[0_8px_30px_rgba(61,180,242,0.1)] hover:border-[#3db4f2]/30 transition-all duration-300 z-20 ${
        isPending
          ? "opacity-50 pointer-events-none scale-[0.99]"
          : "opacity-100 scale-100"
      }`}
    >
      {/* Subtle White Snow Caps On Top Corners in Christmas Mode */}
      <SnowCapOverlay />
      <div className="absolute inset-0 rounded-[1.25rem] pointer-events-none shadow-[inset_0_1px_1px_rgba(255,255,255,0.05)]" />

      {/* Mobile Top Row: Search Input + Random + Filter Toggle */}
      <div className="flex items-center gap-2 sm:hidden relative z-10">
        <div className="flex-1">
          <SearchBar />
        </div>

        {!isCubariMode && (
          <>
            <button
              type="button"
              disabled={isRollingRandom}
              onClick={handleRandomComic}
              className="h-10 w-10 rounded-xl border border-[#523d1b] bg-linear-to-b from-[#251e12] to-[#17130b] text-amber-300 flex items-center justify-center shrink-0 active:scale-95 cursor-pointer"
              title="Random Comic Gacha!"
            >
              <span className={isRollingRandom ? "animate-spin" : ""}>🎲</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMobileFilterOpen(!isMobileFilterOpen)}
              className={`h-10 px-3 rounded-xl border font-black text-[11px] tracking-wide flex items-center gap-1.5 transition-all duration-300 shrink-0 cursor-pointer active:scale-95 ${
                activeFiltersCount > 0 || isMobileFilterOpen
                  ? "bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white border-transparent shadow-[0_0_15px_rgba(61,180,242,0.4)]"
                  : "bg-[#0a111a] text-[#8ba0b2] border-[#27364b] hover:text-white hover:border-[#3db4f2]/50"
              }`}
            >
              <svg
                className={`w-4 h-4 transition-transform duration-300 ${isMobileFilterOpen ? "rotate-180" : ""}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                  d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
                />
              </svg>
              <span>FILTERS</span>
              {activeFiltersCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-white text-[#2563eb] text-[10px] flex items-center justify-center font-black shadow-inner">
                  {activeFiltersCount}
                </span>
              )}
            </button>
          </>
        )}
      </div>

      {/* Main Filter Dropdowns Grid */}
      <div
        className={`${
          isMobileFilterOpen ? "grid" : "hidden sm:grid"
        } grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_1.15fr_auto] gap-3.5 items-end pt-4 sm:pt-0 mt-4 sm:mt-0 border-t sm:border-t-0 border-[#1e2d42]/60 relative z-10`}
      >
        <div className="hidden sm:block">
          <SearchBar />
        </div>

        {!isCubariMode && (
          <div className="flex flex-col gap-1.5 flex-1 min-w-42 group">
            <label className="text-[10px] font-black tracking-widest text-[#64748b] uppercase group-focus-within:text-[#3db4f2] transition-colors drop-shadow-sm">
              Character(s)
            </label>
            <CharacterSearchSelect tags={tags} selectedSlug={selectedTag} />
          </div>
        )}

        {!isCubariMode && (
          <div className="flex flex-col gap-1.5 flex-1 min-w-42 group">
            <label className="text-[10px] font-black tracking-widest text-[#64748b] uppercase group-focus-within:text-[#3db4f2] transition-colors drop-shadow-sm">
              Original Artist
            </label>
            <CreatorSearchSelect
              paramKey="artist"
              label="Any Artist"
              creators={artists}
              selectedHandle={selectedArtist}
              lazyLoad
            />
          </div>
        )}

        {!isCubariMode && (
          <div className="flex flex-col gap-1.5 flex-1 min-w-42 group">
            <label className="text-[10px] font-black tracking-widest text-[#64748b] uppercase group-focus-within:text-[#3db4f2] transition-colors drop-shadow-sm">
              Translator
            </label>
            <CreatorSearchSelect
              paramKey="translator"
              label="Any Translator"
              creators={translators}
              selectedHandle={selectedTranslator}
            />
          </div>
        )}

        {!isCubariMode && (
          <div className="group">
            <SortSelect />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 sm:pt-0">
          {!isCubariMode && (
            <button
              type="button"
              disabled={isRollingRandom}
              onClick={handleRandomComic}
              className="hidden sm:inline-flex h-10 px-3.5 rounded-lg border border-[#523d1b] hover:border-[#f59e0b] bg-linear-to-b from-[#251e12] to-[#17130b] text-amber-200 hover:text-white text-xs font-bold items-center gap-1.5 transition-all shadow-sm hover:shadow-[0_0_15px_rgba(245,158,11,0.25)] active:scale-95 cursor-pointer"
              title="Open a random comic matching your active filters"
            >
              <span className={isRollingRandom ? "animate-spin" : ""}>🎲</span>
              <span>Random</span>
            </button>
          )}
          <ResetFilterButton />
        </div>
      </div>

      {/* Sub-bar: Format Type Segmented Pills + Active Multi-Character Chips */}
      {!isCubariMode && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 mt-3 border-t border-[#1e2d42]/60 relative z-0">
          <div className="flex items-center gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden scrollbar-none">
            {FORMAT_TYPES.map((ft) => {
              const active = selectedType === ft.key;
              return (
                <button
                  key={ft.key}
                  type="button"
                  onClick={() => handleSetFormatType(ft.key)}
                  className={`px-3 py-1 rounded-full text-[11px] font-black tracking-wide transition-all shrink-0 cursor-pointer border ${
                    active
                      ? ft.key === "series"
                        ? "bg-[#f59e0b]/20 border-[#f59e0b]/60 text-[#fbbf24] shadow-[0_0_12px_rgba(245,158,11,0.2)]"
                        : ft.key === "multipart"
                          ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]"
                          : "bg-[#3db4f2]/20 border-[#3db4f2]/60 text-[#3db4f2] shadow-[0_0_12px_rgba(61,180,242,0.2)]"
                      : "bg-[#0b1622]/80 border-[#1e2d42] text-[#8ba0b2] hover:text-white hover:border-[#2d4361]"
                  }`}
                >
                  {ft.label}
                </button>
              );
            })}

            {/* Hide Read Comics Local Toggle */}
            <button
              type="button"
              onClick={toggleHideRead}
              className={`px-3 py-1 rounded-full text-[11px] font-black tracking-wide transition-all shrink-0 cursor-pointer border flex items-center gap-1 ${
                hideRead
                  ? "bg-violet-500/25 border-violet-400/65 text-violet-100 shadow-[0_0_12px_rgba(139,92,246,0.25)]"
                  : "bg-[#0b1622]/80 border-[#1e2d42] text-[#8ba0b2] hover:text-white hover:border-[#2d4361]"
              }`}
              title="Hide comics you have already opened"
            >
              <span>{hideRead ? "🙈" : "👁️"}</span>
              <span>{hideRead ? "Hiding Read" : "Hide Read"}</span>
            </button>
          </div>

          {/* Active Selected Character Chips (especially handy for 2+ AND filtering) */}
          {selectedTagObjects.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedTagObjects.length > 1 && (
                <span className="text-[10px] font-black uppercase tracking-wider text-[#64748b] mr-0.5">
                  Match All:
                </span>
              )}
              {selectedTagObjects.map((t) => {
                const meta = THEME_META_BY_SLUG.get(t.slug);
                const accent =
                  meta?.colorCode || getCharacterColor(t.slug, t.colorCode);
                return (
                  <button
                    key={t.slug}
                    type="button"
                    onClick={() => handleRemoveTagChip(t.slug)}
                    style={{
                      backgroundColor: `${accent}20`,
                      borderColor: `${accent}55`,
                      color: accent,
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold hover:brightness-125 transition cursor-pointer"
                    title={`Remove ${t.name} filter`}
                  >
                    {meta?.emoji && <span>{meta.emoji}</span>}
                    <span>{t.name}</span>
                    <span className="text-[10px] opacity-75">✕</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Theme & Event Quick-Chip Bar */}
      {!isCubariMode && orderedThemeTags.length > 0 && (
        <div className="flex items-center gap-1.5 pt-2.5 mt-2.5 border-t border-[#1e2d42]/50 overflow-x-auto [&::-webkit-scrollbar]:hidden scrollbar-none relative z-0">
          <span className="text-[9px] font-black uppercase tracking-widest text-[#647b93] shrink-0 mr-0.5">
            Themes:
          </span>
          {orderedThemeTags.map((t) => {
            const meta = THEME_META_BY_SLUG.get(t.slug);
            const active = selectedTagSlugs.includes(t.slug);
            const accent = meta?.colorCode || t.colorCode || "#3db4f2";
            return (
              <button
                key={t.slug}
                type="button"
                onClick={() => handleToggleTagSlug(t.slug)}
                style={
                  active
                    ? {
                        backgroundColor: `${accent}2b`,
                        borderColor: `${accent}99`,
                        color: "#ffffff",
                        boxShadow: `0 0 12px ${accent}33`,
                      }
                    : undefined
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition-all shrink-0 cursor-pointer border ${
                  active
                    ? ""
                    : "bg-[#0a1320]/80 border-[#1e2d42] text-[#94adc6] hover:text-white hover:border-white/25"
                }`}
                title={`Filter by ${t.name}`}
              >
                {meta?.emoji && <span className="text-xs leading-none">{meta.emoji}</span>}
                <span>{t.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
