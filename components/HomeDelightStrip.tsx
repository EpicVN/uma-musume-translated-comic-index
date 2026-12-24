"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useReadingTracker } from "@/hooks/useReadingTracker";
import { getSmallThumbnailUrl } from "@/lib/image-url";
import type { BirthdayUmaItem } from "@/lib/birthdays";

const HIDE_CONTINUE_KEY = "uma_hide_continue_reading_v1";
const emptySubscribe = () => () => {};

interface HomeDelightStripProps {
  birthdayUmas?: BirthdayUmaItem[];
  isCleanHome?: boolean;
}

export default function HomeDelightStrip({
  birthdayUmas = [],
  isCleanHome = true,
}: HomeDelightStripProps) {
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const { history } = useReadingTracker();

  const [dismissedBirthday, setDismissedBirthday] = useState(false);
  const [hideContinue, setHideContinue] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(HIDE_CONTINUE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const recentItems = useMemo(() => {
    if (!isHydrated) return [];
    return history.slice(0, 4);
  }, [isHydrated, history]);

  if (!isCleanHome) return null;

  const showBirthday = birthdayUmas.length > 0 && !dismissedBirthday;
  const showContinue = isHydrated && recentItems.length > 0 && !hideContinue;

  if (!showBirthday && !showContinue) return null;

  const toggleHideContinue = () => {
    setHideContinue(true);
    try {
      window.localStorage.setItem(HIDE_CONTINUE_KEY, "1");
    } catch {}
  };

  return (
    <div className="space-y-3 mb-5">
      {/* 1. Today's Uma Musume Birthday Spotlight */}
      {showBirthday && (
        <div
          style={{
            borderColor: `${birthdayUmas[0].colorMain}55`,
          }}
          className="relative overflow-hidden rounded-2xl bg-linear-to-r from-[#171d32]/95 via-[#131d2e]/95 to-[#152236]/95 border p-3 sm:p-3.5 shadow-[0_8px_28px_rgba(0,0,0,0.35)]"
        >
          <div
            style={{ backgroundColor: `${birthdayUmas[0].colorMain}1c` }}
            className="pointer-events-none absolute -left-10 -top-12 w-48 h-48 rounded-full blur-3xl"
          />

          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="flex -space-x-2 shrink-0">
                {birthdayUmas.slice(0, 3).map((u) => (
                  <div
                    key={u.slug}
                    style={{ borderColor: u.colorMain }}
                    className="relative w-11 h-11 rounded-full overflow-hidden border-2 bg-[#0b1622] shadow-md"
                  >
                    {u.thumbImg ? (
                      <Image
                        src={u.thumbImg}
                        alt={u.name}
                        fill
                        unoptimized
                        className="object-cover object-top"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-sm">
                        🎂
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-pink-500/20 border border-pink-400/40 text-pink-200 text-[10px] font-black uppercase tracking-wider">
                    🎂 Happy Birthday!
                  </span>
                  <span className="text-xs sm:text-sm font-black text-white truncate">
                    {birthdayUmas.map((u) => u.name).join(" & ")}
                  </span>
                </div>
                <p className="text-[11px] text-[#8ea8c2] mt-0.5 truncate">
                  Celebrate today&apos;s Tracen Academy birthday with translated fan comics!
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {birthdayUmas.map((u) => (
                <Link
                  key={u.slug}
                  href={`/?tag=${encodeURIComponent(u.slug)}`}
                  style={{
                    backgroundColor: `${u.colorMain}26`,
                    borderColor: `${u.colorMain}66`,
                  }}
                  className="px-3 py-1.5 rounded-xl border text-[11px] font-black text-white hover:brightness-125 transition-all"
                >
                  {birthdayUmas.length > 1 ? `${u.name} →` : "Read Her Comics →"}
                </Link>
              ))}
              <button
                type="button"
                onClick={() => setDismissedBirthday(true)}
                className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 text-[#7a93a8] hover:text-white text-xs flex items-center justify-center cursor-pointer"
                title="Dismiss birthday banner"
                aria-label="Dismiss birthday banner"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Compact Continue Reading Strip */}
      {showContinue && (
        <div className="xmas-surface rounded-2xl bg-[#0e1826]/85 border border-[#1d2e44] p-3 sm:px-4 sm:py-3 shadow-md">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#3db4f2] shadow-[0_0_8px_#3db4f2]" />
              <span className="text-[11px] font-black uppercase tracking-widest text-[#cbd5e1]">
                Continue Reading
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-bold">
              <Link
                href="/library"
                className="text-[#3db4f2] hover:underline"
              >
                Library →
              </Link>
              <button
                type="button"
                onClick={toggleHideContinue}
                className="text-[#647b93] hover:text-[#cbd5e1] cursor-pointer"
                title="Hide Continue Reading strip"
              >
                Hide
              </button>
            </div>
          </div>

          <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 overflow-x-auto pb-0.5 scrollbar-none">
            {recentItems.map((item) => {
              const targetOrigId = item.origId || item.tweetId;
              const href = `/post/${targetOrigId}?tl=${encodeURIComponent(item.tweetId)}&from=history`;
              const thumb = item.coverImage
                ? getSmallThumbnailUrl(item.coverImage)
                : null;
              const cleanTl = item.translatorHandle
                ? item.translatorHandle.startsWith("@")
                  ? item.translatorHandle
                  : `@${item.translatorHandle}`
                : "";

              return (
                <Link
                  key={item.tweetId}
                  href={href}
                  prefetch={false}
                  className="group flex items-center gap-2.5 min-w-[210px] sm:min-w-0 rounded-xl bg-[#09121e] hover:bg-[#122134] border border-white/5 hover:border-[#3db4f2]/40 p-2 transition-all shrink-0 sm:shrink"
                >
                  <div className="relative w-10 h-12 rounded-lg overflow-hidden bg-[#152336] shrink-0">
                    {thumb ? (
                      <Image
                        src={thumb}
                        alt={item.artistName || "Comic"}
                        fill
                        unoptimized
                        referrerPolicy="no-referrer"
                        className="object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] text-[#526982]">
                        📖
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white group-hover:text-[#3db4f2] truncate transition-colors">
                      {item.artistName || "Comic"}
                    </div>
                    <div className="text-[10px] text-[#7a93a8] truncate mt-0.5">
                      {item.chapterLabel ? (
                        <span className="text-amber-300 font-bold mr-1.5">
                          {item.chapterLabel}
                        </span>
                      ) : null}
                      {cleanTl}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
