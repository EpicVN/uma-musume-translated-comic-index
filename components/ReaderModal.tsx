"use client";

import { useEffect, useState, useRef } from "react";
import Image from "next/image";
import { Tweet } from "react-tweet";
import { useReadingTracker } from "@/hooks/useReadingTracker";
import ReportModal from "@/components/ReportModal";

export interface ComicPostItem {
  id: string;
  origId: string;
  origTweetId?: string;
  origTweetUrl?: string; // Hỗ trợ lưu và hiển thị URL gốc trực tiếp từ DB
  transId: string;
  artistName: string;
  translatorName: string;
  language?: string | null;
  postedAt: Date | string;
  origMediaUrls: string[];
  transMediaUrls: string[];
  tags: { id: string; name: string; slug: string }[];
}

interface ReaderModalProps {
  post: ComicPostItem | null;
  isOpen: boolean;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
  hasNext: boolean;
  hasPrev: boolean;
}

function formatHandle(handle?: string) {
  if (!handle) return "";
  return handle.startsWith("@") ? handle : `@${handle}`;
}

function formatImageUrl(url: string): string {
  if (!url) return "";
  if (url.includes("pximg.net") || url.includes("pixiv.cat")) {
    const rawPximg = url.replace("i.pixiv.cat", "i.pximg.net");
    return `/api/proxy/pixiv?url=${encodeURIComponent(rawPximg)}`;
  }
  return url;
}

