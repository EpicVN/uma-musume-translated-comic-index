"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface RelatedComicItem {
  origId: string;
  transId: string;
  artistName: string;
  translatorHandle: string;
  thumbnail: string;
  pagesCount: number;
  chapterLabel: string | null;
}

interface RelatedPayload {
  mode: "artist" | "character";
  label: string;
  filterHref: string;
  items: RelatedComicItem[];
}

interface RelatedComicsStripProps {
  origId: string;
  artistHandle?: string;
  artistName: string;
  primaryTag?: { slug: string; name: string } | null;
}

export default function RelatedComicsStrip({
  origId,
  artistHandle,
  artistName,
  primaryTag,
}: RelatedComicsStripProps) {
  const router = useRouter();
  const [data, setData] = useState<RelatedPayload | null>(null);

  const primaryTagSlug = primaryTag?.slug || "";
  const primaryTagName = primaryTag?.name || "";

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams({
          excludeOrigId: origId,
          limit: "4",
        });
        if (artistHandle) params.set("artistHandle", artistHandle);
        if (artistName) params.set("artistName", artistName);
        if (primaryTagSlug) params.set("tagSlug", primaryTagSlug);
        if (primaryTagName) params.set("tagName", primaryTagName);

        const res = await fetch(`/api/related?${params.toString()}`);
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as RelatedPayload;
        if (!cancelled && Array.isArray(json.items) && json.items.length > 0) {
          setData(json);
        } else if (!cancelled) {
          setData(null);
        }
      } catch {
        // Non-critical discovery shelf
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [origId, artistHandle, artistName, primaryTagSlug, primaryTagName]);

  if (!data || data.items.length === 0) return null;

  return (
    <div className="mt-8 pt-6 border-t border-[#1e2d42]/80 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-2 mb-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm">{data.mode === "artist" ? "🎨" : "✨"}</span>
          <h4 className="text-xs sm:text-[13px] font-black uppercase tracking-wider text-white truncate">
            {data.mode === "artist"
              ? `More by ${data.label}`
              : `More featuring ${data.label}`}
          </h4>
        </div>

        <Link
          href={data.filterHref}
          className="text-[11px] font-bold text-[#3db4f2] hover:underline shrink-0"
        >
          Browse all →
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {data.items.map((item) => {
          const cleanTl = item.translatorHandle.startsWith("@")
            ? item.translatorHandle
            : `@${item.translatorHandle}`;
          return (
            <button
              key={`${item.origId}-${item.transId}`}
              type="button"
              onClick={() =>
                router.replace(
                  `/post/${item.origId}?tl=${encodeURIComponent(item.transId)}`,
                  { scroll: false },
                )
              }
              className="group text-left rounded-2xl overflow-hidden bg-[#0a121d] border border-[#1d2e44] hover:border-[#3db4f2]/55 transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              <div className="relative aspect-[4/5] w-full bg-[#060c14] overflow-hidden">
                {item.thumbnail ? (
                  <Image
                    src={item.thumbnail}
                    alt={item.artistName}
                    fill
                    unoptimized
                    referrerPolicy="no-referrer"
                    className="object-cover object-top group-hover:scale-105 transition-transform duration-500"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-[#526982]">
                    No Image
                  </div>
                )}
                {item.chapterLabel && (
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 border border-amber-400/40 text-amber-200 text-[9px] font-black">
                    {item.chapterLabel}
                  </span>
                )}
                {item.pagesCount > 1 && (
                  <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-white text-[9px] font-bold">
                    {item.pagesCount}P
                  </span>
                )}
              </div>
              <div className="p-2">
                <div className="text-[11px] font-bold text-white group-hover:text-[#3db4f2] truncate">
                  {item.artistName}
                </div>
                <div className="text-[10px] text-[#7a93a8] truncate">
                  TL {cleanTl}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
