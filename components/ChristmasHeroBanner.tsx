"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface ChristmasHeroBannerProps {
  title: string;
  subtitle: string;
}

const DISMISS_SESSION_KEY = "uma_xmas_banner_dismissed_v1";
const DISMISS_EVENT = "uma_xmas_banner_dismissed_updated";

function subscribeDismissed(cb: () => void) {
  window.addEventListener(DISMISS_EVENT, cb);
  return () => window.removeEventListener(DISMISS_EVENT, cb);
}

function getDismissedSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(DISMISS_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

function getServerDismissedSnapshot(): boolean {
  return false;
}

function SnowyPineEmblem() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 48"
      className="w-9 h-9 drop-shadow-[0_2px_8px_rgba(255,255,255,0.25)]"
      fill="none"
    >
      {/* Golden Star */}
      <path
        d="M24 3.5l1.9 3.9 4.3.6-3.1 3 .7 4.2L24 13.2l-3.8 2 .7-4.2-3.1-3 4.3-.6L24 3.5z"
        fill="#fde68a"
      />
      {/* Top Tier */}
      <path d="M24 12L14.5 23.5h19L24 12z" fill="#10b981" />
      <path
        d="M24 12l-4.5 5.5c1.5.9 3 .9 4.5 0 1.5.9 3 .9 4.5 0L24 12z"
        fill="#f8fafc"
      />
      {/* Mid Tier */}
      <path d="M24 19.5L11 33h26L24 19.5z" fill="#059669" />
      <path
        d="M15.8 28c1.6 1.2 3.2 1.2 4.8 0 1.6 1.2 3.2 1.2 4.8 0 1.6 1.2 3.2 1.2 4.8 0l2-2-8.2-6.5-8.2 6.5z"
        fill="#f1f5f9"
        opacity="0.92"
      />
      {/* Bottom Tier */}
      <path d="M24 27L8.5 40.5h31L24 27z" fill="#047857" />
      {/* Trunk */}
      <rect x="21" y="40" width="6" height="5" rx="1.5" fill="#92400e" />
      {/* Ornaments */}
      <circle cx="20" cy="31" r="2" fill="#fb7185" />
      <circle cx="28.5" cy="34.5" r="2" fill="#fde68a" />
      <circle cx="17.5" cy="37" r="1.8" fill="#bae6fd" />
      <circle cx="24.5" cy="24" r="1.6" fill="#fb7185" />
    </svg>
  );
}

