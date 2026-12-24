"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import rawCharactersData from "@/config/characters.json";

interface CharacterItem {
  slug: string;
  name: string;
  jp: string;
  aliases?: string[];
}

const charactersData = rawCharactersData as CharacterItem[];

import type { ReportModalProps } from "@/components/ReportModal";

interface ReportModalDialogProps extends ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CATEGORIES = [
  { value: "UPDATE_TAGS", label: "🏷️ Add / Remove Character Tags" },
  { value: "REPLACE_TAG", label: "🔄 Replace Incorrect Tag" },
  {
    value: "SERIES_SUGGESTION",
    label: "📚 Suggest Series / Chapter Order",
  },
  {
    value: "MERGE_THREAD",
    label: "🧵 Merge Multi-Part Comic Thread",
  },
  {
    value: "ORIGINAL_LINK",
    label: "🔗 Add / Update Original Link (X / Pixiv)",
  },
  { value: "BROKEN_MEDIA", label: "🖼️ Broken / Missing Image" },
  {
    value: "IRRELEVANT_CONTENT",
    label: "🚫 Not Umamusume / Irrelevant Content",
  },
];

// Helper kiểm tra xem URL có đúng định dạng Twitter/X hoặc Pixiv không
function isValidSourceUrl(url: string): boolean {
  if (!url) return false;
  const isTwitter = /(?:twitter\.com|x\.com)\/[a-zA-Z0-9_]+\/status\/\d+/i.test(
    url,
  );
  const isPixiv =
    /pixiv\.net\/(?:en\/)?(?:artworks\/\d+|member_illust\.php\?[^\s]*illust_id=\d+|i\/\d+)/i.test(
      url,
    );
  return isTwitter || isPixiv;
}

