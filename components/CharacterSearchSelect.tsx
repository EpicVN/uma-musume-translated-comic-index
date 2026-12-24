"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { usePageNavigation } from "./PageLoadingOverlay";
import { getCharacterColor } from "@/lib/character-colors";

interface Tag {
  id: string;
  name: string;
  slug: string;
  jpName?: string | null;
  colorCode?: string | null;
}

interface CharacterConfigEntry {
  slug: string;
  name: string;
  jp: string;
  aliases?: string[];
}

// Lazily loaded only when the user actually opens the Character dropdown (saves 44KB on initial page load!)
let cachedCharacterAliasMap: Map<string, string[]> | null = null;
let aliasMapPromise: Promise<Map<string, string[]>> | null = null;

function loadCharacterAliasMap(): Promise<Map<string, string[]>> {
  if (cachedCharacterAliasMap) return Promise.resolve(cachedCharacterAliasMap);
  if (!aliasMapPromise) {
    aliasMapPromise = import("@/config/characters.json").then((mod) => {
      const list = (mod.default || mod) as CharacterConfigEntry[];
      const map = new Map<string, string[]>();
      for (const c of list) {
        const terms = [c.jp, ...(c.aliases || [])]
          .filter(Boolean)
          .map((s) => s.toLowerCase());
        map.set(c.slug, terms);
      }
      cachedCharacterAliasMap = map;
      return map;
    });
  }
  return aliasMapPromise;
}

interface CharacterSearchSelectProps {
  tags: Tag[];
  selectedSlug: string; // Can be "all", "untagged", or comma-separated slugs "gold-ship,mejiro-mcqueen"
}