export default function ChristmasHeroBanner({
  title,
  subtitle,
}: ChristmasHeroBannerProps) {
  const router = useRouter();
  const dismissed = useSyncExternalStore(
    subscribeDismissed,
    getDismissedSnapshot,
    getServerDismissedSnapshot,
  );
  const [unwrapping, setUnwrapping] = useState(false);

  if (dismissed) return null;

  const handleDismiss = () => {
    try {
      window.sessionStorage.setItem(DISMISS_SESSION_KEY, "1");
      window.dispatchEvent(new Event(DISMISS_EVENT));
    } catch {}
  };

  const handleUnwrapGift = async () => {
    if (unwrapping) return;
    setUnwrapping(true);
    try {
      const res = await fetch("/api/random");
      if (res.ok) {
        const data = await res.json();
        if (data.origId) {
          const readerParams = new URLSearchParams();
          if (data.tlTweetId) readerParams.set("tl", data.tlTweetId);
          router.push(`/post/${data.origId}?${readerParams.toString()}`, {
            scroll: false,
          });
        }
      }
    } catch (err) {
      console.error("[ChristmasHeroBanner] Gift roll failed:", err);
    } finally {
      setUnwrapping(false);
    }
  };

  return (
    <div className="relative pt-2 mb-5">
      {/* Fluffy White Snow Drifts Resting On Top Edge */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 26"
        preserveAspectRatio="none"
        className="pointer-events-none absolute top-0 left-3 right-3 w-[calc(100%-1.5rem)] h-4 z-20 drop-shadow-[0_2px_6px_rgba(255,255,255,0.35)]"
      >
        {/* Left Snow Bank */}
        <path
          d="M0,18 C25,4 65,2 105,11 C135,17 165,6 210,12 C250,17 285,15 320,18 L320,20 L0,20 Z"
          fill="url(#snowCapGrad)"
        />
        {/* Center Light Frosting */}
        <path
          d="M440,18 C475,8 520,6 565,13 C595,18 635,9 675,14 C705,18 730,17 750,18 L750,20 L440,20 Z"
          fill="url(#snowCapGrad)"
          opacity="0.92"
        />
        {/* Right Snow Bank */}
        <path
          d="M870,18 C910,9 950,4 1000,11 C1045,17 1090,3 1145,10 C1170,13 1188,16 1200,18 L1200,20 L870,20 Z"
          fill="url(#snowCapGrad)"
        />
        <defs>
          <linearGradient id="snowCapGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#dbeafe" />
          </linearGradient>
        </defs>
      </svg>

      {/* Main Frosted Snow-Glass Card */}
      <div className="relative overflow-hidden rounded-2xl bg-linear-to-r from-[#112a40]/95 via-[#132940]/92 to-[#1f213b]/95 border border-sky-100/35 px-4 py-4 sm:px-5 sm:py-4.5 shadow-[0_14px_38px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.35)]">
        {/* Soft Frost Sheen & Holiday Orbs */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-10 -top-12 w-52 h-52 rounded-full bg-sky-200/16 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 -top-14 w-56 h-36 rounded-full bg-white/8 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -bottom-12 w-48 h-48 rounded-full bg-rose-500/14 blur-3xl"
        />

        {/* Delicate Snowflakes in Open Center-Right Space (never behind buttons) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 120 70"
          className="pointer-events-none hidden lg:block absolute right-80 top-1/2 -translate-y-1/2 w-28 h-16 text-white/14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <g transform="translate(32,34)">
            <path d="M0-18v36M-18 0h36M-12.7-12.7l25.4 25.4M12.7-12.7l-25.4 25.4" />
            <path d="M-4-14l4 4 4-4M-4 14l4-4 4 4M-14-4l4 4-4 4M14-4l-4 4 4 4" />
          </g>
          <g transform="translate(88,22) scale(0.55)">
            <path d="M0-18v36M-18 0h36M-12.7-12.7l25.4 25.4M12.7-12.7l-25.4 25.4" />
          </g>
          <circle cx="68" cy="50" r="2.2" fill="currentColor" stroke="none" />
          <circle cx="102" cy="46" r="1.6" fill="currentColor" stroke="none" />
        </svg>

        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          {/* Left: Snowy Pine Emblem + Holiday Greeting */}
          <div className="flex items-center gap-3.5 min-w-0 pr-7 sm:pr-0">
            <div className="relative w-12 h-12 rounded-2xl bg-linear-to-b from-sky-100/20 via-sky-200/10 to-emerald-500/15 border border-white/30 flex items-center justify-center shrink-0 shadow-[0_0_22px_rgba(224,242,254,0.22)]">
              <SnowyPineEmblem />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 border border-white/30 text-white text-[9px] font-black uppercase tracking-widest shrink-0 shadow-xs">
                  <span>❄️</span>
                  <span>White Christmas</span>
                </span>
                <h2 className="text-sm sm:text-base font-black text-transparent bg-clip-text bg-linear-to-r from-white via-[#e0f2fe] to-[#fde68a] truncate">
                  {title}
                </h2>
              </div>
              <p className="text-[11px] sm:text-xs text-[#c5dcf0] mt-1 line-clamp-2 sm:line-clamp-1">
                {subtitle}
              </p>
            </div>
          </div>

          {/* Right: Festive Crimson Gift Unwrap + Frosted Xmas Search + Dismiss */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              disabled={unwrapping}
              onClick={handleUnwrapGift}
              className="group inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-linear-to-r from-[#e11d48] to-[#be123c] hover:brightness-115 border border-rose-200/40 text-white text-[11px] font-black tracking-wide shadow-[0_6px_20px_rgba(225,29,72,0.38)] transition-all active:scale-95 cursor-pointer disabled:opacity-60"
            >
              <span
                className={`text-sm transition-transform ${
                  unwrapping
                    ? "animate-bounce"
                    : "group-hover:-rotate-12 group-hover:scale-110"
                }`}
              >
                🎁
              </span>
              <span>{unwrapping ? "Unwrapping..." : "Unwrap a Comic"}</span>
            </button>

            <Link
              href="/?tag=christmas"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-sky-100/35 hover:border-white/60 text-[11px] font-bold text-white transition-all shadow-xs"
            >
              <span>❄️</span>
              <span>Xmas Comics</span>
            </Link>

            <button
              type="button"
              onClick={handleDismiss}
              className="absolute top-0 right-0 sm:static w-7 h-7 rounded-lg bg-white/8 hover:bg-white/18 text-sky-100/75 hover:text-white text-xs flex items-center justify-center transition-colors cursor-pointer"
              title="Hide holiday greeting for this session"
              aria-label="Hide holiday greeting"
            >
              ✕
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
