"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import SnowCapOverlay from "@/components/SnowCapOverlay";

export interface CharacterDirectoryItem {
  id: string;
  slug: string;
  name: string;
  jpName: string | null;
  colorMain: string;
  colorSub: string;
  thumbImg: string | null;
  fallbackCoverImg: string | null;
  category: "umamusume" | "staff";
  birthMonth: number | null;
  birthDay: number | null;
  aliases: string[];
  comicCount: number;
}

interface CharacterDirectoryClientProps {
  characters: CharacterDirectoryItem[];
}

type CategoryTab = "all" | "umamusume" | "staff" | "top20";
type SortOption = "popular" | "az" | "birthday";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function getDaysUntilBirthday(
  month: number | null,
  day: number | null,
  todayMonth: number,
  todayDay: number,
): number {
  if (!month || !day) return 999;
  const thisYear = 2026;
  const today = new Date(thisYear, todayMonth - 1, todayDay).getTime();
  let target = new Date(thisYear, month - 1, day).getTime();
  if (target < today) {
    target = new Date(thisYear + 1, month - 1, day).getTime();
  }
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function formatBirthday(month: number | null, day: number | null): string | null {
  if (!month || !day) return null;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${months[month - 1]} ${day}`;
}

export default function CharacterDirectoryClient({
  characters,
}: CharacterDirectoryClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [categoryTab, setCategoryTab] = useState<CategoryTab>("all");
  const [sortBy, setSortBy] = useState<SortOption>("popular");
  const [activeLetter, setActiveLetter] = useState<string | null>(null);
  const [pairMode, setPairMode] = useState(false);
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [compactGrid, setCompactGrid] = useState(false);

  const todayInfo = useMemo(() => {
    const now = new Date();
    return { month: now.getMonth() + 1, day: now.getDate() };
  }, []);

  const counts = useMemo(() => {
    const uma = characters.filter((c) => c.category === "umamusume").length;
    const staff = characters.filter((c) => c.category === "staff").length;
    return { all: characters.length, uma, staff };
  }, [characters]);

  const topRankMap = useMemo(() => {
    const sorted = [...characters]
      .sort((a, b) => b.comicCount - a.comicCount)
      .slice(0, 3);
    const map = new Map<string, number>();
    sorted.forEach((c, idx) => {
      if (c.comicCount > 0) map.set(c.slug, idx + 1);
    });
    return map;
  }, [characters]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();

    let list = characters.filter((c) => {
      if (categoryTab === "umamusume" && c.category !== "umamusume") return false;
      if (categoryTab === "staff" && c.category !== "staff") return false;
      if (activeLetter && !c.name.toUpperCase().startsWith(activeLetter)) {
        return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        Boolean(c.jpName && c.jpName.toLowerCase().includes(q)) ||
        c.slug.toLowerCase().includes(q) ||
        c.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });

    list = [...list].sort((a, b) => {
      if (sortBy === "az") return a.name.localeCompare(b.name);
      if (sortBy === "birthday") {
        const da = getDaysUntilBirthday(
          a.birthMonth,
          a.birthDay,
          todayInfo.month,
          todayInfo.day,
        );
        const db = getDaysUntilBirthday(
          b.birthMonth,
          b.birthDay,
          todayInfo.month,
          todayInfo.day,
        );
        return da - db || b.comicCount - a.comicCount;
      }
      return b.comicCount - a.comicCount || a.name.localeCompare(b.name);
    });

    if (categoryTab === "top20") {
      list = list.slice(0, 20);
    }

    return list;
  }, [characters, query, categoryTab, sortBy, activeLetter, todayInfo]);

  const selectedCharacters = useMemo(
    () =>
      selectedSlugs
        .map((s) => characters.find((c) => c.slug === s))
        .filter((c): c is CharacterDirectoryItem => Boolean(c)),
    [selectedSlugs, characters],
  );

  const togglePairSlug = (slug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  };

  const handleViewPairComics = () => {
    if (selectedSlugs.length === 0) return;
    router.push(`/?tag=${encodeURIComponent(selectedSlugs.join(","))}`);
  };

  const categoryTabs: {
    key: CategoryTab;
    label: string;
    mobileLabel: string;
    icon: string;
    badge: number;
  }[] = [
    { key: "all", label: "All Roster", mobileLabel: "All", icon: "✨", badge: counts.all },
    { key: "umamusume", label: "Umamusume", mobileLabel: "Umas", icon: "🏇", badge: counts.uma },
    { key: "staff", label: "Tracen Staff", mobileLabel: "Staff", icon: "🏫", badge: counts.staff },
    { key: "top20", label: "Top 20", mobileLabel: "Top 20", icon: "👑", badge: 20 },
  ];

  return (
    <div className="space-y-4 sm:space-y-6 pb-28">
      {/* ================= COMPACT MOBILE-FIRST + DESKTOP TOOLBAR ================= */}
      <div className="relative">
        <SnowCapOverlay />
        <motion.section
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          className="xmas-filter-bar relative bg-[#0f1928]/85 backdrop-blur-xl border border-[#223552] rounded-2xl sm:rounded-3xl p-3 sm:p-5 shadow-[0_12px_36px_rgba(0,0,0,0.35)] overflow-hidden"
        >
        <div
          className="absolute -top-12 -right-12 w-52 h-52 rounded-full opacity-12 blur-2xl pointer-events-none"
          style={{
            background: "linear-gradient(135deg, #f472b6 0%, #34d399 100%)",
          }}
        />

        <div className="relative z-10 flex flex-col gap-3 sm:gap-4">
          {/* Top Row: Ribbon Heading + Search + Pair/Sort */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-4">
            {/* Pink Horseshoe Ribbon Banner */}
            <div className="flex items-center justify-between lg:justify-start gap-2.5">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="relative inline-flex items-center gap-1.5 sm:gap-2 pl-3 sm:pl-4 pr-5 sm:pr-6 py-1 sm:py-1.5 rounded-l-full bg-linear-to-r from-[#ec4899] via-[#f472b6] to-[#fb7185] text-white shadow-[0_4px_16px_rgba(236,72,153,0.35)] [clip-path:polygon(0_0,100%_0,93%_100%,0_100%)]">
                    <span className="text-sm sm:text-base leading-none">Ω</span>
                    <span className="text-xs sm:text-base font-black italic tracking-wide uppercase">
                      Umamusume Roster
                    </span>
                  </div>
                  <span className="px-2.5 py-0.5 sm:py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] sm:text-xs font-black">
                    {filtered.length}
                    <span className="hidden sm:inline"> Characters</span>
                  </span>
                </div>
                <p className="hidden sm:block text-xs text-[#8ba0b2] pl-1">
                  Pick your favorite Uma to browse her translated comics, or use{" "}
                  <span className="text-pink-300 font-bold">Pair Filter</span>{" "}
                  for duo &amp; group stories.
                </p>
              </div>
            </div>

            {/* Search + Pair (Single compact row on mobile!) + Sort */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 sm:gap-2.5">
              {/* Row 1 on mobile: Search + Pair Mode button side-by-side */}
              <div className="flex items-center gap-2 flex-1 sm:flex-initial">
                <div className="relative flex-1 sm:w-56 md:w-64">
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      if (activeLetter) setActiveLetter(null);
                    }}
                    placeholder="Search Uma, JP, alias..."
                    className="h-9 sm:h-10 w-full pl-8 sm:pl-9 pr-8 rounded-full bg-[#09121e] border border-[#273c5c] focus:border-[#f472b6] text-xs font-semibold text-white placeholder-[#64748b] focus:outline-none transition-colors shadow-inner"
                  />
                  <span className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 text-xs text-[#f472b6] pointer-events-none">
                    🔍
                  </span>
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-white flex items-center justify-center cursor-pointer"
                      aria-label="Clear search"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* Pair / Group Mode Button */}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    setPairMode((v) => !v);
                    setSelectedSlugs([]);
                  }}
                  className={`h-9 sm:h-10 px-3 sm:px-4 rounded-full border text-[11px] sm:text-xs font-black tracking-wide transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                    pairMode
                      ? "bg-linear-to-r from-[#ec4899] to-[#f43f5e] border-pink-300 text-white shadow-[0_0_18px_rgba(236,72,153,0.4)]"
                      : "bg-[#09121e] border-[#273c5c] hover:border-pink-400/70 text-pink-200 hover:text-white"
                  }`}
                >
                  <span>{pairMode ? "💞" : "🤝"}</span>
                  <span>{pairMode ? "Pair ON" : "Pair"}</span>
                </motion.button>
              </div>

              {/* Sort Pill Switcher + Desktop Grid Toggle */}
              <div className="flex items-center justify-between sm:justify-start gap-2">
                <div className="flex items-center p-0.5 sm:p-1 rounded-full bg-[#09121e] border border-[#243754] flex-1 sm:flex-initial">
                  {(
                    [
                      { key: "popular", label: "🔥 Popular" },
                      { key: "az", label: "A–Z" },
                      { key: "birthday", label: "🎂 B-Day" },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => {
                        setSortBy(s.key);
                        if (s.key !== "az") setActiveLetter(null);
                      }}
                      className={`relative flex-1 sm:flex-initial px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-black transition-colors cursor-pointer text-center ${
                        sortBy === s.key
                          ? "text-white"
                          : "text-[#8ba0b2] hover:text-white"
                      }`}
                    >
                      {sortBy === s.key && (
                        <motion.span
                          layoutId="umaSortPill"
                          transition={{
                            type: "spring",
                            stiffness: 420,
                            damping: 30,
                          }}
                          className="absolute inset-0 rounded-full bg-linear-to-r from-[#3db4f2] to-[#2563eb] shadow-[0_0_10px_rgba(61,180,242,0.4)]"
                        />
                      )}
                      <span className="relative z-10">{s.label}</span>
                    </button>
                  ))}
                </div>

                {/* Density Toggle (Desktop) */}
                <button
                  type="button"
                  onClick={() => setCompactGrid((v) => !v)}
                  className="hidden md:inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#09121e] border border-[#243754] hover:border-[#3db4f2] text-xs text-[#94a3b8] hover:text-white transition cursor-pointer shrink-0"
                  title={
                    compactGrid
                      ? "Switch to Large Portrait Cards"
                      : "Switch to Compact Grid"
                  }
                >
                  {compactGrid ? "⊞" : "▦"}
                </button>
              </div>
            </div>
          </div>

          {/* Second Row: Category Tabs (Single scrollable row on mobile) */}
          <div className="flex items-center justify-between gap-2.5 pt-2.5 sm:pt-3 border-t border-[#1e2d42]/80">
            <div className="flex items-center gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden scrollbar-none py-0.5 w-full sm:w-auto">
              {categoryTabs.map((tab) => {
                const active = categoryTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      setCategoryTab(tab.key);
                      setActiveLetter(null);
                    }}
                    className={`relative px-3 sm:px-3.5 py-1.5 rounded-full text-[11px] sm:text-xs font-black transition-colors shrink-0 cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? "text-white"
                        : "text-[#8ba0b2] hover:text-white bg-[#09121e]/70 border border-[#1e2d42]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="umaCategoryPill"
                        transition={{
                          type: "spring",
                          stiffness: 400,
                          damping: 30,
                        }}
                        className="absolute inset-0 rounded-full bg-linear-to-r from-[#10b981] to-[#059669] shadow-[0_0_14px_rgba(16,185,129,0.35)]"
                      />
                    )}
                    <span className="relative z-10">{tab.icon}</span>
                    <span className="relative z-10 sm:hidden">
                      {tab.mobileLabel}
                    </span>
                    <span className="relative z-10 hidden sm:inline">
                      {tab.label}
                    </span>
                    <span
                      className={`relative z-10 px-1.5 py-0.5 rounded-full text-[9px] sm:text-[10px] ${
                        active
                          ? "bg-black/25 text-white"
                          : "bg-white/5 text-[#64748b]"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            {pairMode && (
              <span className="hidden md:inline text-[11px] font-bold text-pink-300 shrink-0">
                ✨ Tap 2+ Umas below to filter pair / group comics
              </span>
            )}
          </div>

          {/* A–Z Jump Strip: Single swipeable row on mobile, wrapped on desktop */}
          <AnimatePresence>
            {sortBy === "az" && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-1 pt-2.5 border-t border-[#1e2d42]/60 overflow-x-auto [&::-webkit-scrollbar]:hidden scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setActiveLetter(null)}
                    className={`px-3 sm:px-2.5 h-8 sm:h-7 rounded-lg text-[10px] font-black transition cursor-pointer shrink-0 ${
                      activeLetter === null
                        ? "bg-[#f472b6] text-white"
                        : "bg-[#09121e] text-[#8ba0b2] hover:text-white"
                    }`}
                  >
                    ALL
                  </button>
                  {LETTERS.map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() =>
                        setActiveLetter((prev) => (prev === l ? null : l))
                      }
                      className={`min-w-8 h-8 sm:min-w-7 sm:h-7 rounded-lg text-[11px] sm:text-[10px] font-black transition cursor-pointer shrink-0 ${
                        activeLetter === l
                          ? "bg-[#3db4f2] text-white shadow-sm"
                          : "bg-[#09121e] text-[#8ba0b2] hover:text-white hover:bg-[#152336]"
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        </motion.section>
      </div>

      {/* ================= DARK-HARMONY UMA PORTRAIT CARD GRID ================= */}
      {filtered.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center py-16 sm:py-20 bg-[#0f1928]/70 rounded-3xl border border-[#243754]"
        >
          <div className="text-4xl mb-3">🥕</div>
          <p className="text-base font-black text-white">
            No Umamusume matched &quot;{query || activeLetter}&quot;
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setActiveLetter(null);
              setCategoryTab("all");
            }}
            className="mt-4 px-5 py-2 rounded-full bg-linear-to-r from-[#ec4899] to-[#f43f5e] text-white text-xs font-black uppercase tracking-wider cursor-pointer hover:brightness-110 transition"
          >
            Show All Characters
          </button>
        </motion.div>
      ) : (
        <div
          className={`grid gap-2.5 sm:gap-4 md:gap-5 ${
            compactGrid
              ? "grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7"
              : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
          }`}
        >
          {filtered.map((char, index) => {
            const isSelected = selectedSlugs.includes(char.slug);
            const rank = topRankMap.get(char.slug);
            const isBirthdayToday =
              char.birthMonth === todayInfo.month &&
              char.birthDay === todayInfo.day;
            const bdayStr = formatBirthday(char.birthMonth, char.birthDay);

            const cardVisual = (
              <motion.div
                initial={
                  index < 24 ? { opacity: 0, y: 14, scale: 0.96 } : false
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{
                  type: "spring",
                  stiffness: 340,
                  damping: 25,
                  delay: index < 24 ? index * 0.018 : 0,
                }}
                whileTap={{ scale: 0.96 }}
                style={{
                  borderColor: isSelected ? "#ec4899" : `${char.colorMain}cc`,
                  boxShadow: isSelected
                    ? `0 0 0 2.5px #ec489999, 0 12px 28px -6px ${char.colorMain}77`
                    : `0 6px 18px -8px ${char.colorMain}44`,
                }}
                className="group relative flex flex-col w-full rounded-2xl sm:rounded-[1.25rem] overflow-hidden border-2 bg-[#111c2d] transition-all duration-300 [@media(hover:hover)]:hover:-translate-y-1.5 [@media(hover:hover)]:hover:shadow-[0_14px_30px_rgba(0,0,0,0.45)] select-none"
              >
                {/* 1. EYE-FRIENDLY MISTY PASTEL PORTRAIT CANVAS (Zero harsh pure-white glare!) */}
                <div
                  style={{
                    background: `linear-gradient(160deg, ${char.colorMain}48 0%, #cfdbe9 48%, ${char.colorSub}45 100%)`,
                  }}
                  className="relative aspect-[4/4.2] w-full overflow-hidden"
                >
                  {/* Soft dusk tint to keep contrast gentle on OLED dark screens */}
                  <div className="absolute inset-0 bg-[#0b1622]/[0.07] pointer-events-none" />

                  {/* Subtle Diagonal Turf Stripe Texture */}
                  <div
                    className="absolute inset-0 opacity-30 pointer-events-none"
                    style={{
                      backgroundImage: `repeating-linear-gradient(-45deg, transparent 0px, transparent 10px, ${char.colorMain}1c 10px, ${char.colorMain}1c 20px)`,
                    }}
                  />

                  {/* Gentle Halo behind Uma */}
                  <div className="absolute inset-x-4 top-4 bottom-0 rounded-t-full bg-[#edf3fa]/55 blur-xl pointer-events-none" />

                  {/* Character Portrait Image */}
                  {char.thumbImg ? (
                    <div className="absolute inset-0 flex items-end justify-center pt-1.5 px-1 transition-transform duration-300 ease-out [@media(hover:hover)]:group-hover:scale-[1.08] [@media(hover:hover)]:group-hover:-translate-y-1">
                      <Image
                        src={char.thumbImg}
                        alt={char.name}
                        fill
                        sizes="(max-width: 640px) 46vw, (max-width: 1024px) 24vw, 18vw"
                        loading={index < 12 ? "eager" : "lazy"}
                        priority={index < 6}
                        referrerPolicy="no-referrer"
                        unoptimized
                        className="object-contain object-bottom drop-shadow-[0_6px_12px_rgba(11,22,34,0.28)]"
                      />
                    </div>
                  ) : char.fallbackCoverImg ? (
                    <div className="absolute inset-0 transition-transform duration-500 ease-out [@media(hover:hover)]:group-hover:scale-105">
                      <Image
                        src={char.fallbackCoverImg}
                        alt={char.name}
                        fill
                        sizes="(max-width: 640px) 46vw, 22vw"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        unoptimized
                        className="object-cover object-top"
                      />
                      <span className="absolute bottom-2 left-2 z-10 px-1.5 py-0.5 rounded-md bg-[#0b1622]/75 text-white text-[8px] font-black uppercase tracking-wider backdrop-blur-xs">
                        Manga Art
                      </span>
                    </div>
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <div
                        style={{
                          backgroundColor: `${char.colorMain}25`,
                          borderColor: `${char.colorMain}80`,
                          color: char.colorMain,
                        }}
                        className="w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 flex items-center justify-center text-2xl font-black shadow-inner"
                      >
                        Ω
                      </div>
                    </div>
                  )}

                  {/* Glossy Shine Sweep (Pointer hover devices only) */}
                  <div className="hidden [@media(hover:hover)]:block absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-in-out bg-linear-to-r from-transparent via-white/30 to-transparent pointer-events-none z-20" />

                  {/* Top-Left Badge: Picked / Birthday / Top 3 Rank */}
                  <div className="absolute top-1.5 sm:top-2 left-1.5 sm:left-2 z-20 flex flex-col gap-1">
                    {isSelected && (
                      <motion.span
                        initial={{ scale: 0, rotate: -12 }}
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{
                          type: "spring",
                          stiffness: 500,
                          damping: 20,
                        }}
                        className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#ec4899] text-white text-[9px] sm:text-[10px] font-black shadow-md"
                      >
                        ✓ Picked
                      </motion.span>
                    )}

                    {isBirthdayToday ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-linear-to-r from-[#f59e0b] to-[#ec4899] text-white text-[9px] font-black shadow-md animate-bounce">
                        🎂 Today!
                      </span>
                    ) : sortBy === "popular" && rank && !isSelected ? (
                      <span
                        className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-black shadow-md ${
                          rank === 1
                            ? "bg-linear-to-r from-[#fbbf24] to-[#f59e0b] text-slate-950"
                            : rank === 2
                              ? "bg-slate-700 text-white border border-white/20"
                              : "bg-amber-800 text-amber-100 border border-amber-400/30"
                        }`}
                      >
                        {rank === 1 ? "👑 #1" : rank === 2 ? "🥈 #2" : "🥉 #3"}
                      </span>
                    ) : sortBy === "birthday" && bdayStr ? (
                      <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-[#0b1622]/80 backdrop-blur-sm text-amber-200 border border-white/15 text-[9px] font-black shadow-sm">
                        🎂 {bdayStr}
                      </span>
                    ) : null}
                  </div>

                  {/* Top-Right Frosted Dark Comic Count Pill (Soft on eyes, crisp legibility) */}
                  <div className="absolute top-1.5 sm:top-2 right-1.5 sm:right-2 z-20">
                    <span
                      style={{ borderColor: `${char.colorMain}aa` }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0b1622]/80 backdrop-blur-md border text-[10px] font-black text-white shadow-sm"
                      title={`${char.comicCount} translated comics`}
                    >
                      <span
                        style={{ backgroundColor: char.colorMain }}
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                      />
                      <span>{char.comicCount}</span>
                    </span>
                  </div>

                  {/* Hover Overlay — Desktop/Mouse ONLY (Prevents sticky hover tap bug on mobile!) */}
                  <div
                    style={{
                      background: `linear-gradient(to top, ${char.colorMain}d4 0%, ${char.colorMain}70 42%, transparent 100%)`,
                    }}
                    className="hidden [@media(hover:hover)]:flex absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-250 items-end justify-center pb-3 z-20 pointer-events-none"
                  >
                    <span className="px-3 py-1 rounded-full bg-[#0b1622]/90 border border-white/20 text-white text-[10px] font-black italic tracking-wide shadow-lg transform translate-y-3 group-hover:translate-y-0 transition-transform duration-250">
                      {pairMode
                        ? isSelected
                          ? "Remove ✕"
                          : "+ Add to Pair"
                        : "View comics »"}
                    </span>
                  </div>
                </div>

                {/* 2. SIGNATURE TWO-TONE DIAGONAL UMA RIBBON BAR */}
                <div className="relative h-2 w-full overflow-hidden flex shrink-0 bg-[#111c2d]">
                  <div
                    style={{ backgroundColor: char.colorMain }}
                    className="h-full w-[66%] origin-bottom-left -skew-x-[35deg] -ml-2 transition-all duration-300 [@media(hover:hover)]:group-hover:w-[75%]"
                  />
                  <div
                    style={{ backgroundColor: char.colorSub }}
                    className="h-full flex-1 -skew-x-[35deg] -mr-2"
                  />
                </div>

                {/* 3. DARK-HARMONY NAMEPLATE FOOTER (Zero white glare on dark theme!) */}
                <div
                  style={{
                    background: `linear-gradient(180deg, #132033 0%, #0e1827 100%)`,
                  }}
                  className="px-2 py-2 sm:px-2.5 sm:py-2.5 text-center flex flex-col items-center justify-center gap-0.5 flex-1"
                >
                  <h3
                    className="text-[12px] sm:text-[13px] font-black text-[#f1f5f9] leading-tight line-clamp-1 transition-colors"
                    title={char.name}
                  >
                    {char.name}
                  </h3>
                  {char.jpName ? (
                    <p
                      className="text-[10px] font-semibold text-[#8ba0b2] truncate max-w-full"
                      title={char.jpName}
                    >
                      {char.jpName}
                    </p>
                  ) : (
                    <p className="text-[10px] font-medium text-[#64748b]">
                      Tracen Archive
                    </p>
                  )}
                </div>
              </motion.div>
            );

            return pairMode ? (
              <button
                key={char.id}
                type="button"
                onClick={() => togglePairSlug(char.slug)}
                className="text-left cursor-pointer focus:outline-none"
              >
                {cardVisual}
              </button>
            ) : (
              <Link
                key={char.id}
                href={`/?tag=${encodeURIComponent(char.slug)}`}
                className="focus:outline-none"
              >
                {cardVisual}
              </Link>
            );
          })}
        </div>
      )}

      {/* ================= MOBILE-SAFE SINGLE-ROW FLOATING PAIR DOCK ================= */}
      <AnimatePresence>
        {pairMode && (
          <motion.div
            initial={{ opacity: 0, y: 70, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 70, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            className="fixed bottom-3 sm:bottom-4 inset-x-2.5 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-50 max-w-2xl sm:w-[92vw]"
            style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
          >
            <div className="bg-[#0b1622]/95 backdrop-blur-xl border-2 border-[#ec4899]/60 rounded-2xl sm:rounded-full px-3 sm:px-4 py-2.5 shadow-[0_14px_40px_rgba(0,0,0,0.75)] flex items-center justify-between gap-2.5">
              {/* Single horizontal scrolling row of picked Uma avatars (never explodes vertically!) */}
              <div className="flex items-center gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden scrollbar-none min-w-0 flex-1 py-0.5">
                <span className="text-[11px] font-black text-pink-300 shrink-0 mr-0.5">
                  💞 {selectedCharacters.length}
                </span>

                {selectedCharacters.length === 0 ? (
                  <span className="text-[11px] sm:text-xs text-[#8ba0b2] truncate">
                    Tap 2+ Umas to filter together
                  </span>
                ) : (
                  selectedCharacters.map((c) => (
                    <motion.button
                      key={c.slug}
                      type="button"
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.6, opacity: 0 }}
                      onClick={() => togglePairSlug(c.slug)}
                      style={{ borderColor: c.colorMain }}
                      className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-[#152438] text-white border-[1.5px] text-[11px] font-bold shadow-sm shrink-0 hover:bg-[#1d314c] transition cursor-pointer"
                      title={`Remove ${c.name}`}
                    >
                      {c.thumbImg ? (
                        <span
                          style={{
                            background: `linear-gradient(135deg, ${c.colorMain}55, #d5e0ee)`,
                          }}
                          className="relative w-5 h-5 rounded-full overflow-hidden shrink-0"
                        >
                          <Image
                            src={c.thumbImg}
                            alt={c.name}
                            fill
                            sizes="20px"
                            unoptimized
                            className="object-cover object-top"
                          />
                        </span>
                      ) : (
                        <span
                          style={{ backgroundColor: c.colorMain }}
                          className="w-4 h-4 rounded-full shrink-0"
                        />
                      )}
                      <span className="max-w-20 sm:max-w-24 truncate">
                        {c.name}
                      </span>
                      <span className="text-rose-400 text-[10px]">✕</span>
                    </motion.button>
                  ))
                )}
              </div>

              {/* Pinned Right Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                {selectedCharacters.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedSlugs([])}
                      className="px-2.5 py-1.5 rounded-full bg-white/5 hover:bg-white/15 text-[11px] font-bold text-[#94a3b8] hover:text-white cursor-pointer"
                    >
                      Clear
                    </button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={handleViewPairComics}
                      className="px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full bg-linear-to-r from-[#ec4899] via-[#f43f5e] to-[#f59e0b] text-white text-[11px] sm:text-xs font-black uppercase tracking-wider shadow-[0_0_18px_rgba(236,72,153,0.4)] cursor-pointer whitespace-nowrap"
                    >
                      View »
                    </motion.button>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
