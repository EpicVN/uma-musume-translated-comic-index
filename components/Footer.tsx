"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  REPORT_MODAL_EVENT,
  type ReportModalProps,
} from "@/components/ReportModal";
import type { SiteThemeId } from "@/lib/site-settings";

const SubmitComicModal = dynamic(
  () => import("@/components/SubmitComicModal"),
  { ssr: false },
);

const ReportModalDialog = dynamic(
  () => import("@/components/ReportModalDialog"),
  { ssr: false },
);

export default function Footer({
  siteTheme = "default",
}: {
  siteTheme?: SiteThemeId;
}) {
  const isChristmas = siteTheme === "christmas";
  const [isSubmitOpen, setIsSubmitOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportModalProps | null>(
    null,
  );

  useEffect(() => {
    const onOpenSubmit = () => setIsSubmitOpen(true);
    const onOpenReport = (e: Event) => {
      const detail = (e as CustomEvent<ReportModalProps>).detail;
      if (detail?.postId) {
        setReportTarget(detail);
      }
    };

    window.addEventListener("uma-open-submit-modal", onOpenSubmit);
    window.addEventListener(REPORT_MODAL_EVENT, onOpenReport);
    return () => {
      window.removeEventListener("uma-open-submit-modal", onOpenSubmit);
      window.removeEventListener(REPORT_MODAL_EVENT, onOpenReport);
    };
  }, []);

  return (
    <>
      <footer
        className={`w-full backdrop-blur-md border-t text-[#8ba0b2] py-5 px-4 sm:px-8 mt-auto z-20 ${
          isChristmas
            ? "bg-[#06121b]/92 border-amber-300/25"
            : "bg-[#050b14]/90 border-[#1e2d42]"
        }`}
      >
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
          {/* Left: Brand HUD Style */}
          <div className="flex items-center gap-2.5">
            {isChristmas ? (
              <span className="text-sm leading-none" aria-hidden="true">
                🎄
              </span>
            ) : (
              <span className="w-2.5 h-2.5 rounded-full bg-[#3db4f2] shadow-[0_0_10px_#3db4f2]"></span>
            )}
            <span
              className={`font-black tracking-widest uppercase text-xs sm:text-sm drop-shadow-sm ${
                isChristmas ? "text-amber-100" : "text-white"
              }`}
            >
              A CERTAIN UMAZING INDEX
            </span>
          </div>

          {/* Center / Navigation Links */}
          <div className="flex flex-wrap items-center justify-center gap-5 font-bold text-[11px] tracking-wider uppercase">
            <button
              type="button"
              onClick={() => setIsSubmitOpen(true)}
              className="hover:text-[#3db4f2] text-zinc-300 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <span>✨</span>
              <span>Submit Comic</span>
            </button>

            <a
              href="https://discord.gg/fullmooncafe"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#3db4f2] text-zinc-400 transition-colors flex items-center gap-1.5"
            >
              <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028Z" />
              </svg>
              Discord
            </a>

            <a
              href="https://ko-fi.com/epicvn"
              target="_blank"
              rel="noreferrer"
              className="group relative flex items-center gap-1.5 px-3 py-1 rounded-full bg-linear-to-r from-amber-500/15 via-orange-500/15 to-amber-500/15 border border-amber-500/40 text-amber-300 hover:text-white hover:border-amber-400 hover:shadow-[0_0_15px_rgba(245,158,11,0.4)] transition-all duration-300 active:scale-95"
            >
              <span className="text-xs transition-transform duration-300 group-hover:scale-125 group-hover:rotate-12">
                🥕
              </span>
              <span className="tracking-widest font-black">Support us</span>
            </a>
          </div>

          {/* Right: Copyright */}
          <div className="flex items-center gap-3 text-[10px] font-black uppercase tracking-widest text-[#64748b]">
            <span>© {new Date().getFullYear()} Umazing Index</span>
          </div>
        </div>
      </footer>

      {isSubmitOpen && (
        <SubmitComicModal
          isOpen={true}
          onClose={() => setIsSubmitOpen(false)}
        />
      )}

      {reportTarget && (
        <ReportModalDialog
          key={`${reportTarget.postId}-${reportTarget.transId || ""}`}
          {...reportTarget}
          isOpen={true}
          onClose={() => setReportTarget(null)}
        />
      )}
    </>
  );
}