export default function ReportModalDialog({
  postId,
  origId,
  transId,
  postTitle,
  thumbnailUrl,
  currentTags = [],
  isOpen,
  onClose,
}: ReportModalDialogProps) {
  const [type, setType] = useState<string>("UPDATE_TAGS");
  const [content, setContent] = useState("");
  const [selectedOldTag, setSelectedOldTag] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [honeypot, setHoneypot] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);

  // State riêng cho mục Broken Image
  const [brokenTarget, setBrokenTarget] = useState<"TRANSLATED" | "ORIGINAL">(
    "TRANSLATED",
  );
  const [brokenUrl, setBrokenUrl] = useState("");
  const [brokenNote, setBrokenNote] = useState("");

  // State cho Series Suggestion & Merge Thread
  const [seriesTitle, setSeriesTitle] = useState("");
  const [seriesOrderInput, setSeriesOrderInput] = useState("");
  const [seriesRelatedUrl, setSeriesRelatedUrl] = useState("");
  const [threadRootUrl, setThreadRootUrl] = useState("");
  const [threadPartNum, setThreadPartNum] = useState("2");

  // Quản lý Custom Dropdown danh mục
  const [isCategoryMenuOpen, setIsCategoryMenuOpen] = useState(false);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);

  // Quản lý Searchable Dropdown cho nhân vật
  const [isCharMenuOpen, setIsCharMenuOpen] = useState(false);
  const [charSearch, setCharSearch] = useState("");

  const modalRef = useRef<HTMLDivElement>(null);
  const charDropdownRef = useRef<HTMLDivElement>(null);

  const handleToggleTag = (tagName: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagName)
        ? prev.filter((t) => t !== tagName)
        : [...prev, tagName],
    );
  };

  const handleClose = useCallback(() => {
    if (isSubmitting) return;
    onClose();
    setContent("");
    setSelectedOldTag("");
    setSelectedTags([]);
    setHoneypot("");
    setStatusMessage(null);
    setIsCharMenuOpen(false);
    setIsCategoryMenuOpen(false);
    setCharSearch("");
    setBrokenTarget("TRANSLATED");
    setBrokenUrl("");
    setBrokenNote("");
    setSeriesTitle("");
    setSeriesOrderInput("");
    setSeriesRelatedUrl("");
    setThreadRootUrl("");
    setThreadPartNum("2");
  }, [isSubmitting, onClose]);

  // Phím tắt Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleClose]);

  // Click outside cho cả 2 dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;

      if (e.target instanceof Element) {
        const el = e.target;
        const rect = el.getBoundingClientRect();

        const isClickOnVerticalScrollbar =
          e.clientX >= rect.left + el.clientLeft + el.clientWidth &&
          e.clientX <= rect.right;

        const isClickOnHorizontalScrollbar =
          e.clientY >= rect.top + el.clientTop + el.clientHeight &&
          e.clientY <= rect.bottom;

        if (isClickOnVerticalScrollbar || isClickOnHorizontalScrollbar) {
          return;
        }
      }

      if (
        charDropdownRef.current &&
        !charDropdownRef.current.contains(target)
      ) {
        setIsCharMenuOpen(false);
      }
      if (
        categoryDropdownRef.current &&
        !categoryDropdownRef.current.contains(target)
      ) {
        setIsCategoryMenuOpen(false);
      }
    };
    if (isCharMenuOpen || isCategoryMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isCharMenuOpen, isCategoryMenuOpen]);

  // Lọc danh sách nhân vật
  const filteredCharacters = charactersData.filter((char) => {
    const query = charSearch.toLowerCase().trim();
    if (!query) return true;
    return (
      char.name.toLowerCase().includes(query) ||
      char.jp.toLowerCase().includes(query) ||
      char.slug.toLowerCase().includes(query) ||
      char.aliases?.some((alias) => alias.toLowerCase().includes(query))
    );
  });

  const isFormValid = () => {
    if (type === "UPDATE_TAGS") {
      return selectedTags.length > 0;
    }
    if (type === "REPLACE_TAG") {
      return Boolean(selectedOldTag.trim() && content.trim());
    }
    if (type === "ORIGINAL_LINK") {
      return Boolean(content.trim());
    }
    if (type === "BROKEN_MEDIA") {
      return Boolean(brokenUrl.trim());
    }
    if (type === "SERIES_SUGGESTION") {
      return Boolean(seriesTitle.trim() || seriesRelatedUrl.trim());
    }
    if (type === "MERGE_THREAD") {
      return Boolean(threadRootUrl.trim());
    }
    if (type === "IRRELEVANT_CONTENT") {
      return true;
    }
    return Boolean(content.trim());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid()) return;

    // Cảnh báo nếu nhập link không phải Twitter/X hoặc Pixiv
    if (type === "ORIGINAL_LINK" && !isValidSourceUrl(content.trim())) {
      setStatusMessage({
        text: "Please enter a valid Twitter/X or Pixiv artwork URL.",
        isError: true,
      });
      return;
    }

    if (type === "BROKEN_MEDIA" && !isValidSourceUrl(brokenUrl.trim())) {
      setStatusMessage({
        text: "Please enter a valid Twitter/X or Pixiv artwork URL.",
        isError: true,
      });
      return;
    }

    setIsSubmitting(true);
    setStatusMessage(null);

    let finalType = type;
    let finalContent = content.trim();

    if (type === "UPDATE_TAGS") {
      finalType = "CHARACTER_TAG";
      finalContent = JSON.stringify({
        action: "UPDATE",
        tags: selectedTags,
        tag: selectedTags.join(", "),
      });
    } else if (type === "REPLACE_TAG") {
      finalType = "CHARACTER_TAG";
      finalContent = JSON.stringify({
        action: "REPLACE",
        oldTag: selectedOldTag.trim(),
        newTag: content.trim(),
      });
    } else if (type === "BROKEN_MEDIA") {
      finalType = "BROKEN_MEDIA";
      finalContent = JSON.stringify({
        target: brokenTarget,
        tweetUrl: brokenUrl.trim(),
        note: brokenNote.trim(),
      });
    } else if (type === "SERIES_SUGGESTION") {
      finalType = "SERIES_SUGGESTION";
      const parsedOrder = seriesOrderInput.trim()
        ? Number(seriesOrderInput.trim())
        : undefined;
      finalContent = JSON.stringify({
        title: seriesTitle.trim() || undefined,
        order:
          parsedOrder !== undefined && Number.isFinite(parsedOrder)
            ? parsedOrder
            : undefined,
        relatedUrl: seriesRelatedUrl.trim() || undefined,
      });
    } else if (type === "MERGE_THREAD") {
      finalType = "MERGE_THREAD";
      const parsedPart = Number(threadPartNum.trim()) || 2;
      finalContent = JSON.stringify({
        rootUrl: threadRootUrl.trim(),
        partNumber: Math.max(2, Math.min(20, parsedPart)),
      });
    } else if (type === "IRRELEVANT_CONTENT") {
      finalType = "IRRELEVANT_CONTENT";
      finalContent = content.trim();
    }

    try {
      const res = await fetch("/api/reports/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId,
          origId,
          transId,
          type: finalType,
          content: finalContent,
          honeypot,
        }),
      });

      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        throw new Error(
          `Server returned status ${res.status} (${res.statusText})`,
        );
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit report.");
      }

      setStatusMessage({
        text: "Thank you! Your report has been sent to our moderators.",
        isError: false,
      });

      setTimeout(() => {
        handleClose();
      }, 1500);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "An unexpected error occurred.";
      setStatusMessage({
        text: message,
        isError: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedCategoryLabel =
    CATEGORIES.find((c) => c.value === type)?.label || CATEGORIES[0].label;

  const modalContent = isOpen ? (
    <div
      className="fixed inset-0 z-99999 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4 animate-in fade-in duration-150"
      onClick={handleClose}
    >
      <div
        ref={modalRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-[#0b1622] border-t sm:border border-[#27364b] rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col text-white relative max-h-[100dvh] sm:max-h-[92vh] overflow-hidden"
      >
        {/* Mobile handle indicator */}
        <div className="w-12 h-1 bg-[#1e2d42] rounded-full mx-auto my-2.5 shrink-0 sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#1e2d42] bg-[#0e1b2a] sm:rounded-t-2xl shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[#3db4f2] text-sm">🚩</span>
            <h3 className="font-bold text-sm text-white">Report Issue</h3>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleClose}
            className="text-[#8ba0b2] hover:text-white transition text-lg px-1 disabled:opacity-50 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Post Preview */}
        <div className="px-5 py-3 bg-[#132032] border-b border-[#1e2d42] flex items-center gap-3 shrink-0">
          {thumbnailUrl && (
            <Image
              src={thumbnailUrl}
              alt="Thumbnail"
              width={40}
              height={40}
              className="w-10 h-10 object-cover rounded border border-[#27364b] shrink-0"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-[#8ba0b2]">Target Post:</div>
            <div className="text-xs font-semibold text-zinc-200 truncate">
              {postTitle || `ID: ${postId}`}
            </div>
          </div>
        </div>

        {/* Form Body - Thiết lập cuộn linh hoạt theo bàn phím */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 overflow-hidden"
        >
          {/* Vùng chứa nội dung nhập liệu tự động thu nhỏ có thanh cuộn */}
          <div className="p-5 space-y-4 overflow-y-auto flex-1 overscroll-contain pb-24">
            {/* Honeypot field */}
            <div className="hidden" aria-hidden="true">
              <input
                type="text"
                name="website_verify"
                tabIndex={-1}
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                autoComplete="off"
              />
            </div>

            {/* 1. CUSTOM ISSUE CATEGORY */}
            <div ref={categoryDropdownRef} className="relative">
              <label className="block text-xs font-medium text-[#8ba0b2] mb-1.5">
                Issue Category
              </label>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsCategoryMenuOpen((prev) => !prev)}
                className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#3db4f2] text-xs text-left text-white rounded-xl px-3.5 py-3 flex items-center justify-between transition cursor-pointer disabled:opacity-50"
              >
                <span className="font-semibold text-white truncate pr-2">
                  {selectedCategoryLabel}
                </span>
                <span className="text-[#8ba0b2] text-[10px] shrink-0">
                  {isCategoryMenuOpen ? "▲" : "▼"}
                </span>
              </button>

              {isCategoryMenuOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-[#0e1b2a] border border-[#27364b] rounded-xl shadow-2xl z-70 overflow-hidden divide-y divide-[#1e2d42] max-h-56 overflow-y-auto overscroll-contain">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => {
                        setType(cat.value);
                        setContent("");
                        setSelectedOldTag("");
                        setSelectedTags([]);
                        setIsCharMenuOpen(false);
                        setCharSearch("");
                        setIsCategoryMenuOpen(false);
                        setBrokenUrl("");
                        setBrokenNote("");
                        setSeriesTitle("");
                        setSeriesOrderInput("");
                        setSeriesRelatedUrl("");
                        setThreadRootUrl("");
                        setThreadPartNum("2");
                      }}
                      className={`w-full text-left px-3.5 py-2.5 text-xs transition cursor-pointer flex items-center justify-between hover:bg-[#1a2b40] ${
                        type === cat.value
                          ? "bg-[#1f3652] text-[#3db4f2] font-bold"
                          : "text-zinc-200"
                      }`}
                    >
                      <span className="truncate pr-2">{cat.label}</span>
                      {type === cat.value && (
                        <span className="text-[#3db4f2] text-xs shrink-0">
                          ✓
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 2. DYNAMIC FIELDS */}
            <div>
              {/* 🌟 UPDATE TAGS */}
              {type === "UPDATE_TAGS" && (
                <div className="space-y-5">
                  {/* PHẦN 1: TÌM & THÊM NHÂN VẬT MỚI */}
                  <div>
                    <label className="block text-xs font-medium text-[#8ba0b2] mb-1.5">
                      1. Add Missing Characters:
                    </label>
                    <div ref={charDropdownRef} className="relative">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => setIsCharMenuOpen((prev) => !prev)}
                        className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#3db4f2] text-xs text-left text-white rounded-xl px-3.5 py-3 flex items-center justify-between transition cursor-pointer disabled:opacity-50"
                      >
                        <span className="text-[#5a6f82]">
                          -- Search and add characters --
                        </span>
                        <span className="text-[#8ba0b2] text-[10px] ml-2 shrink-0">
                          {isCharMenuOpen ? "▲" : "▼"}
                        </span>
                      </button>

                      {isCharMenuOpen && (
                        <div className="absolute top-full left-0 right-0 mt-1.5 bg-[#0e1b2a] border border-[#27364b] rounded-xl shadow-2xl z-60 overflow-hidden flex flex-col">
                          <div className="p-2 border-b border-[#1e2d42] bg-[#132032]">
                            <input
                              type="text"
                              autoFocus
                              value={charSearch}
                              onChange={(e) => setCharSearch(e.target.value)}
                              placeholder="Type to filter (e.g. Spe, Suzuka, スペ)..."
                              className="w-full bg-[#182638] border border-[#2b3c52] focus:border-[#3db4f2] text-xs text-white placeholder-[#5a6f82] rounded-lg px-2.5 py-1.5 focus:outline-none transition"
                            />
                          </div>
                          <div className="max-h-48 overflow-y-auto divide-y divide-[#1e2d42]/50 overscroll-contain">
                            {filteredCharacters.length > 0 ? (
                              filteredCharacters.map((char) => {
                                // Chặn hiển thị những nhân vật đã có trong truyện rồi
                                const isAlreadyInPost = currentTags.some(
                                  (t) => t.name === char.name,
                                );
                                if (isAlreadyInPost) return null;

                                const isSelected = selectedTags.includes(
                                  char.name,
                                );
                                return (
                                  <button
                                    type="button"
                                    key={char.slug}
                                    onClick={() => {
                                      handleToggleTag(char.name);
                                      setCharSearch(""); // Tự động xoá text sau khi chọn
                                    }}
                                    className={`w-full text-left px-3 py-2 text-xs transition cursor-pointer flex items-center justify-between hover:bg-[#1a2b40] ${
                                      isSelected
                                        ? "bg-[#1f3652] text-[#3db4f2] font-semibold"
                                        : "text-zinc-200"
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 truncate pr-2">
                                      {isSelected && (
                                        <span className="text-[#3db4f2] text-xs font-bold shrink-0">
                                          ✓
                                        </span>
                                      )}
                                      <span className="truncate">
                                        {char.name}
                                      </span>
                                    </div>
                                    <span className="text-[11px] text-[#8ba0b2] shrink-0 whitespace-nowrap">
                                      {char.jp}
                                    </span>
                                  </button>
                                );
                              })
                            ) : (
                              <div className="px-3 py-4 text-center text-xs text-[#5a6f82]">
                                No character matched &quot;{charSearch}&quot;
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Hiển thị những nhân vật mới vừa được thêm */}
                    {selectedTags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {selectedTags
                          .filter((tagName) => !tagName.startsWith("REMOVE::")) // 🌟 THÊM DÒNG NÀY ĐỂ LỌC
                          .map((tagName) => (
                            <span
                              key={tagName}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/50 text-emerald-400 text-xs font-semibold shadow-xs animate-in fade-in zoom-in-95"
                            >
                              <span>+ {tagName}</span>
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => handleToggleTag(tagName)}
                                className="hover:text-emerald-200 text-xs font-bold leading-none cursor-pointer p-0.5"
                              >
                                ✕
                              </button>
                            </span>
                          ))}
                      </div>
                    )}
                  </div>

                  <div className="border-t border-[#1e2d42] pt-4" />

                  {/* PHẦN 2: XOÁ NHỮNG NHÂN VẬT ĐÃ CÓ (SAI/DƯ) */}
                  <div>
                    <label className="block text-xs font-medium text-[#8ba0b2] mb-2">
                      2. Remove Incorrect / Redundant Characters:
                    </label>
                    {currentTags.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {currentTags.map((t) => {
                          const isMarkedForRemoval = selectedTags.includes(
                            `REMOVE::${t.name}`,
                          );
                          return (
                            <button
                              key={t.id || t.name}
                              type="button"
                              disabled={isSubmitting}
                              onClick={() =>
                                handleToggleTag(`REMOVE::${t.name}`)
                              }
                              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                                isMarkedForRemoval
                                  ? "bg-rose-500/20 border-rose-500 text-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.3)] scale-105"
                                  : "bg-[#151f2e] border-[#27364b] hover:border-rose-500/50 text-[#bcbedc]"
                              }`}
                            >
                              <span
                                className={
                                  isMarkedForRemoval
                                    ? "line-through opacity-70"
                                    : ""
                                }
                              >
                                🏷️ {t.name}
                              </span>
                              {isMarkedForRemoval ? (
                                <span className="text-xs font-black shrink-0">
                                  Undo
                                </span>
                              ) : (
                                <span className="text-[10px] text-[#5a6f82] shrink-0">
                                  ✖
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-zinc-400 bg-[#151f2e] p-3 rounded-xl border border-[#27364b]">
                        This post currently has no character tags.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* REPLACE TAG (1 - 1) */}
              {type === "REPLACE_TAG" && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#8ba0b2] mb-2">
                      1. Select Tag to Replace:
                    </label>
                    {currentTags.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {currentTags.map((t) => {
                          const isSelected = selectedOldTag === t.name;
                          return (
                            <button
                              key={t.id || t.name}
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => setSelectedOldTag(t.name)}
                              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                isSelected
                                  ? "bg-amber-500/20 border-amber-500 text-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.3)]"
                                  : "bg-[#151f2e] border-[#27364b] hover:border-amber-500/50 text-[#bcbedc]"
                              }`}
                            >
                              🏷️ {t.name}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-amber-400/90 bg-amber-400/10 p-3 rounded-xl border border-amber-400/20">
                        This post currently has no tags to replace.
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#8ba0b2] mb-1.5">
                      2. Correct Replacement Character:
                    </label>
                    <div ref={charDropdownRef} className="relative">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => setIsCharMenuOpen((prev) => !prev)}
                        className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#3db4f2] text-xs text-left text-white rounded-xl px-3.5 py-3 flex items-center justify-between transition cursor-pointer disabled:opacity-50"
                      >
                        <span
                          className={
                            content
                              ? "text-white font-medium"
                              : "text-[#5a6f82]"
                          }
                        >
                          {content || "-- Choose replacement character --"}
                        </span>
                        <span className="text-[#8ba0b2] text-[10px] ml-2">
                          {isCharMenuOpen ? "▲" : "▼"}
                        </span>
                      </button>

                      {isCharMenuOpen && (
                        <div className="absolute top-full left-0 right-0 mt-1.5 bg-[#0e1b2a] border border-[#27364b] rounded-xl shadow-2xl z-60 overflow-hidden flex flex-col">
                          <div className="p-2 border-b border-[#1e2d42] bg-[#132032]">
                            <input
                              type="text"
                              autoFocus
                              value={charSearch}
                              onChange={(e) => setCharSearch(e.target.value)}
                              placeholder="Type to filter (e.g. Spe, Suzuka, スペ)..."
                              className="w-full bg-[#182638] border border-[#2b3c52] focus:border-[#3db4f2] text-xs text-white placeholder-[#5a6f82] rounded-lg px-2.5 py-1.5 focus:outline-none transition"
                            />
                          </div>
                          <div className="max-h-48 overflow-y-auto divide-y divide-[#1e2d42]/50 overscroll-contain">
                            {filteredCharacters.length > 0 ? (
                              filteredCharacters.map((char) => (
                                <button
                                  type="button"
                                  key={char.slug}
                                  onClick={() => {
                                    setContent(char.name);
                                    setIsCharMenuOpen(false);
                                    setCharSearch("");
                                  }}
                                  className={`w-full text-left px-3 py-2 text-xs transition cursor-pointer flex items-center justify-between hover:bg-[#1a2b40] ${
                                    content === char.name
                                      ? "bg-[#1f3652] text-[#3db4f2] font-semibold"
                                      : "text-zinc-200"
                                  }`}
                                >
                                  <span className="truncate pr-2">
                                    {char.name}
                                  </span>
                                  <span className="text-[11px] text-[#8ba0b2] shrink-0 whitespace-nowrap">
                                    {char.jp}
                                  </span>
                                </button>
                              ))
                            ) : (
                              <div className="px-3 py-4 text-center text-xs text-[#5a6f82]">
                                No character matched &quot;{charSearch}&quot;
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 🌟 ORIGINAL LINK: HỖ TRỢ CẢ TWITTER VÀ PIXIV */}
              {type === "ORIGINAL_LINK" && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#8ba0b2]">
                    Original Post Link (X / Twitter or Pixiv):
                  </label>
                  <input
                    type="url"
                    required
                    disabled={isSubmitting}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="https://x.com/.../status/... or https://pixiv.net/artworks/..."
                    className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#3db4f2] text-xs text-white placeholder-[#5a6f82] rounded-xl px-3.5 py-3 focus:outline-none transition disabled:opacity-50"
                  />
                  <p className="text-[11px] text-[#5a6f82] leading-tight">
                    Supports X.com / Twitter status links and Pixiv artwork
                    URLs.
                  </p>
                </div>
              )}

              {/* 🌟 BROKEN MEDIA: HỖ TRỢ NGUỒN TWITTER VÀ PIXIV */}
              {type === "BROKEN_MEDIA" && (
                <div className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#8ba0b2] mb-1.5">
                      Select Image Source to Fix:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => setBrokenTarget("TRANSLATED")}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          brokenTarget === "TRANSLATED"
                            ? "bg-[#3db4f2]/20 border-[#3db4f2] text-[#3db4f2] shadow-[0_0_12px_rgba(61,180,242,0.25)]"
                            : "bg-[#151f2e] border-[#27364b] hover:border-[#3db4f2]/50 text-[#8ba0b2] hover:text-white"
                        }`}
                      >
                        <span className="truncate">🌐 Translated Image</span>
                        {brokenTarget === "TRANSLATED" && (
                          <span className="shrink-0">✓</span>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => setBrokenTarget("ORIGINAL")}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          brokenTarget === "ORIGINAL"
                            ? "bg-[#3db4f2]/20 border-[#3db4f2] text-[#3db4f2] shadow-[0_0_12px_rgba(61,180,242,0.25)]"
                            : "bg-[#151f2e] border-[#27364b] hover:border-[#3db4f2]/50 text-[#8ba0b2] hover:text-white"
                        }`}
                      >
                        <span className="truncate">🇯🇵 Original / Raw</span>
                        {brokenTarget === "ORIGINAL" && (
                          <span className="shrink-0">✓</span>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#8ba0b2]">
                      Source Post Link (X / Twitter or Pixiv):
                    </label>
                    <input
                      type="url"
                      required
                      disabled={isSubmitting}
                      value={brokenUrl}
                      onChange={(e) => setBrokenUrl(e.target.value)}
                      placeholder="https://x.com/.../status/... or https://pixiv.net/artworks/..."
                      className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#3db4f2] text-xs text-white placeholder-[#5a6f82] rounded-xl px-3.5 py-3 focus:outline-none transition disabled:opacity-50"
                    />
                    <p className="text-[11px] text-[#5a6f82] leading-tight">
                      Provide the Twitter/X or Pixiv link containing the
                      replacement images.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#8ba0b2] mb-1.5">
                      Additional Notes (Optional):
                    </label>
                    <textarea
                      rows={2}
                      disabled={isSubmitting}
                      value={brokenNote}
                      onChange={(e) => setBrokenNote(e.target.value)}
                      placeholder="e.g. page 2 is missing, wrong resolution,..."
                      className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#3db4f2] text-xs text-white placeholder-[#5a6f82] rounded-xl p-3 focus:outline-none transition disabled:opacity-50 resize-none"
                    />
                  </div>
                </div>
              )}

              {/* 🌟 SERIES SUGGESTION */}
              {type === "SERIES_SUGGESTION" && (
                <div className="space-y-3.5">
                  <div className="text-xs text-amber-300 bg-amber-500/10 p-3 rounded-xl border border-amber-500/25 leading-relaxed">
                    Suggest assigning this comic to an ongoing Series or updating
                    its chapter number.
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#8ba0b2]">
                      Series Title:
                    </label>
                    <input
                      type="text"
                      disabled={isSubmitting}
                      value={seriesTitle}
                      onChange={(e) => setSeriesTitle(e.target.value)}
                      placeholder="e.g. Eishin Flash's Love Course"
                      className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#f59e0b] text-xs text-white placeholder-[#5a6f82] rounded-xl px-3.5 py-2.5 focus:outline-none transition"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#8ba0b2]">
                        Chapter / Order (Optional):
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        disabled={isSubmitting}
                        value={seriesOrderInput}
                        onChange={(e) => setSeriesOrderInput(e.target.value)}
                        placeholder="e.g. 3 or 2.5"
                        className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#f59e0b] text-xs text-white placeholder-[#5a6f82] rounded-xl px-3 py-2.5 focus:outline-none transition"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#8ba0b2]">
                        Existing Series / Ch. Link:
                      </label>
                      <input
                        type="text"
                        disabled={isSubmitting}
                        value={seriesRelatedUrl}
                        onChange={(e) => setSeriesRelatedUrl(e.target.value)}
                        placeholder="/series/... or /post/..."
                        className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#f59e0b] text-xs text-white placeholder-[#5a6f82] rounded-xl px-3 py-2.5 focus:outline-none transition"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 🌟 MERGE MULTI-PART THREAD */}
              {type === "MERGE_THREAD" && (
                <div className="space-y-3.5">
                  <div className="text-xs text-emerald-300 bg-emerald-500/10 p-3 rounded-xl border border-emerald-500/25 leading-relaxed">
                    Use this when a multi-tweet comic (Part 2, Part 3...) was
                    indexed separately from Part 1.
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#8ba0b2]">
                      Part 1 (Root) Link or Tweet ID:
                    </label>
                    <input
                      type="text"
                      required
                      disabled={isSubmitting}
                      value={threadRootUrl}
                      onChange={(e) => setThreadRootUrl(e.target.value)}
                      placeholder="https://x.com/.../status/... or https://uma-index.top/post/..."
                      className="w-full bg-[#151f2e] border border-[#27364b] focus:border-emerald-400 text-xs text-white placeholder-[#5a6f82] rounded-xl px-3.5 py-2.5 focus:outline-none transition"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#8ba0b2]">
                      Part Number of This Post:
                    </label>
                    <input
                      type="number"
                      min="2"
                      max="20"
                      disabled={isSubmitting}
                      value={threadPartNum}
                      onChange={(e) => setThreadPartNum(e.target.value)}
                      className="w-28 bg-[#151f2e] border border-[#27364b] focus:border-emerald-400 text-xs text-white rounded-xl px-3 py-2.5 focus:outline-none transition"
                    />
                  </div>
                </div>
              )}

              {/* 🌟 IRRELEVANT CONTENT (NOT UMAMUSUME) */}
              {type === "IRRELEVANT_CONTENT" && (
                <div className="space-y-3">
                  <div className="text-xs text-rose-400 bg-rose-500/10 p-3 rounded-xl border border-rose-500/20 leading-relaxed">
                    Flag this post if it contains content entirely unrelated to
                    Umamusume (e.g., Blue Archive, Genshin, etc.) or is spam.
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#8ba0b2] mb-1.5">
                      Additional Notes (Optional):
                    </label>
                    <textarea
                      rows={2}
                      disabled={isSubmitting}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      placeholder="Briefly explain what this comic is actually about..."
                      className="w-full bg-[#151f2e] border border-[#27364b] focus:border-[#3db4f2] text-xs text-white placeholder-[#5a6f82] rounded-xl p-3 focus:outline-none transition disabled:opacity-50 resize-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Status Message */}
            {statusMessage && (
              <div
                className={`p-3 rounded-xl text-xs font-medium ${
                  statusMessage.isError
                    ? "bg-rose-500/10 border border-rose-500/30 text-rose-400"
                    : "bg-emerald-500/10 border border-emerald-500/30 text-emerald-400"
                }`}
              >
                {statusMessage.text}
              </div>
            )}
          </div>

          {/* Footer Actions - Cố định (Sticky) ở dưới cùng để không bị che khuất */}
          <div className="sticky bottom-0 bg-[#0b1622] border-t border-[#1e2d42] p-4 flex items-center justify-end gap-2.5 z-50 shrink-0">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleClose}
              className="px-4 py-2.5 rounded-xl bg-[#151f2e] hover:bg-[#1e2d42] border border-[#27364b] text-xs text-gray-300 transition disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !isFormValid()}
              className="px-5 py-2.5 rounded-xl bg-[#3db4f2] hover:bg-[#3db4f2]/80 text-black text-xs font-bold transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer shadow-[0_0_15px_rgba(61,180,242,0.3)] disabled:shadow-none"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                  <span>Submitting...</span>
                </>
              ) : (
                <span>Submit Report</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  if (!isOpen || typeof document === "undefined") return null;
  return createPortal(modalContent, document.body);
}
