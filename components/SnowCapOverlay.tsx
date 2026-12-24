"use client";

import { useSiteTheme } from "@/components/SiteThemeProvider";

export default function SnowCapOverlay() {
  const { theme } = useSiteTheme();
  if (theme !== "christmas") return null;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 18"
      preserveAspectRatio="none"
      className="pointer-events-none absolute -top-2 left-4 right-4 w-[calc(100%-2rem)] h-3 z-20 drop-shadow-[0_2px_4px_rgba(255,255,255,0.3)]"
    >
      <path
        d="M0,16 C22,4 58,2 95,10 C125,15 155,9 190,16 Z"
        fill="#f8fafc"
        opacity="0.95"
      />
      <path
        d="M990,16 C1028,8 1068,2 1118,9 C1152,13 1178,11 1200,16 Z"
        fill="#f8fafc"
        opacity="0.95"
      />
    </svg>
  );
}
