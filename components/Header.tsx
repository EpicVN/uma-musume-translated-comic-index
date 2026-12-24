"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSiteTheme } from "@/components/SiteThemeProvider";
import type { SiteThemeId } from "@/lib/site-settings";

const SupportModal = dynamic(() => import("@/components/SupportModal"), {
  ssr: false,
});

interface HeaderProps {
  currentMode?: string;
  activeNav?: "feed" | "series" | "characters" | "cubari" | "library" | "admin";
  siteTheme?: SiteThemeId;
}

function SantaHatAccent({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 36"
      className={className}
      fill="none"
    >
      {/* Red Hat Body */}
      <path
        d="M8 26 C11 10, 26 4, 40 12 C34 15, 31 20, 31 26 Z"
        fill="#e11d48"
        stroke="#881337"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Highlight */}
      <path
        d="M14 21 C17 13, 24 9, 32 11"
        stroke="#fda4af"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity="0.7"
      />
      {/* White Fluffy Brim */}
      <rect
        x="4"
        y="23.5"
        width="30"
        height="7.5"
        rx="3.75"
        fill="#f8fafc"
        stroke="#cbd5e1"
        strokeWidth="1.2"
      />
      {/* Pom-pom */}
      <circle
        cx="41.5"
        cy="13.5"
        r="4.2"
        fill="#ffffff"
        stroke="#cbd5e1"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export default function Header({
  currentMode = "twitter",
  activeNav,
  siteTheme,
}: HeaderProps) {
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const { theme: contextTheme } = useSiteTheme();

  const resolvedNav =
    activeNav || (currentMode === "cubari" ? "cubari" : "feed");
  const isChristmas =
    (siteTheme ?? contextTheme) === "christmas" && resolvedNav !== "admin";

  const badgeLabel =
    resolvedNav === "admin"
      ? { text: "MOD STUDIO", color: "text-[#f472b6]" }
      : resolvedNav === "library"
        ? { text: "LIBRARY", color: "text-[#f43f5e]" }
        : resolvedNav === "series"
          ? { text: "SERIES HUB", color: "text-[#fbbf24]" }
          : resolvedNav === "characters"
            ? { text: "CHARACTERS", color: "text-[#34d399]" }
            : resolvedNav === "cubari"
              ? { text: "CUBARI", color: "text-[#eab308]" }
              : isChristmas
                ? { text: "❄️ WINTER", color: "text-sky-100" }
                : { text: "X FEED", color: "text-[#3db4f2]" };

  return (
    <>
      <header className="mb-6 sm:mb-8 relative z-10">
        {/* ================= 1. DESKTOP / TABLET HEADER ================= */}
        <div className="hidden sm:flex flex-wrap items-center justify-between gap-4 pb-2">
          {/* Main Website Identity */}
          <Link
            href="/?mode=twitter"
            className="group flex items-center gap-4 select-none transition-all duration-300"
          >
            <div className="relative shrink-0">
              {isChristmas && (
                <SantaHatAccent className="pointer-events-none absolute -top-3.5 -right-3 w-11 h-8.5 rotate-18 z-20 drop-shadow-[0_3px_6px_rgba(0,0,0,0.6)] transition-transform duration-300 group-hover:rotate-10 group-hover:-translate-y-0.5" />
              )}
              <div
                className={`relative w-14 h-14 rounded-[1.25rem] overflow-hidden border-2 bg-[#0b1622] shrink-0 transition-all duration-300 group-hover:-translate-y-1 ${
                  isChristmas
                    ? "border-sky-100/60 shadow-[0_0_22px_rgba(224,242,254,0.28)] group-hover:border-white group-hover:shadow-[0_0_26px_rgba(255,255,255,0.4)]"
                    : "border-[#1e3452] shadow-[0_0_15px_rgba(0,0,0,0.5)] group-hover:border-[#3db4f2] group-hover:shadow-[0_0_20px_rgba(61,180,242,0.3)]"
                }`}
              >
                <Image
                  src="/logo-icon.webp"
                  alt="A Certain Umazing Index Logo"
                  fill
                  sizes="56px"
                  className="object-cover transition-transform duration-500 group-hover:scale-110"
                  priority
                />
              </div>
            </div>

            <div className="flex flex-col justify-center">
              <div className="flex items-center gap-3">
                <h1
                  className={`text-2xl font-black italic tracking-tighter text-transparent bg-clip-text bg-linear-to-r transition-all duration-300 pr-3 ${
                    isChristmas
                      ? "from-[#fff8eb] via-[#fde68a] to-[#bae6fd] group-hover:from-[#fb7185] group-hover:via-[#fbbf24] group-hover:to-[#34d399]"
                      : "from-white via-[#e2e8f0] to-[#94a3b8] group-hover:from-[#3db4f2] group-hover:via-[#60a5fa] group-hover:to-[#b784eb]"
                  }`}
                >
                  A CERTAIN UMAZING INDEX
                </h1>

                <div
                  className={`transform -skew-x-12 px-2.5 py-0.5 border shadow-inner ${
                    isChristmas
                      ? "border-sky-100/40 bg-sky-100/12"
                      : "border-white/15 bg-black/40"
                  }`}
                >
                  <span
                    className={`block transform skew-x-12 text-[9px] font-black uppercase tracking-widest ${badgeLabel.color}`}
                  >
                    {badgeLabel.text}
                  </span>
                </div>
              </div>

              <p className="text-xs font-medium text-[#7a93a8] tracking-wide mt-0.5 transition-colors duration-200 group-hover:text-[#a1b8cd]">
                An archive for translated Uma Musume comics on X
              </p>
            </div>
          </Link>

          {/* Right Action Bar: Navigation Switcher + Support + Saved Library */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Pill-shaped Segmented Navigation (Game UI Style) */}
            <nav
              className={`flex items-center p-1.5 rounded-full border shadow-inner ${
                isChristmas
                  ? "bg-[#0b1c2c]/90 border-sky-100/25"
                  : "bg-[#0a111a] border-[#1e2d42]"
              }`}
            >
              <Link
                href="/?mode=twitter"
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-black tracking-wide transition-all duration-300 ${
                  resolvedNav === "feed"
                    ? isChristmas
                      ? "bg-linear-to-r from-[#e11d48] to-[#be123c] text-white ring-1 ring-white/35 shadow-[0_0_18px_rgba(225,29,72,0.45)]"
                      : "bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white shadow-[0_0_15px_rgba(61,180,242,0.4)]"
                    : "text-[#64748b] hover:text-[#e2e8f0] hover:bg-white/5"
                }`}
              >
                {isChristmas && <span>❄️</span>}
                <span>FEED</span>
              </Link>

              <Link
                href="/series"
                prefetch={false}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-black tracking-wide transition-all duration-300 ${
                  resolvedNav === "series"
                    ? isChristmas
                      ? "bg-linear-to-r from-[#f59e0b] to-[#d97706] text-white ring-1 ring-white/35 shadow-[0_0_16px_rgba(245,158,11,0.45)]"
                      : "bg-linear-to-r from-[#f59e0b] to-[#d97706] text-white shadow-[0_0_15px_rgba(245,158,11,0.4)]"
                    : "text-[#64748b] hover:text-amber-200 hover:bg-white/5"
                }`}
              >
                <span>📚</span>
                <span>SERIES</span>
              </Link>

              <Link
                href="/characters"
                prefetch={false}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-black tracking-wide transition-all duration-300 ${
                  resolvedNav === "characters"
                    ? isChristmas
                      ? "bg-linear-to-r from-[#10b981] to-[#059669] text-white ring-1 ring-white/35 shadow-[0_0_16px_rgba(16,185,129,0.45)]"
                      : "bg-linear-to-r from-[#10b981] to-[#059669] text-white shadow-[0_0_15px_rgba(16,185,129,0.4)]"
                    : "text-[#64748b] hover:text-emerald-200 hover:bg-white/5"
                }`}
              >
                <span>🏇</span>
                <span>UMAS</span>
              </Link>

              <Link
                href="/?mode=cubari"
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-black tracking-wide transition-all duration-300 ${
                  resolvedNav === "cubari"
                    ? "bg-linear-to-r from-[#f59e0b] to-[#ea580c] text-white shadow-[0_0_15px_rgba(245,158,11,0.4)]"
                    : "text-[#64748b] hover:text-[#e2e8f0] hover:bg-white/5"
                }`}
              >
                <div className="relative w-3.5 h-3.5 rounded-full overflow-hidden shrink-0 bg-white/20">
                  <Image
                    src="/fmc.ico"
                    alt="FMC Cubari"
                    fill
                    sizes="16px"
                    className="object-cover"
                  />
                </div>
                <span>CUBARI</span>
              </Link>
            </nav>

            {/* ✨ Submit Comic Button */}
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new Event("uma-open-submit-modal"))
              }
              className="group flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-linear-to-b from-[#112438] to-[#0b1827] border border-[#234569] hover:border-[#3db4f2] transition-all duration-300 shadow-md hover:shadow-[0_0_20px_rgba(61,180,242,0.3)] active:scale-95 shrink-0 select-none cursor-pointer"
              title="Submit a translated comic"
            >
              <span className="text-xs text-[#3db4f2] font-black">+</span>
              <span className="text-xs font-bold text-[#cbd5e1] group-hover:text-white transition-colors">
                SUBMIT
              </span>
            </button>

            {/* 🥕 Support Button */}
            <button
              type="button"
              onClick={() => setIsSupportOpen(true)}
              className="group flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-linear-to-b from-[#251e12] to-[#17130b] border border-[#523d1b] hover:border-[#f59e0b] transition-all duration-300 shadow-md hover:shadow-[0_0_20px_rgba(245,158,11,0.3)] active:scale-95 shrink-0 select-none cursor-pointer"
              title="Support / Buy a Carrot"
            >
              <span className="text-sm drop-shadow-[0_0_6px_rgba(245,158,11,0.5)]">
                🥕
              </span>
              <span className="text-xs font-bold text-amber-200 group-hover:text-white transition-colors">
                SUPPORT
              </span>
            </button>

            {/* Saved Library Button */}
            <Link
              href="/library"
              className="group flex items-center gap-2 px-4 py-2 rounded-2xl bg-linear-to-b from-[#1e2d42] to-[#151f2e] border border-[#2d4361] hover:border-[#f43f5e] transition-all duration-300 shadow-md hover:shadow-[0_0_20px_rgba(244,63,94,0.3)] active:scale-95 shrink-0 select-none"
              title="Saved Library"
            >
              <div className="flex items-center justify-center text-[#f43f5e] group-hover:animate-pulse">
                <svg
                  className="w-4 h-4 fill-current drop-shadow-[0_0_5px_rgba(244,63,94,0.5)]"
                  viewBox="0 0 24 24"
                >
                  <path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                </svg>
              </div>
              <span className="text-xs font-bold text-white group-hover:text-rose-100">
                LIBRARY
              </span>
            </Link>
          </div>
        </div>

        {/* ================= 2. MOBILE HEADER ================= */}
        <div
          className={`flex sm:hidden flex-col gap-2 backdrop-blur-md border p-2.5 rounded-2xl shadow-lg ${
            isChristmas
              ? "bg-[#0d2236]/92 border-sky-100/30"
              : "bg-[#0f1724]/90 border-[#1e2d42]"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <Link
              href="/?mode=twitter"
              className="flex items-center gap-2 select-none shrink-0 min-w-0"
            >
              <div className="relative shrink-0">
                {isChristmas && (
                  <SantaHatAccent className="pointer-events-none absolute -top-2 -right-2 w-7.5 h-5.5 rotate-18 z-20 drop-shadow-sm" />
                )}
                <div
                  className={`relative w-9 h-9 rounded-xl overflow-hidden border-2 bg-[#0b1622] shrink-0 ${
                    isChristmas ? "border-amber-300/50" : "border-[#1e3452]"
                  }`}
                >
                  <Image
                    src={resolvedNav === "cubari" ? "/fmc.ico" : "/logo-icon.webp"}
                    alt="Brand Logo"
                    fill
                    sizes="36px"
                    className="object-cover"
                    priority
                  />
                </div>
              </div>
              <div className="flex flex-col truncate">
                <span
                  className={`text-sm font-black italic truncate ${
                    isChristmas ? "text-amber-100" : "text-white"
                  }`}
                >
                  UMAZING INDEX
                </span>
                <span
                  className={`text-[9px] font-bold tracking-widest uppercase ${badgeLabel.color}`}
                >
                  {badgeLabel.text}
                </span>
              </div>
            </Link>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(new Event("uma-open-submit-modal"))
                }
                className="flex items-center justify-center w-8 h-8 rounded-full bg-linear-to-br from-[#12263c] to-[#0b1827] border border-[#24496e] text-[#3db4f2] font-black text-sm shrink-0 shadow-md active:scale-95 cursor-pointer"
                title="Submit a translated comic"
                aria-label="Submit a translated comic"
              >
                +
              </button>

              <button
                type="button"
                onClick={() => setIsSupportOpen(true)}
                className="flex items-center justify-center w-8 h-8 rounded-full bg-linear-to-br from-[#251e12] to-[#120f08] border border-[#523d1b] text-amber-400 shrink-0 shadow-md active:scale-95 cursor-pointer"
                title="Support / Buy a Carrot"
              >
                <span className="text-xs">🥕</span>
              </button>

              <Link
                href="/library"
                className="flex items-center justify-center w-8 h-8 rounded-full bg-linear-to-br from-[#1e2d42] to-[#0f1724] border border-[#2d4361] text-rose-500 shrink-0 shadow-md active:scale-95"
                title="Saved Library"
              >
                <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                  <path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                </svg>
              </Link>
            </div>
          </div>

          {/* Mobile 4-way Navigation Strip */}
          <nav className="grid grid-cols-4 gap-1 bg-[#0a111a] p-1 rounded-xl border border-[#1e2d42]">
            <Link
              href="/?mode=twitter"
              className={`py-1.5 text-center text-[10px] font-black rounded-lg transition-all ${
                resolvedNav === "feed"
                  ? isChristmas
                    ? "bg-linear-to-r from-[#e11d48] to-[#be123c] text-white ring-1 ring-white/30 shadow-xs"
                    : "bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white shadow-xs"
                  : "text-[#64748b]"
              }`}
            >
              {isChristmas ? "❄️ FEED" : "FEED"}
            </Link>
            <Link
              href="/series"
              prefetch={false}
              className={`py-1.5 text-center text-[10px] font-black rounded-lg transition-all ${
                resolvedNav === "series"
                  ? "bg-linear-to-r from-[#f59e0b] to-[#d97706] text-white shadow-xs"
                  : "text-[#64748b]"
              }`}
            >
              SERIES
            </Link>
            <Link
              href="/characters"
              prefetch={false}
              className={`py-1.5 text-center text-[10px] font-black rounded-lg transition-all ${
                resolvedNav === "characters"
                  ? "bg-linear-to-r from-[#10b981] to-[#059669] text-white shadow-xs"
                  : "text-[#64748b]"
              }`}
            >
              UMAS
            </Link>
            <Link
              href="/?mode=cubari"
              className={`py-1.5 text-center text-[10px] font-black rounded-lg transition-all ${
                resolvedNav === "cubari"
                  ? "bg-linear-to-r from-[#f59e0b] to-[#ea580c] text-white shadow-xs"
                  : "text-[#64748b]"
              }`}
            >
              CUBARI
            </Link>
          </nav>
        </div>
      </header>

      {isSupportOpen && (
        <SupportModal
          isOpen={true}
          onClose={() => setIsSupportOpen(false)}
          kofiUrl="https://ko-fi.com/epicvn"
          paypalUrl="https://paypal.me/EpicVN"
        />
      )}
    </>
  );
}