export default function ReaderModal({
  post,
  isOpen,
  onClose,
  onNext,
  onPrev,
  hasNext,
  hasPrev,
}: ReaderModalProps) {
  const { recordProgress } = useReadingTracker();

  // Mobile viewport tab mode: 'trans' | 'raw' | 'both'
  const [mobileTab, setMobileTab] = useState<"trans" | "raw" | "both">("trans");

  // Touch swipe handling
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  // 1. Dùng Ref để lưu các hàm điều hướng, tránh re-bind listener khi props thay đổi
  const navRefs = useRef({ onNext, onPrev, onClose, hasNext, hasPrev });
  useEffect(() => {
    navRefs.current = { onNext, onPrev, onClose, hasNext, hasPrev };
  });

  // 2. LƯU LỊCH SỬ ĐỌC: Chỉ chạy đúng 1 lần cho mỗi bài (chặn đứng vòng lặp vô hạn)
  const currentPostKey = post?.transId || post?.id;
  const lastRecordedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      lastRecordedKeyRef.current = null;
      return;
    }
    if (!post || !currentPostKey) return;

    if (lastRecordedKeyRef.current === currentPostKey) return;
    lastRecordedKeyRef.current = currentPostKey;

    const totalPages =
      post.transMediaUrls.length > 0
        ? post.transMediaUrls.length
        : post.origMediaUrls.length > 0
          ? post.origMediaUrls.length
          : 1;

    recordProgress({
      tweetId: post.transId,
      origId: post.origId || post.id,
      title: `${post.artistName} (TL by ${formatHandle(post.translatorName)})`,
      coverImage: post.transMediaUrls[0] || post.origMediaUrls[0] || undefined,
      artistName: post.artistName,
      translatorHandle: post.translatorName,
      lastReadPageIndex: 0,
      totalPages,
    });
  }, [isOpen, post, currentPostKey, recordProgress]);

  // 3. PHÍM TẮT & KHOÁ CUỘN TRANG
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName))
        return;

      if (e.key === "ArrowRight") {
        if (navRefs.current.hasNext) {
          e.preventDefault();
          navRefs.current.onNext();
        }
      } else if (e.key === "ArrowLeft") {
        if (navRefs.current.hasPrev) {
          e.preventDefault();
          navRefs.current.onPrev();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        navRefs.current.onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  // Touch gesture handlers for mobile devices
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;

    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    const deltaY = e.changedTouches[0].clientY - touchStartY.current;

    if (Math.abs(deltaX) > 60 && Math.abs(deltaX) > Math.abs(deltaY) * 1.5) {
      if (deltaX < 0 && hasNext) {
        onNext();
      } else if (deltaX > 0 && hasPrev) {
        onPrev();
      }
    }

    touchStartX.current = null;
    touchStartY.current = null;
  };

  if (!isOpen || !post) return null;

  // 🌟 Nhận diện và chuẩn hóa URL bài gốc (Pixiv vs Twitter/X)
  const isOrigPixiv =
    Boolean(post.origTweetUrl?.includes("pixiv.net")) ||
    Boolean(post.origTweetId?.startsWith("pixiv-"));

  const pixivIllustId = post.origTweetId?.startsWith("pixiv-")
    ? post.origTweetId.replace("pixiv-", "")
    : null;

  const origSourceUrl =
    post.origTweetUrl ||
    (isOrigPixiv && pixivIllustId
      ? `https://www.pixiv.net/artworks/${pixivIllustId}`
      : `https://x.com/i/status/${post.origTweetId || post.origId}`);

  const origSourceLabel = isOrigPixiv ? "Open on Pixiv" : "Open on X";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050b14]/90 backdrop-blur-md sm:p-6 md:p-8"
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* ================= NÚT ĐIỀU HƯỚNG BÊN NGOÀI (Desktop) ================= */}
      {hasPrev && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPrev();
          }}
          className="fixed left-6 top-1/2 -translate-y-1/2 z-60 w-14 h-14 rounded-full bg-white/5 backdrop-blur-md hover:bg-[#3db4f2]/20 text-[#8ba0b2] hover:text-[#3db4f2] border border-white/10 hover:border-[#3db4f2]/50 transition-all duration-300 shadow-[0_0_15px_rgba(0,0,0,0.5)] hover:shadow-[0_0_30px_rgba(61,180,242,0.4)] active:scale-90 cursor-pointer hidden sm:flex items-center justify-center group"
          title="Previous Comic (←)"
        >
          <svg
            className="w-6 h-6 group-hover:-translate-x-1 transition-transform"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15 19l-7-7 7-7"
            />
          </svg>
        </button>
      )}

      {hasNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNext();
          }}
          className="fixed right-6 top-1/2 -translate-y-1/2 z-60 w-14 h-14 rounded-full bg-white/5 backdrop-blur-md hover:bg-[#3db4f2]/20 text-[#8ba0b2] hover:text-[#3db4f2] border border-white/10 hover:border-[#3db4f2]/50 transition-all duration-300 shadow-[0_0_15px_rgba(0,0,0,0.5)] hover:shadow-[0_0_30px_rgba(61,180,242,0.4)] active:scale-90 cursor-pointer hidden sm:flex items-center justify-center group"
          title="Next Comic (→)"
        >
          <svg
            className="w-6 h-6 group-hover:translate-x-1 transition-transform"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 5l7 7-7 7"
            />
          </svg>
        </button>
      )}

      {/* ================= KHUNG MODAL CHÍNH ================= */}
      <div
        className="bg-[#0f1724]/95 backdrop-blur-xl border-0 sm:border border-[#1e2d42]/80 sm:rounded-4xl max-w-6xl w-full h-full sm:h-auto sm:max-h-[92vh] flex flex-col overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.8)] relative ring-1 ring-white/5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="sticky top-0 z-30 flex flex-col sm:flex-row sm:items-center justify-between px-4 sm:px-5 py-3 sm:py-3.5 bg-linear-to-b from-[#0a111a] to-[#0a111a]/80 backdrop-blur-md border-b border-[#1e2d42] shrink-0 gap-2.5 sm:gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 flex-1 min-w-0">
            {/* Top Row on Mobile: Credits + Actions */}
            <div className="flex items-center justify-between w-full sm:w-auto">
              {/* Credits HUD */}
              <div className="flex items-center gap-2 sm:gap-3 truncate">
                {/* ART */}
                <div className="flex items-center gap-1.5 drop-shadow-md">
                  <span className="text-[9px] font-black tracking-widest bg-linear-to-r from-[#f43f5e] to-[#be123c] text-white px-2 py-0.5 rounded shadow-xs shrink-0">
                    ART
                  </span>
                  <span className="text-[12px] sm:text-[13px] font-bold text-white truncate max-w-28 sm:max-w-44">
                    {post.artistName}
                  </span>
                </div>

                <svg
                  className="w-3.5 h-3.5 text-[#3db4f2] opacity-60 shrink-0"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M13 5l7 7-7 7M5 5l7 7-7 7"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>

                {/* TL */}
                <div className="flex items-center gap-1.5 drop-shadow-md">
                  <span className="text-[9px] font-black tracking-widest bg-linear-to-r from-[#eab308] to-[#ca8a04] text-white px-2 py-0.5 rounded shadow-xs shrink-0">
                    TL
                  </span>
                  <span className="text-[12px] sm:text-[13px] font-bold text-[#e2e8f0] truncate max-w-28 sm:max-w-44">
                    {formatHandle(post.translatorName)}
                  </span>
                </div>
              </div>

              {/* 📱 Mobile Actions: Report + Close */}
              <div className="flex items-center gap-1.5 sm:hidden">
                <ReportModal
                  postId={post.origId}
                  postTitle={`Comic by ${post.artistName} (TL by ${post.translatorName})`}
                  thumbnailUrl={post.transMediaUrls[0] || post.origMediaUrls[0]}
                  currentTags={post.tags}
                />
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-xl text-[#8ba0b2] hover:text-white bg-white/5 border border-white/10 active:scale-95"
                  title="Close"
                >
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2.5}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>
            </div>

            {/* Tags Slider */}
            {post.tags && post.tags.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] scrollbar-none py-0.5 max-w-full">
                {post.tags.map((tag) => (
                  <span
                    key={tag.id || tag.slug || tag.name}
                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#132238]/90 text-[#7dd3fc] border border-[#223d63] shrink-0 shadow-xs select-none"
                  >
                    <span className="text-[#38bdf8] opacity-60">#</span>
                    {tag.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Quick Segment Control for Mobile View */}
          <div className="flex sm:hidden items-center justify-between w-full bg-[#050b14] p-1 rounded-xl border border-[#1e2d42] shadow-inner">
            <button
              type="button"
              onClick={() => setMobileTab("trans")}
              className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wider rounded-lg transition-all ${
                mobileTab === "trans"
                  ? "bg-linear-to-r from-[#10b981] to-[#059669] text-white shadow-md"
                  : "text-[#64748b]"
              }`}
            >
              Trans
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("raw")}
              className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wider rounded-lg transition-all ${
                mobileTab === "raw"
                  ? "bg-linear-to-r from-[#f43f5e] to-[#be123c] text-white shadow-md"
                  : "text-[#64748b]"
              }`}
            >
              Raw
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("both")}
              className={`flex-1 py-1.5 text-[11px] font-black uppercase tracking-wider rounded-lg transition-all ${
                mobileTab === "both"
                  ? "bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white shadow-md"
                  : "text-[#64748b]"
              }`}
            >
              Both
            </button>
          </div>

          {/* 💻 Desktop Header Actions */}
          <div className="hidden sm:flex items-center gap-2.5 shrink-0">
            {/* Nút Report Desktop */}
            <ReportModal
              postId={post.origId}
              postTitle={`Comic by ${post.artistName} (TL by ${post.translatorName})`}
              thumbnailUrl={post.transMediaUrls[0] || post.origMediaUrls[0]}
              currentTags={post.tags}
            />

            {/* View on X (Translated Post) */}
            <a
              href={`https://x.com/i/status/${post.transId}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-[#3db4f2]/20 text-[#8ba0b2] hover:text-[#3db4f2] text-[10px] font-black tracking-widest uppercase transition-all border border-white/10 hover:border-[#3db4f2]/50 shadow-sm"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              View on X
            </a>

            {/* Close button */}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-[#64748b] hover:text-rose-400 bg-white/5 hover:bg-rose-500/10 transition-colors border border-transparent hover:border-rose-500/30 hover:cursor-pointer"
              title="Close (Esc)"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* ================= NỘI DUNG ĐỌC TRUYỆN ================= */}
        <div className="overflow-y-auto overflow-x-hidden p-3 sm:p-6 flex-1 pb-32 sm:pb-6 custom-scrollbar bg-[#0f1724]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8 items-start max-w-7xl mx-auto">
            {/* --- COLUMN 1: ORIGINAL RAW --- */}
            <div
              className={`flex flex-col items-center w-full ${
                mobileTab === "trans" ? "hidden md:flex" : "flex"
              }`}
            >
              {/* Header Cột: Tự động đổi Open on Pixiv hoặc Open on X */}
              <div className="w-full flex justify-between items-center mb-2.5 sm:mb-3 px-1 sm:px-2">
                <span className="font-black text-[11px] text-[#f43f5e] uppercase tracking-widest bg-[#f43f5e]/10 px-3 py-1 rounded-full border border-[#f43f5e]/20">
                  Original Raw
                </span>
                <a
                  href={origSourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`text-[#8ba0b2] hover:text-white bg-white/5 active:bg-white/10 px-2.5 py-1 rounded-lg border border-white/10 font-bold text-[10px] tracking-wider transition-colors flex items-center gap-1.5 shrink-0 ${
                    isOrigPixiv
                      ? "hover:bg-[#0096fa]/20 hover:border-[#0096fa]/40 hover:text-[#0096fa]"
                      : "hover:bg-[#f43f5e]/20 hover:border-[#f43f5e]/40"
                  }`}
                >
                  <span>{origSourceLabel}</span>
                  <svg
                    className="w-3 h-3"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2.5}
                      d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                    />
                  </svg>
                </a>
              </div>

              {post.origMediaUrls.length > 0 ? (
                <div className="flex flex-col gap-4 sm:gap-6 w-full max-w-lg">
                  {post.origMediaUrls.map((url, idx) => (
                    <div
                      key={url || idx}
                      className="relative w-full rounded-2xl overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.5)] ring-1 ring-white/10 group bg-[#050b14]"
                    >
                      <Image
                        src={formatImageUrl(url)}
                        alt={`Original art page ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto object-contain block select-none"
                        width={0}
                        height={0}
                        sizes="(max-width: 768px) 100vw, 500px"
                        loading="lazy"
                        unoptimized
                      />

                      {/* Badge số trang góc trên phải */}
                      {post.origMediaUrls.length > 1 && (
                        <div className="absolute top-2.5 right-2.5 bg-black/30 hover:bg-black/60 backdrop-blur-sm text-white/60 hover:text-white transition-all text-[9px] font-bold px-2 py-0.5 rounded-full pointer-events-auto cursor-default">
                          P.{idx + 1}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : isOrigPixiv ? (
                /* Fallback an toàn cho bài Pixiv chưa tải được ảnh (Tránh lỗi crash react-tweet) */
                <div className="w-full max-w-lg p-6 rounded-2xl bg-[#050b14] border border-white/10 text-center flex flex-col items-center justify-center gap-3">
                  <span className="text-2xl">🎨</span>
                  <p className="text-xs text-[#8ba0b2]">
                    Pixiv illustration has no cached raw images.
                  </p>
                  <a
                    href={origSourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-[#0096fa]/20 hover:bg-[#0096fa]/30 text-[#0096fa] text-xs font-bold border border-[#0096fa]/40 transition"
                  >
                    View Artwork on Pixiv
                  </a>
                </div>
              ) : (
                <div
                  className="w-full max-w-lg [data-theme='dark'] [&_.react-tweet-theme]:bg-[#050b14]! [&_.react-tweet-theme]:border-white/10! [&_.react-tweet-theme]:rounded-2xl!"
                  data-theme="dark"
                >
                  <Tweet id={post.origTweetId || post.origId} />
                </div>
              )}
            </div>

            {/* --- COLUMN 2: TRANSLATED --- */}
            <div
              className={`flex flex-col items-center w-full ${
                mobileTab === "raw" ? "hidden md:flex" : "flex"
              }`}
            >
              <div className="w-full flex justify-between items-center mb-2.5 sm:mb-3 px-1 sm:px-2">
                <span className="font-black text-[11px] text-[#3db4f2] uppercase tracking-widest bg-[#3db4f2]/10 px-3 py-1 rounded-full border border-[#3db4f2]/20">
                  Translated ({(post.language || "EN").toUpperCase()})
                </span>
                <a
                  href={`https://x.com/i/status/${post.transId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#8ba0b2] hover:text-white bg-white/5 hover:bg-[#3db4f2]/20 active:bg-white/10 px-2.5 py-1 rounded-lg border border-white/10 hover:border-[#3db4f2]/40 font-bold text-[10px] tracking-wider transition-colors flex items-center gap-1.5 shrink-0"
                >
                  <span>Open on X</span>
                  <svg
                    className="w-3 h-3"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2.5}
                      d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                    />
                  </svg>
                </a>
              </div>

              {post.transMediaUrls.length > 0 ? (
                <div className="flex flex-col gap-4 sm:gap-6 w-full max-w-lg">
                  {post.transMediaUrls.map((url, idx) => (
                    <div
                      key={`${post.transId}-${url || idx}`}
                      className="relative w-full rounded-2xl overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.5)] ring-1 ring-white/10 group bg-[#050b14]"
                    >
                      <Image
                        src={formatImageUrl(url)}
                        alt={`Translated page ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-auto object-contain block select-none"
                        width={0}
                        height={0}
                        sizes="(max-width: 768px) 100vw, 500px"
                        style={{
                          position: "relative",
                          width: "100%",
                          height: "auto",
                        }}
                        loading="lazy"
                        unoptimized
                      />
                      {post.transMediaUrls.length > 1 && (
                        <div className="absolute top-2.5 right-2.5 bg-black/30 hover:bg-black/60 backdrop-blur-sm text-[#3db4f2]/60 hover:text-[#3db4f2] transition-all text-[9px] font-bold px-2 py-0.5 rounded-full pointer-events-auto cursor-default">
                          P.{idx + 1}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  className="w-full max-w-lg [data-theme='dark'] [&_.react-tweet-theme]:bg-[#050b14]! [&_.react-tweet-theme]:border-white/10! [&_.react-tweet-theme]:rounded-2xl! [&_.react-tweet-theme_.react-tweet-quoted-tweet]:hidden!"
                  data-theme="dark"
                >
                  <Tweet id={post.transId} />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ================= FLOATING MOBILE BOTTOM DOCK ================= */}
        <div className="sm:hidden fixed bottom-4 inset-x-3 z-70 bg-[#0a111a]/95 backdrop-blur-xl border border-[#1e2d42] p-2 rounded-2xl flex items-center justify-between gap-2 shadow-[0_10px_40px_rgba(0,0,0,0.8)] ring-1 ring-white/5">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={onPrev}
            className="flex-1 py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-30 border border-white/10 text-white font-black text-[11px] tracking-widest uppercase flex items-center justify-center gap-2 active:scale-95 transition-all"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.5}
                d="M15 19l-7-7 7-7"
              />
            </svg>
            PREV
          </button>

          <span className="text-[9px] uppercase font-black text-[#64748b] shrink-0 tracking-[0.2em] px-2">
            Swipe ⟷
          </span>

          <button
            type="button"
            disabled={!hasNext}
            onClick={onNext}
            className="flex-1 py-2.5 px-3 rounded-xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] disabled:from-white/10 disabled:to-white/10 disabled:text-white/30 text-white font-black text-[11px] tracking-widest uppercase flex items-center justify-center gap-2 active:scale-95 transition-all shadow-[0_0_15px_rgba(61,180,242,0.4)] disabled:shadow-none"
          >
            NEXT
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.5}
                d="M9 5l7 7-7 7"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Global CSS for Custom Scrollbar in Reader Modal */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #1e2d42;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #3db4f2;
        }
      `,
        }}
      />
    </div>
  );
}
