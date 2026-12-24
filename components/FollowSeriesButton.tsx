"use client";

import { useSyncExternalStore } from "react";
import {
  useReadingTracker,
  MAX_FOLLOWED_SERIES,
} from "@/hooks/useReadingTracker";
import type { ToggleFollowSeriesInput } from "@/types/storage";

interface FollowSeriesButtonProps {
  series: ToggleFollowSeriesInput;
  variant?: "default" | "icon";
  className?: string;
}

const emptySubscribe = () => () => {};

export default function FollowSeriesButton({
  series,
  variant = "default",
  className = "",
}: FollowSeriesButtonProps) {
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const { isSeriesFollowed, toggleFollowSeries } = useReadingTracker();
  const active = isHydrated ? isSeriesFollowed(series.slug) : false;

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const res = toggleFollowSeries(series);
    if (!active && res.reason === "limit_reached") {
      window.dispatchEvent(
        new CustomEvent("toast-message", {
          detail: `Followed series limit reached (${MAX_FOLLOWED_SERIES} max).`,
        }),
      );
      return;
    }

    if (res.ok) {
      window.dispatchEvent(
        new CustomEvent("toast-message", {
          detail: active
            ? `Unfollowed "${series.title}"`
            : `Following "${series.title}" — saved to your Library!`,
        }),
      );
    }
  };

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={handleClick}
        title={active ? "Unfollow Series" : "Follow Series"}
        aria-label={active ? "Unfollow Series" : "Follow Series"}
        className={`w-7 h-7 rounded-lg backdrop-blur-md border flex items-center justify-center transition-all cursor-pointer active:scale-90 ${
          active
            ? "bg-amber-500/30 border-amber-400/70 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.4)]"
            : "bg-black/65 border-white/15 text-[#cbd5e1] hover:text-amber-300 hover:border-amber-400/50"
        } ${className}`}
      >
        <svg
          className="w-3.5 h-3.5"
          fill={active ? "currentColor" : "none"}
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
          />
        </svg>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black tracking-wide uppercase border transition-all cursor-pointer active:scale-95 ${
        active
          ? "bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/30 shadow-[0_0_16px_rgba(245,158,11,0.25)]"
          : "bg-white/5 border-white/15 text-[#e2e8f0] hover:border-amber-400/50 hover:text-amber-200"
      } ${className}`}
    >
      <svg
        className="w-4 h-4"
        fill={active ? "currentColor" : "none"}
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2.2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
        />
      </svg>
      <span>{active ? "Following Series" : "Follow Series"}</span>
    </button>
  );
}
