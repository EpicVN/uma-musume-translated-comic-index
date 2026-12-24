"use client";

import { useState, FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  formatHandle,
  type AdminTagOption,
  type CompactSeriesOption,
  type EditableComicTarget,
  type NotifyFn,
} from "./types";

interface ComicEditorModalProps {
  comic: EditableComicTarget;
  tagOptions: AdminTagOption[];
  seriesOptions: CompactSeriesOption[];
  onClose: () => void;
  onSaved: () => void;
  notify: NotifyFn;
}

type EditorSection = "tags" | "series" | "source" | "media" | "thread";

export default function ComicEditorModal({
  comic,
  tagOptions,
  seriesOptions,
  onClose,
  onSaved,
  notify,
}: ComicEditorModalProps) {
  const [section, setSection] = useState<EditorSection>("tags");

  // Preview panel state
  const [previewMode, setPreviewMode] = useState<"tl" | "raw">("tl");
  const [tlImages, setTlImages] = useState<string[]>(
    comic.mediaUrls.length > 0 ? comic.mediaUrls : comic.thumbnail ? [comic.thumbnail] : []
  );
  const [rawImages, setRawImages] = useState<string[]>(comic.origMediaUrls || []);
  const [pageIdx, setPageIdx] = useState(0);

  // 1. Character Tags state
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(
    comic.tags.map((t) => t.slug)
  );
  const [tagSearch, setTagSearch] = useState("");

  // 2. Series state
  const [seriesSearch, setSeriesSearch] = useState("");
  const [seriesId, setSeriesId] = useState<string>(comic.series?.id || "");
  const [seriesOrder, setSeriesOrder] = useState<string>(
    comic.seriesOrder !== null && comic.seriesOrder !== undefined
      ? String(comic.seriesOrder)
      : ""
  );
  const [chapterLabel, setChapterLabel] = useState<string>(comic.chapterLabel || "");

  // 3. Original Link (Discord Bot parity)
  const [origLinkUrl, setOrigLinkUrl] = useState<string>(comic.origTweetUrl || "");
  const [autoFetchSource, setAutoFetchSource] = useState(true);

  // 4. Fix Broken Media (Discord Bot parity)
  const [mediaTarget, setMediaTarget] = useState<"TRANSLATED" | "ORIGINAL">("TRANSLATED");
  const [mediaSourceUrl, setMediaSourceUrl] = useState<string>(comic.transTweetUrl || "");

  // 5. Merge Thread + Danger zone
  const [threadRootUrl, setThreadRootUrl] = useState("");
  const [threadPartNum, setThreadPartNum] = useState("2");

  const [busy, setBusy] = useState(false);

  const activeImages = previewMode === "tl" ? tlImages : rawImages;
  const safeIdx = activeImages.length > 0 ? Math.min(pageIdx, activeImages.length - 1) : 0;
  const currentImg = activeImages[safeIdx] || "";

  function toggleTagSlug(slug: string) {
    setSelectedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  }

  async function handleSaveTagsAndSeries() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/posts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_POST",
          origPostId: comic.origId,
          tagSlugs: selectedSlugs,
          seriesId: seriesId || null,
          seriesOrder: seriesOrder.trim() === "" ? null : Number(seriesOrder),
          chapterLabel: chapterLabel.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Failed to save changes", "error");
      } else {
        notify("Updated characters & series!");
        onSaved();
        onClose();
      }
    } catch {
      notify("Network error while saving", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateOriginalLink(e: FormEvent) {
    e.preventDefault();
    if (!origLinkUrl.trim() || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/posts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_ORIGINAL_LINK",
          origPostId: comic.origId,
          transPostId: comic.transId,
          sourceUrl: origLinkUrl.trim(),
          autoFetch: autoFetchSource,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Could not update original link", "error");
      } else {
        notify(data.note || "Original source updated!");
        onSaved();
      }
    } catch {
      notify("Network error while fetching source", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleFixBrokenMedia(e: FormEvent) {
    e.preventDefault();
    if (!mediaSourceUrl.trim() || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/posts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "FIX_BROKEN_MEDIA",
          origPostId: comic.origId,
          transPostId: comic.transId,
          target: mediaTarget,
          sourceUrl: mediaSourceUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Could not restore images", "error");
      } else {
        if (Array.isArray(data.mediaUrls) && data.mediaUrls.length > 0) {
          if (mediaTarget === "ORIGINAL") {
            setRawImages(data.mediaUrls);
            setPreviewMode("raw");
          } else {
            setTlImages(data.mediaUrls);
            setPreviewMode("tl");
          }
          setPageIdx(0);
        }
        notify(data.note || "Images restored!");
        onSaved();
      }
    } catch {
      notify("Network error while restoring images", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleMergeIntoThread(e: FormEvent) {
    e.preventDefault();
    if (!threadRootUrl.trim() || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rootQuery: threadRootUrl.trim(),
          childQuery: comic.transId,
          partNumber: threadPartNum.trim() ? Number(threadPartNum) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Could not merge thread", "error");
      } else {
        notify(`Attached as Part ${data.partNumber}!`);
        onSaved();
        onClose();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickBlacklist(handle: string, role: "ARTIST" | "TRANSLATOR") {
    const clean = formatHandle(handle);
    if (!window.confirm(`Block ${clean} (${role}) from the automatic crawler?`)) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/blacklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: clean,
          type: role,
          reason: "Blocked via Web Mod Studio",
        }),
      });
      if (!res.ok) {
        notify("Could not add to blacklist", "error");
      } else {
        notify(`Added ${clean} to blacklist!`);
        onSaved();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteComic() {
    if (
      !window.confirm(
        `Permanently delete comic by ${formatHandle(comic.artistHandle)} (TL ${formatHandle(comic.translatorHandle)})? This cannot be undone.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(
        `/api/admin/posts?origPostId=${encodeURIComponent(comic.origId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        notify("Failed to delete comic", "error");
      } else {
        notify("Comic permanently deleted");
        onSaved();
        onClose();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusy(false);
    }
  }

  const themeEventOptions = tagOptions.filter(
    (t) => t.category === "THEME" || t.category === "EVENT",
  );

  const filteredTags = tagOptions.filter((t) => {
    if (t.category === "THEME" || t.category === "EVENT") return false;
    if (!tagSearch.trim()) return true;
    const q = tagSearch.trim().toLowerCase();
    return (
      t.name.toLowerCase().includes(q) ||
      t.slug.toLowerCase().includes(q) ||
      (t.jpName || "").toLowerCase().includes(q) ||
      t.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });

  const filteredSeries = seriesOptions.filter((s) => {
    if (!seriesSearch.trim()) return true;
    return s.title.toLowerCase().includes(seriesSearch.trim().toLowerCase());
  });

  const sectionTabs: { key: EditorSection; icon: string; label: string }[] = [
    { key: "tags", icon: "🏷️", label: "Tags & Themes" },
    { key: "series", icon: "📚", label: "Series" },
    { key: "source", icon: "🔗", label: "Original Link" },
    { key: "media", icon: "🖼️", label: "Fix Images" },
    { key: "thread", icon: "🧵", label: "Thread & Delete" },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-5xl max-h-[93vh] flex flex-col overflow-hidden rounded-3xl bg-[#0f1b2b] border border-[#284263] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        {/* Top colorful strip */}
        <div className="h-1.5 w-full bg-linear-to-r from-[#3db4f2] via-[#34d399] to-[#f59e0b] shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-[#0d1726]">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-black text-white truncate">
              Edit Comic
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#8ba3bc] mt-0.5">
              <span>
                Artist <strong className="text-rose-300">{formatHandle(comic.artistHandle)}</strong>
              </span>
              <span className="text-[#455e79]">•</span>
              <span>
                TL <strong className="text-amber-300">{formatHandle(comic.translatorHandle)}</strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href={`/post/${comic.transId}`}
              target="_blank"
              className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#3db4f2] transition-colors"
            >
              Open Reader ↗
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/15 text-sm text-[#94adc6] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body: 2 Columns (Left: Visual Comic Preview, Right: Friendly Tools) */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* LEFT: Visual Comic Preview */}
          <div className="lg:col-span-5 bg-[#09111c] border-b lg:border-b-0 lg:border-r border-white/10 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-xl bg-[#0f1b2b] p-1 border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewMode("tl");
                    setPageIdx(0);
                  }}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    previewMode === "tl"
                      ? "bg-[#3db4f2] text-[#071320]"
                      : "text-[#8ba3bc] hover:text-white"
                  }`}
                >
                  🌐 Translated ({tlImages.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewMode("raw");
                    setPageIdx(0);
                  }}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    previewMode === "raw"
                      ? "bg-amber-400 text-[#071320]"
                      : "text-[#8ba3bc] hover:text-white"
                  }`}
                >
                  🇯🇵 Raw ({rawImages.length})
                </button>
              </div>

              {activeImages.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeIdx <= 0}
                    onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
                    className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 text-xs text-white cursor-pointer"
                  >
                    ‹
                  </button>
                  <span className="text-[11px] font-bold text-[#94adc6] min-w-[38px] text-center">
                    {safeIdx + 1}/{activeImages.length}
                  </span>
                  <button
                    type="button"
                    disabled={safeIdx >= activeImages.length - 1}
                    onClick={() =>
                      setPageIdx((i) => Math.min(activeImages.length - 1, i + 1))
                    }
                    className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 text-xs text-white cursor-pointer"
                  >
                    ›
                  </button>
                </div>
              )}
            </div>

            {/* Image viewport */}
            <div className="relative w-full aspect-[4/5] max-h-[380px] lg:max-h-[460px] rounded-2xl overflow-hidden bg-[#060c14] border border-white/10 flex items-center justify-center">
              {currentImg ? (
                <Image
                  src={currentImg}
                  alt="Comic page preview"
                  fill
                  unoptimized
                  className="object-contain"
                />
              ) : (
                <div className="text-center px-6">
                  <div className="text-3xl mb-1.5">🖼️</div>
                  <p className="text-xs text-[#7a93a8]">
                    No {previewMode === "raw" ? "raw" : "translated"} images yet — use the{" "}
                    <strong className="text-white">Fix Images</strong> tab to re-fetch!
                  </p>
                </div>
              )}
            </div>

            {/* Quick external links */}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {comic.transTweetUrl && (
                <a
                  href={comic.transTweetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-[#94adc6] hover:text-white font-semibold transition-colors"
                >
                  Translated Post on X ↗
                </a>
              )}
              {comic.origTweetUrl && (
                <a
                  href={comic.origTweetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-[#94adc6] hover:text-white font-semibold transition-colors"
                >
                  Original Source ↗
                </a>
              )}
            </div>
          </div>

          {/* RIGHT: Interactive Editor Tabs */}
          <div className="lg:col-span-7 p-4 sm:p-5 flex flex-col gap-4">
            {/* Section Pill Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {sectionTabs.map((t) => {
                const active = section === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setSection(t.key)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                      active
                        ? "bg-[#3db4f2]/20 border-[#3db4f2] text-white shadow-[0_0_12px_rgba(61,180,242,0.2)]"
                        : "bg-[#0a1320] border-white/10 text-[#8ba3bc] hover:text-white hover:border-white/20"
                    }`}
                  >
                    <span>{t.icon}</span>
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: CHARACTER TAGS WITH UMA PORTRAITS */}
            {section === "tags" && (
              <div className="space-y-3 flex-1 flex flex-col">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#cbd5e1]">
                    Selected Tags ({selectedSlugs.length})
                  </span>
                  {selectedSlugs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSlugs([])}
                      className="text-[11px] font-bold text-rose-300 hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {/* Selected Uma chips with avatars */}
                <div className="flex flex-wrap gap-1.5 min-h-[40px] p-2.5 rounded-2xl bg-[#09121e] border border-[#1f344e]">
                  {selectedSlugs.length === 0 ? (
                    <span className="text-xs text-[#647b93] self-center px-1">
                      Check the preview on the left and tap any Uma below to tag her!
                    </span>
                  ) : (
                    selectedSlugs.map((slug) => {
                      const opt = tagOptions.find((t) => t.slug === slug);
                      return (
                        <button
                          key={slug}
                          type="button"
                          onClick={() => toggleTagSlug(slug)}
                          style={{ borderColor: `${opt?.colorCode || "#3db4f2"}88` }}
                          className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#132338] border text-xs font-bold text-white hover:bg-rose-500/25 hover:border-rose-400 transition-all cursor-pointer"
                        >
                          {opt?.thumbImg ? (
                            <span className="relative w-5 h-5 rounded-full overflow-hidden bg-white/10 shrink-0">
                              <Image
                                src={opt.thumbImg}
                                alt={opt.name}
                                fill
                                unoptimized
                                className="object-cover object-top"
                              />
                            </span>
                          ) : (
                            <span
                              className="w-3 h-3 rounded-full ml-1 shrink-0"
                              style={{ backgroundColor: opt?.colorCode || "#3db4f2" }}
                            />
                          )}
                          <span>{opt?.name || slug}</span>
                          <span className="text-white/55 text-[10px]">✕</span>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Quick 1-click Themes & Events Strip */}
                {themeEventOptions.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-black uppercase tracking-wider text-[#7f9bb5]">
                      Themes &amp; Events
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {themeEventOptions.map((t) => {
                        const picked = selectedSlugs.includes(t.slug);
                        return (
                          <button
                            key={t.slug}
                            type="button"
                            onClick={() => toggleTagSlug(t.slug)}
                            style={
                              picked
                                ? {
                                    borderColor: t.colorCode,
                                    backgroundColor: `${t.colorCode}2b`,
                                    color: "#ffffff",
                                  }
                                : undefined
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                              picked
                                ? "shadow-xs"
                                : "bg-[#09121e] border-[#1f344e] text-[#94adc6] hover:text-white hover:border-white/25"
                            }`}
                          >
                            {t.emoji && <span>{t.emoji}</span>}
                            <span>{t.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Search Input */}
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-[#647b93]">
                    🔍
                  </span>
                  <input
                    type="text"
                    value={tagSearch}
                    onChange={(e) => setTagSearch(e.target.value)}
                    placeholder="Search EN, JP, or nickname (Golshi, Teio, タキオン)..."
                    className="w-full rounded-2xl bg-[#09121e] border border-[#223854] focus:border-[#3db4f2] focus:outline-none pl-9 pr-4 py-2.5 text-xs text-white placeholder-[#526982]"
                  />
                </div>

                {/* Portrait Grid */}
                <div className="max-h-64 overflow-y-auto rounded-2xl bg-[#09121e] border border-[#1f344e] p-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {filteredTags.slice(0, 72).map((t) => {
                    const picked = selectedSlugs.includes(t.slug);
                    return (
                      <button
                        key={t.slug}
                        type="button"
                        onClick={() => toggleTagSlug(t.slug)}
                        style={
                          picked
                            ? {
                                borderColor: t.colorCode,
                                backgroundColor: `${t.colorCode}24`,
                              }
                            : undefined
                        }
                        className={`flex items-center gap-2 p-1.5 rounded-xl text-left border transition-all cursor-pointer ${
                          picked
                            ? "text-white shadow-sm"
                            : "bg-[#101d2e] border-transparent hover:border-[#2a4566] text-[#cbd5e1]"
                        }`}
                      >
                        {t.thumbImg ? (
                          <span
                            className="relative w-7 h-7 rounded-full overflow-hidden shrink-0 border"
                            style={{ borderColor: `${t.colorCode}99`, backgroundColor: "#162436" }}
                          >
                            <Image
                              src={t.thumbImg}
                              alt={t.name}
                              fill
                              unoptimized
                              className="object-cover object-top"
                            />
                          </span>
                        ) : (
                          <span
                            className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-[10px] font-black text-white"
                            style={{ backgroundColor: `${t.colorCode}44`, border: `1px solid ${t.colorCode}` }}
                          >
                            {t.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-bold truncate leading-tight">
                            {t.name}
                          </div>
                          {t.jpName && (
                            <div className="text-[9px] text-[#7a93a8] truncate leading-tight">
                              {t.jpName}
                            </div>
                          )}
                        </div>
                        {picked && <span className="text-[11px] text-emerald-300 pr-1">✓</span>}
                      </button>
                    );
                  })}
                </div>

                <div className="flex justify-end gap-2 pt-2 mt-auto border-t border-white/10">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#a9c0d6] cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveTagsAndSeries}
                    className="px-5 py-2.5 rounded-xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] hover:brightness-110 disabled:opacity-50 text-xs font-black text-white shadow-lg cursor-pointer"
                  >
                    {busy ? "Saving..." : "💾 Save Characters & Series"}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: SERIES & CHAPTER */}
            {section === "series" && (
              <div className="space-y-4 flex-1 flex flex-col">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-[#cbd5e1]">
                    Assign to Series
                  </label>
                  <input
                    type="text"
                    value={seriesSearch}
                    onChange={(e) => setSeriesSearch(e.target.value)}
                    placeholder="Filter series by title..."
                    className="w-full rounded-xl bg-[#09121e] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-3.5 py-2 text-xs text-white placeholder-[#526982]"
                  />
                  <select
                    value={seriesId}
                    onChange={(e) => setSeriesId(e.target.value)}
                    className="w-full rounded-xl bg-[#09121e] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-3.5 py-2.5 text-xs font-semibold text-white"
                  >
                    <option value="">— Standalone (No Series) —</option>
                    {filteredSeries.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.isVerified ? "✓ " : ""}
                        {s.title} ({s.chaptersCount} ch)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                      Chapter Number (decimals like 2.5 ok)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={seriesOrder}
                      onChange={(e) => setSeriesOrder(e.target.value)}
                      placeholder="e.g. 1, 2, 2.5"
                      disabled={!seriesId}
                      className="w-full rounded-xl bg-[#09121e] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-3.5 py-2.5 text-xs text-white disabled:opacity-40"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                      Chapter Label (optional)
                    </label>
                    <input
                      type="text"
                      value={chapterLabel}
                      onChange={(e) => setChapterLabel(e.target.value)}
                      placeholder="e.g. Extra / Epilogue"
                      disabled={!seriesId}
                      className="w-full rounded-xl bg-[#09121e] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-3.5 py-2.5 text-xs text-white disabled:opacity-40"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 mt-auto border-t border-white/10">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#a9c0d6] cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveTagsAndSeries}
                    className="px-5 py-2.5 rounded-xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] hover:brightness-110 disabled:opacity-50 text-xs font-black text-white shadow-lg cursor-pointer"
                  >
                    {busy ? "Saving..." : "💾 Save Changes"}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: ORIGINAL SOURCE LINK (X / PIXIV AUTO-FETCH) */}
            {section === "source" && (
              <form
                onSubmit={handleUpdateOriginalLink}
                className="space-y-4 flex-1 flex flex-col"
              >
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-3.5 text-xs text-emerald-100 leading-relaxed">
                  <strong>Same as Discord Original Link:</strong> Paste an X/Twitter or Pixiv URL to automatically fetch raw images, update the artist profile, and link duplicates.
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#cbd5e1] mb-1.5">
                    Original Source URL (X / Twitter or Pixiv)
                  </label>
                  <input
                    type="url"
                    required
                    value={origLinkUrl}
                    onChange={(e) => setOrigLinkUrl(e.target.value)}
                    placeholder="https://x.com/artist/status/... or https://www.pixiv.net/artworks/..."
                    className="w-full rounded-xl bg-[#09121e] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-3.5 py-2.5 text-xs text-white"
                  />
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoFetchSource}
                    onChange={(e) => setAutoFetchSource(e.target.checked)}
                    className="w-4 h-4 accent-[#3db4f2]"
                  />
                  <span className="text-xs font-semibold text-[#cbd5e1]">
                    Auto-fetch raw images &amp; artist metadata from X / Pixiv
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-3 mt-auto border-t border-white/10">
                  <button
                    type="submit"
                    disabled={busy || !origLinkUrl.trim()}
                    className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:brightness-110 disabled:opacity-50 text-[#071512] text-xs font-black cursor-pointer"
                  >
                    {busy ? "Fetching & updating..." : "🔗 Update Original Source"}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 4: FIX BROKEN IMAGES (RE-SCRAPE RAW / TRANSLATED) */}
            {section === "media" && (
              <form
                onSubmit={handleFixBrokenMedia}
                className="space-y-4 flex-1 flex flex-col"
              >
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3.5 text-xs text-amber-100 leading-relaxed">
                  <strong>Restore broken or missing pages:</strong> Pick which side needs fixing (Translated or Raw) and paste the X / Pixiv URL to re-scrape fresh images.
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#cbd5e1] mb-1.5">
                    Target Images to Restore
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMediaTarget("TRANSLATED");
                        setMediaSourceUrl(comic.transTweetUrl || "");
                      }}
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        mediaTarget === "TRANSLATED"
                          ? "bg-[#3db4f2]/20 border-[#3db4f2] text-white"
                          : "bg-[#09121e] border-[#223854] text-[#8ba3bc]"
                      }`}
                    >
                      🌐 Translated Pages
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMediaTarget("ORIGINAL");
                        setMediaSourceUrl(comic.origTweetUrl || "");
                      }}
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        mediaTarget === "ORIGINAL"
                          ? "bg-amber-500/20 border-amber-400 text-white"
                          : "bg-[#09121e] border-[#223854] text-[#8ba3bc]"
                      }`}
                    >
                      🇯🇵 Original / Raw Pages
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#cbd5e1] mb-1.5">
                    Source URL to Re-fetch (X or Pixiv)
                  </label>
                  <input
                    type="url"
                    required
                    value={mediaSourceUrl}
                    onChange={(e) => setMediaSourceUrl(e.target.value)}
                    placeholder="https://x.com/.../status/... or https://www.pixiv.net/artworks/..."
                    className="w-full rounded-xl bg-[#09121e] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-3.5 py-2.5 text-xs text-white"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 mt-auto border-t border-white/10">
                  <button
                    type="submit"
                    disabled={busy || !mediaSourceUrl.trim()}
                    className="px-5 py-2.5 rounded-xl bg-amber-400 hover:brightness-110 disabled:opacity-50 text-[#0b1622] text-xs font-black cursor-pointer"
                  >
                    {busy ? "Restoring images..." : "🖼️ Restore Images Now"}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 5: MERGE THREAD + QUICK BLACKLIST + DELETE */}
            {section === "thread" && (
              <div className="space-y-4 flex-1 flex flex-col">
                <form
                  onSubmit={handleMergeIntoThread}
                  className="rounded-2xl bg-[#09121e] border border-[#1f344e] p-4 space-y-3"
                >
                  <div className="text-xs font-black text-white">
                    🧵 Attach This Comic as a Part of Another Thread
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={threadRootUrl}
                      onChange={(e) => setThreadRootUrl(e.target.value)}
                      placeholder="Paste Part 1 URL (/post/... or X link)"
                      className="sm:col-span-8 rounded-xl bg-[#0f1b2b] border border-[#223854] px-3 py-2 text-xs text-white placeholder-[#526982]"
                    />
                    <input
                      type="number"
                      min={2}
                      value={threadPartNum}
                      onChange={(e) => setThreadPartNum(e.target.value)}
                      placeholder="Part #"
                      className="sm:col-span-2 rounded-xl bg-[#0f1b2b] border border-[#223854] px-2.5 py-2 text-xs text-white text-center"
                    />
                    <button
                      type="submit"
                      disabled={busy || !threadRootUrl.trim()}
                      className="sm:col-span-2 rounded-xl bg-[#3db4f2] hover:brightness-110 disabled:opacity-45 text-[#08121e] text-xs font-black py-2 cursor-pointer"
                    >
                      Merge
                    </button>
                  </div>
                </form>

                {/* Quick Blacklist */}
                <div className="rounded-2xl bg-[#09121e] border border-[#1f344e] p-4 space-y-2.5">
                  <div className="text-xs font-black text-white">
                    ⛔ Quick Blacklist Account from Auto-Crawler
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleQuickBlacklist(comic.artistHandle, "ARTIST")}
                      className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-bold text-rose-200 cursor-pointer"
                    >
                      Block Artist {formatHandle(comic.artistHandle)}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleQuickBlacklist(comic.translatorHandle, "TRANSLATOR")
                      }
                      className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-bold text-rose-200 cursor-pointer"
                    >
                      Block Translator {formatHandle(comic.translatorHandle)}
                    </button>
                  </div>
                </div>

                {/* Permanent Delete */}
                <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-4 flex flex-wrap items-center justify-between gap-3 mt-auto">
                  <div>
                    <div className="text-xs font-black text-rose-200">
                      🗑️ Delete Non-Umamusume / Spam Comic
                    </div>
                    <div className="text-[11px] text-rose-200/70 mt-0.5">
                      Permanently deletes this comic, all translations, and its tags.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDeleteComic}
                    className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                  >
                    Delete Permanently
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
