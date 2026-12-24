"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { getCharacterColor } from "@/lib/character-colors";

export interface SeriesCharacterOption {
  slug: string;
  name: string;
  colorCode: string | null;
  thumbImg?: string | null;
  seriesCount: number;
}

interface SeriesCharacterSelectProps {
  options: SeriesCharacterOption[];
  selectedSlug: string;
}

export default function SeriesCharacterSelect({
  options,
  selectedSlug,
}: SeriesCharacterSelectProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const selected = options.find((o) => o.slug === selectedSlug) || null;
  const filtered = options.filter((o) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return o.name.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q);
  });

  const handleSelect = (slug: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (slug) {
      params.set("tag", slug);
      if (params.get("source") === "cubari") {
        params.delete("source");
      }
    } else {
      params.delete("tag");
    }
    const qs = params.toString();
    router.push(qs ? `/series?${qs}` : "/series");
    setOpen(false);
    setSearch("");
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`h-10 px-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
          selected
            ? "bg-emerald-500/15 border-emerald-400/55 text-emerald-200"
            : "bg-[#0b1622] border-[#27364b] hover:border-[#f59e0b]/60 text-[#cbd5e1]"
        }`}
      >
        {selected?.thumbImg ? (
          <span className="relative w-5 h-5 rounded-full overflow-hidden shrink-0">
            <Image
              src={selected.thumbImg}
              alt={selected.name}
              fill
              unoptimized
              className="object-cover object-top"
            />
          </span>
        ) : (
          <span>🏇</span>
        )}
        <span className="max-w-36 truncate">
          {selected ? selected.name : "Filter by Uma"}
        </span>
        {selected ? (
          <span
            onClick={(e) => {
              e.stopPropagation();
              handleSelect(null);
            }}
            className="ml-0.5 text-white/70 hover:text-white"
            title="Clear character filter"
          >
            ✕
          </span>
        ) : (
          <span className="text-[10px] text-[#64748b]">▼</span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 sm:left-0 mt-2 w-72 rounded-2xl bg-[#0e1929]/98 backdrop-blur-xl border border-[#263e5c] shadow-2xl p-2.5 z-50 space-y-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Uma Musume..."
            autoFocus
            className="w-full rounded-xl bg-[#08101c] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-3 py-2 text-xs text-white placeholder-[#526982]"
          />

          <div className="max-h-64 overflow-y-auto space-y-1">
            <button
              type="button"
              onClick={() => handleSelect(null)}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                !selected
                  ? "bg-[#3db4f2]/20 text-white"
                  : "text-[#9ab3cc] hover:bg-white/5 hover:text-white"
              }`}
            >
              <span>All Characters</span>
              <span className="text-[10px] text-[#6d859e]">Reset</span>
            </button>

            {filtered.map((opt) => {
              const color = getCharacterColor(opt.slug, opt.colorCode);
              const isSelected = opt.slug === selectedSlug;
              return (
                <button
                  key={opt.slug}
                  type="button"
                  onClick={() => handleSelect(opt.slug)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left text-xs font-bold transition cursor-pointer ${
                    isSelected
                      ? "bg-emerald-500/20 text-white border border-emerald-400/40"
                      : "text-[#cbd5e1] hover:bg-white/5"
                  }`}
                >
                  {opt.thumbImg ? (
                    <span
                      style={{ borderColor: `${color}88` }}
                      className="relative w-6 h-6 rounded-full overflow-hidden border shrink-0 bg-[#142235]"
                    >
                      <Image
                        src={opt.thumbImg}
                        alt={opt.name}
                        fill
                        unoptimized
                        className="object-cover object-top"
                      />
                    </span>
                  ) : (
                    <span
                      className="w-3 h-3 rounded-full ml-1.5 shrink-0"
                      style={{ backgroundColor: color }}
                    />
                  )}
                  <span className="flex-1 truncate">{opt.name}</span>
                  <span className="text-[10px] font-bold text-[#7a93a8]">
                    {opt.seriesCount}
                  </span>
                </button>
              );
            })}

            {filtered.length === 0 && (
              <div className="py-5 text-center text-xs text-[#6d859e]">
                No characters found in series.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
