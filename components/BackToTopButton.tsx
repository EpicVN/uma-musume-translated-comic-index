"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export default function BackToTopButton() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setVisible(window.scrollY > 520);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!visible || pathname?.startsWith("/post/") || pathname?.startsWith("/admin")) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Back to top"
      title="Back to top"
      className="fixed bottom-5 right-4 sm:bottom-7 sm:right-7 z-40 w-11 h-11 rounded-2xl bg-[#101c2d]/90 hover:bg-[#3db4f2] text-[#a9c0d6] hover:text-[#071320] border border-[#284263] hover:border-[#3db4f2] backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.55)] hover:shadow-[0_0_24px_rgba(61,180,242,0.45)] flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer"
    >
      <svg
        className="w-5 h-5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2.5}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
      </svg>
    </button>
  );
}