export default function CharacterSearchSelect({
  tags,
  selectedSlug,
}: CharacterSearchSelectProps) {
  const searchParams = useSearchParams();
  const { navigate, isPending } = usePageNavigation();

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [aliasMap, setAliasMap] = useState<Map<string, string[]> | null>(
    () => cachedCharacterAliasMap,
  );
  const containerRef = useRef<HTMLDivElement>(null);

  const handleToggleOpen = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen && !aliasMap) {
      loadCharacterAliasMap().then((map) => setAliasMap(map));
    }
  };

  const selectedSlugs = useMemo(() => {
    if (!selectedSlug || selectedSlug === "all" || selectedSlug === "untagged") {
      return [];
    }
    return selectedSlug
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }, [selectedSlug]);

  const activeTags = useMemo(
    () =>
      selectedSlugs
        .map((slug) => tags.find((t) => t.slug === slug))
        .filter((t): t is Tag => Boolean(t)),
    [selectedSlugs, tags],
  );

  const filteredTags = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return tags;
    return tags.filter((t) => {
      if (t.name.toLowerCase().includes(q)) return true;
      if (t.jpName && t.jpName.toLowerCase().includes(q)) return true;
      if (t.slug.toLowerCase().includes(q)) return true;
      const aliases = aliasMap?.get(t.slug);
      return aliases ? aliases.some((a) => a.includes(q)) : false;
    });
  }, [tags, query, aliasMap]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const applyTagParam = (nextValue: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (nextValue && nextValue !== "all") {
      params.set("tag", nextValue);
    } else {
      params.delete("tag");
    }
    params.set("page", "1");
    navigate(`/?${params.toString()}`);
  };

  const handleToggleCharacter = (slug: string) => {
    if (slug === "all") {
      applyTagParam(null);
      setIsOpen(false);
      setQuery("");
      return;
    }

    if (slug === "untagged") {
      applyTagParam("untagged");
      setIsOpen(false);
      setQuery("");
      return;
    }

    const exists = selectedSlugs.includes(slug);
    const nextSlugs = exists
      ? selectedSlugs.filter((s) => s !== slug)
      : [...selectedSlugs, slug];

    applyTagParam(nextSlugs.length > 0 ? nextSlugs.join(",") : null);
    setQuery("");
  };

  const buttonSummary = useMemo(() => {
    if (selectedSlug === "untagged") return "🏷️ Untagged Comics";
    if (activeTags.length === 0) return "Any Character";
    if (activeTags.length === 1) return activeTags[0].name;
    return `${activeTags[0].name} +${activeTags.length - 1}`;
  }, [selectedSlug, activeTags]);

  return (
    <div className="relative w-full" ref={containerRef}>
      <button
        type="button"
        disabled={isPending}
        onClick={handleToggleOpen}
        className="w-full h-10 px-3 rounded-lg bg-[#0b1622] border border-[#27364b] hover:border-[#3db4f2]/70 text-left text-xs text-white flex items-center justify-between transition focus:outline-none focus:border-[#3db4f2] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        <span className="flex items-center gap-2 truncate pr-2">
          {activeTags.length === 1 && (
            <span
              style={{
                backgroundColor: getCharacterColor(
                  activeTags[0].slug,
                  activeTags[0].colorCode,
                ),
              }}
              className="w-2 h-2 rounded-full shrink-0"
            />
          )}
          <span className="truncate">{buttonSummary}</span>
        </span>
        <span className="text-[#8ba0b2] text-[10px] shrink-0">▼</span>
      </button>

      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-[#0b1622] border border-[#27364b] rounded-xl shadow-2xl overflow-hidden min-w-64">
          <div className="p-2 border-b border-[#1e2d42] space-y-1.5">
            <input
              type="text"
              autoFocus
              disabled={isPending}
              placeholder="Search EN, JP, or alias (e.g. Golshi, ゴルシ)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md bg-[#151f2e] border border-[#27364b] text-xs text-white placeholder-[#5a6f82] focus:outline-none focus:border-[#3db4f2] disabled:opacity-50"
            />
            <div className="flex items-center justify-between px-0.5 text-[10px] text-[#64748b]">
              <span>Tip: Select 2+ for pair/group (AND)</span>
              {selectedSlugs.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleToggleCharacter("all")}
                  className="text-[#3db4f2] hover:underline font-bold cursor-pointer"
                >
                  Clear ({selectedSlugs.length})
                </button>
              )}
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto py-1 divide-y divide-[#1e2d42]/40 text-xs">
            <div
              onClick={() => !isPending && handleToggleCharacter("all")}
              className={`px-3 py-2 cursor-pointer transition hover:bg-[#151f2e] hover:text-[#3db4f2] ${
                !selectedSlug || selectedSlug === "all"
                  ? "text-[#3db4f2] font-bold bg-[#151f2e]/60"
                  : "text-[#8ba0b2]"
              }`}
            >
              Any Character
            </div>

            <div
              onClick={() => !isPending && handleToggleCharacter("untagged")}
              className={`px-3 py-2 cursor-pointer transition hover:bg-[#151f2e] flex items-center justify-between gap-2 ${
                selectedSlug === "untagged"
                  ? "text-rose-400 font-bold bg-[#151f2e]/60"
                  : "text-rose-400/80"
              }`}
            >
              <span className="truncate">🏷️ Untagged Comics</span>
              <span className="text-[10px] shrink-0 opacity-70">
                Needs Tagging
              </span>
            </div>

            {filteredTags.length === 0 ? (
              <div className="px-3 py-4 text-center text-[#5a6f82] text-xs">
                No character found
              </div>
            ) : (
              filteredTags.map((tag) => {
                const isSelected = selectedSlugs.includes(tag.slug);
                const dotColor = getCharacterColor(tag.slug, tag.colorCode);
                return (
                  <div
                    key={tag.id}
                    onClick={() => !isPending && handleToggleCharacter(tag.slug)}
                    className={`px-3 py-2 cursor-pointer transition hover:bg-[#151f2e] flex items-center justify-between gap-2 ${
                      isSelected
                        ? "text-white font-bold bg-[#151f2e]/90"
                        : "text-zinc-200"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        style={{ backgroundColor: dotColor }}
                        className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs"
                      />
                      <span className="truncate">{tag.name}</span>
                      {isSelected && (
                        <span className="text-[#3db4f2] text-xs shrink-0">
                          ✓
                        </span>
                      )}
                    </div>
                    {tag.jpName && (
                      <span className="text-[10px] text-[#5a6f82] shrink-0">
                        {tag.jpName}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
