"use client";

import { useSyncExternalStore } from "react";
import { useReadingTracker } from "@/hooks/useReadingTracker";
import type { ToggleFollowCreatorInput } from "@/types/storage";

interface FollowCreatorButtonProps {
  creator: ToggleFollowCreatorInput;
  variant?: "pill" | "icon";
  className?: string;
}

const emptySubscribe = () => () => {};

export default function FollowCreatorButton({
  creator,
  variant = "pill",
  className = "",
}: FollowCreatorButtonProps) {
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const { isCreatorFollowed, toggleFollowCreator } = useReadingTracker();

  const followed = isHydrated && isCreatorFollowed(creator.handle);

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleFollowCreator(creator);
  };

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
          followed
            ? "bg-rose-500/20 border-rose-400/60 text-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.3)]"
            : "bg-black/60 hover:bg-black/80 border-white/15 hover:border-rose-400/50 text-white/75 hover:text-rose-200"
        } ${className}`}
        title={
          followed
            ? `Unfollow ${creator.name}`
            : `Follow ${creator.name} in Library`
        }
        aria-label={
          followed ? `Unfollow ${creator.name}` : `Follow ${creator.name}`
        }
      >
        <svg
          className="w-3.5 h-3.5"
          viewBox="0 0 24 24"
          fill={followed ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
          />
        </svg>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-black tracking-wide transition-all active:scale-95 cursor-pointer ${
        followed
          ? "bg-rose-500/20 border-rose-400/60 text-rose-100 shadow-[0_0_16px_rgba(244,63,94,0.28)]"
          : "bg-white/8 hover:bg-rose-500/15 border-white/15 hover:border-rose-400/50 text-[#e2e8f0] hover:text-rose-100"
      } ${className}`}
      title={
        followed
          ? "Following this creator (saved in your Library)"
          : "Save this creator to your Library"
      }
    >
      <svg
        className={`w-3.5 h-3.5 ${followed ? "text-rose-400" : "text-rose-300"}`}
        viewBox="0 0 24 24"
        fill={followed ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={2.2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
        />
      </svg>
      <span>{followed ? "Following" : "Follow Creator"}</span>
    </button>
  );
}
