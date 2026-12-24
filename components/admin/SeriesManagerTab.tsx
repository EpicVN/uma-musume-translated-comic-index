"use client";

import { useState, useEffect, useCallback, FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { formatHandle, type CompactSeriesOption, type NotifyFn } from "./types";

interface SeriesChapter {
  origId: string;
  origTweetId: string;
  transId: string | null;
  translatorHandle: string | null;
  seriesOrder: number | null;
  chapterLabel: string | null;
  postedAt: string;
  thumbnail: string;
}

interface AdminSeriesItem {
  id: string;
  title: string;
  jpTitle: string | null;
  slug: string;
  description: string | null;
  coverUrl: string | null;
  coverThumb: string;
  status: "ONGOING" | "COMPLETED" | "ONESHOT_COLLECTION";
  isVerified: boolean;
  matchPatterns: string[];
  artist: { id: string; handle: string; name: string } | null;
  updatedAt: string;
  chaptersCount: number;
  chapters: SeriesChapter[];
}

interface SeriesManagerTabProps {
  seriesOptions: CompactSeriesOption[];
  notify: NotifyFn;
  onStatsChanged: () => void;
}

const SERIES_STATUS_LABEL: Record<"ONGOING" | "COMPLETED" | "ONESHOT_COLLECTION", string> = {
  ONGOING: "Ongoing",
  COMPLETED: "Completed",
  ONESHOT_COLLECTION: "Collection",
};

export default function SeriesManagerTab({
  seriesOptions,
  notify,
  onStatsChanged,
}: SeriesManagerTabProps) {
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [verifiedFilter, setVerifiedFilter] = useState<"all" | "unverified" | "verified">("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<AdminSeriesItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [chapterDrafts, setChapterDrafts] = useState<
    Record<string, { order: string; label: string }>
  >({});
  const [addChapterQuery, setAddChapterQuery] = useState("");
  const [addChapterOrder, setAddChapterOrder] = useState("");
  const [addChapterLabel, setAddChapterLabel] = useState("");
  const [busyAction, setBusyAction] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newJpTitle, setNewJpTitle] = useState("");
  const [newArtistHandle, setNewArtistHandle] = useState("");
  const [newStatus, setNewStatus] = useState<"ONGOING" | "COMPLETED" | "ONESHOT_COLLECTION">(
    "ONGOING"
  );
  const [newPatterns, setNewPatterns] = useState("");

  const [editingSeries, setEditingSeries] = useState<AdminSeriesItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editJpTitle, setEditJpTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editStatus, setEditStatus] = useState<"ONGOING" | "COMPLETED" | "ONESHOT_COLLECTION">(
    "ONGOING"
  );
  const [editVerified, setEditVerified] = useState(true);
  const [editPatterns, setEditPatterns] = useState("");

  const [mergingSource, setMergingSource] = useState<AdminSeriesItem | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState("");

  const loadSeries = useCallback(() => {
    setLoading(true);
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "20",
          verified: verifiedFilter,
        });
        if (query) params.set("q", query);
        const res = await fetch(`/api/admin/series?${params.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          setItems(data.items || []);
          setTotal(data.total || 0);
          setTotalPages(data.totalPages || 1);
        }
      } catch {
        if (!cancelled) notify("Failed to load series", "error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, verifiedFilter, query, refreshTick, notify]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    setQuery(searchInput.trim());
  }

  function toggleExpand(series: AdminSeriesItem) {
    if (expandedId === series.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(series.id);
    setAddChapterQuery("");
    setAddChapterOrder("");
    setAddChapterLabel("");
    const drafts: Record<string, { order: string; label: string }> = {};
    for (const ch of series.chapters) {
      drafts[ch.origId] = {
        order: ch.seriesOrder !== null && ch.seriesOrder !== undefined ? String(ch.seriesOrder) : "",
        label: ch.chapterLabel || "",
      };
    }
    setChapterDrafts(drafts);
  }

  function openEditModal(s: AdminSeriesItem) {
    setEditingSeries(s);
    setEditTitle(s.title);
    setEditJpTitle(s.jpTitle || "");
    setEditDesc(s.description || "");
    setEditStatus(s.status);
    setEditVerified(s.isVerified);
    setEditPatterns((s.matchPatterns || []).join("\n"));
  }

  async function handleQuickToggleVerify(s: AdminSeriesItem) {
    try {
      const res = await fetch("/api/admin/series", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_META",
          id: s.id,
          isVerified: !s.isVerified,
        }),
      });
      if (res.ok) {
        notify(
          !s.isVerified
            ? `Verified "${s.title}" ✓`
            : `Marked "${s.title}" as auto-detected`
        );
        loadSeries();
        onStatsChanged();
      } else {
        notify("Failed to toggle verified status", "error");
      }
    } catch {
      notify("Network error", "error");
    }
  }

  async function handleCreateSeries(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || busyAction) return;
    setBusyAction(true);
    try {
      const patterns = newPatterns
        .split(/[\n,]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      const res = await fetch("/api/admin/series", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          jpTitle: newJpTitle.trim() || null,
          artistHandle: newArtistHandle.trim() || null,
          status: newStatus,
          isVerified: true,
          matchPatterns: patterns,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Failed to create series", "error");
      } else {
        notify(`Created series "${newTitle.trim()}"`);
        setShowCreate(false);
        setNewTitle("");
        setNewJpTitle("");
        setNewArtistHandle("");
        setNewPatterns("");
        loadSeries();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveMeta() {
    if (!editingSeries || !editTitle.trim() || busyAction) return;
    setBusyAction(true);
    try {
      const patterns = editPatterns
        .split(/[\n,]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      const res = await fetch("/api/admin/series", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_META",
          id: editingSeries.id,
          title: editTitle.trim(),
          jpTitle: editJpTitle.trim() || null,
          description: editDesc.trim() || null,
          status: editStatus,
          isVerified: editVerified,
          matchPatterns: patterns,
        }),
      });
      if (!res.ok) {
        notify("Failed to update series", "error");
      } else {
        notify(`Saved changes for "${editTitle.trim()}"`);
        setEditingSeries(null);
        loadSeries();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleMergeSeries() {
    if (!mergingSource || !mergeTargetId || busyAction) return;
    setBusyAction(true);
    try {
      const res = await fetch("/api/admin/series", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "MERGE",
          sourceSeriesId: mergingSource.id,
          targetSeriesId: mergeTargetId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Merge failed", "error");
      } else {
        notify(`Merged ${data.movedCount} chapter(s) into "${data.targetTitle}"`);
        setMergingSource(null);
        setMergeTargetId("");
        loadSeries();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveChapterOrder(series: AdminSeriesItem) {
    setBusyAction(true);
    try {
      const chaptersPayload = series.chapters.map((ch) => {
        const draft = chapterDrafts[ch.origId];
        return {
          postId: ch.origId,
          seriesOrder: draft && draft.order.trim() !== "" ? Number(draft.order) : null,
          chapterLabel: draft ? draft.label.trim() || null : ch.chapterLabel,
        };
      });
      const res = await fetch("/api/admin/series", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REORDER_CHAPTERS",
          seriesId: series.id,
          chapters: chaptersPayload,
        }),
      });
      if (!res.ok) {
        notify("Failed to save chapter order", "error");
      } else {
        notify("Chapter order updated!");
        loadSeries();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAddChapter(e: FormEvent, seriesId: string) {
    e.preventDefault();
    if (!addChapterQuery.trim() || busyAction) return;
    setBusyAction(true);
    try {
      const res = await fetch("/api/admin/series", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ADD_CHAPTER",
          seriesId,
          query: addChapterQuery.trim(),
          seriesOrder: addChapterOrder.trim() !== "" ? Number(addChapterOrder) : undefined,
          chapterLabel: addChapterLabel.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Could not find comic to add", "error");
      } else {
        notify("Added chapter to series!");
        setAddChapterQuery("");
        setAddChapterOrder("");
        setAddChapterLabel("");
        loadSeries();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRemoveChapter(postId: string) {
    setBusyAction(true);
    try {
      const res = await fetch("/api/admin/series", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REMOVE_CHAPTER", postId }),
      });
      if (!res.ok) {
        notify("Failed to detach chapter", "error");
      } else {
        notify("Detached chapter from series");
        loadSeries();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteSeries(s: AdminSeriesItem) {
    if (
      !window.confirm(
        `Delete series "${s.title}"? Its ${s.chaptersCount} chapter(s) will remain on the site as standalone comics.`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/series?id=${encodeURIComponent(s.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        notify("Failed to delete series", "error");
      } else {
        notify(`Deleted series "${s.title}"`);
        loadSeries();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleSearchSubmit} className="flex flex-1 min-w-[220px] gap-2">
            <div className="relative flex-1">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-[#647b93]">
                🔍
              </span>
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search series title (EN/JP) or artist..."
                className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none pl-9 pr-4 py-2.5 text-xs text-white placeholder-[#526982]"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl bg-[#3db4f2] hover:brightness-110 text-[#071320] text-xs font-black cursor-pointer"
            >
              Search
            </button>
          </form>

          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-4 py-2.5 rounded-2xl bg-linear-to-r from-amber-400 to-orange-500 hover:brightness-110 text-[#0b1622] text-xs font-black shadow-md cursor-pointer"
          >
            + New Series
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { key: "all", label: "All Series" },
                { key: "unverified", label: "Auto-Detected" },
                { key: "verified", label: "✓ Verified" },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setVerifiedFilter(f.key);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  verifiedFilter === f.key
                    ? "bg-amber-500/20 text-amber-200 border border-amber-400/45"
                    : "bg-[#0a1320] text-[#8ea8c2] hover:text-white border border-white/10"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-[#8ea8c2] font-semibold">
            {loading ? "Loading..." : `${total} series`}
          </span>
        </div>
      </div>

      {/* Series List */}
      {loading ? (
        <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center text-sm text-[#8ea8c2]">
          Loading series...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center text-sm text-[#8ea8c2]">
          No series found.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((s) => {
            const isExpanded = expandedId === s.id;
            return (
              <div
                key={s.id}
                className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] overflow-hidden shadow-md"
              >
                <div className="p-4 flex flex-col sm:flex-row gap-4 items-start">
                  <div className="relative w-18 h-24 rounded-2xl overflow-hidden bg-[#09121e] border border-white/10 shrink-0">
                    {s.coverThumb ? (
                      <Image
                        src={s.coverThumb}
                        alt={s.title}
                        fill
                        unoptimized
                        className="object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xl">
                        📚
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/series/${s.slug}`}
                        target="_blank"
                        className="text-sm sm:text-base font-black text-white hover:text-[#3db4f2] transition-colors"
                      >
                        {s.title}
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleQuickToggleVerify(s)}
                        title="Click to toggle Verified status"
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border cursor-pointer transition-colors ${
                          s.isVerified
                            ? "bg-emerald-500/15 text-emerald-200 border-emerald-400/40 hover:bg-emerald-500/25"
                            : "bg-amber-500/15 text-amber-200 border-amber-400/35 hover:bg-amber-500/25"
                        }`}
                      >
                        {s.isVerified ? "✓ Verified" : "Auto-Detected"}
                      </button>
                      <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-white/5 text-[#a9c0d6]">
                        {SERIES_STATUS_LABEL[s.status]}
                      </span>
                    </div>

                    {s.jpTitle && (
                      <div className="text-xs text-[#8ea8c2]">{s.jpTitle}</div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#8ea8c2]">
                      <span>
                        <strong className="text-white">{s.chaptersCount}</strong> chapter(s)
                      </span>
                      {s.artist && <span>Artist: {formatHandle(s.artist.handle)}</span>}
                      {s.matchPatterns.length > 0 && (
                        <span className="text-[#3db4f2]">
                          Auto-match: {s.matchPatterns.slice(0, 3).join(", ")}
                          {s.matchPatterns.length > 3 ? ` +${s.matchPatterns.length - 3}` : ""}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleExpand(s)}
                      className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-[#e2e8f0] cursor-pointer"
                    >
                      {isExpanded ? "▲ Hide Chapters" : `▼ Chapters (${s.chaptersCount})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(s)}
                      className="px-3.5 py-2 rounded-xl bg-[#3db4f2]/15 hover:bg-[#3db4f2]/25 border border-[#3db4f2]/40 text-xs font-bold text-[#3db4f2] cursor-pointer"
                    >
                      ✏️ Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMergingSource(s);
                        setMergeTargetId("");
                      }}
                      className="px-3.5 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/35 text-xs font-bold text-violet-200 cursor-pointer"
                    >
                      ⇄ Merge
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSeries(s)}
                      className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/30 text-xs font-bold text-rose-200 cursor-pointer"
                    >
                      🗑️
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-white/10 bg-[#09121e]/90 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black text-[#cbd5e1]">
                        Chapter Order &amp; Labels
                      </span>
                      {s.chapters.length > 0 && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleSaveChapterOrder(s)}
                          className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:brightness-110 text-[#071512] text-xs font-black cursor-pointer disabled:opacity-50"
                        >
                          💾 Save Order
                        </button>
                      )}
                    </div>

                    {s.chapters.length === 0 ? (
                      <p className="text-xs text-[#6d859e]">No chapters attached yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {s.chapters.map((ch) => {
                          const draft = chapterDrafts[ch.origId] || {
                            order: ch.seriesOrder !== null ? String(ch.seriesOrder) : "",
                            label: ch.chapterLabel || "",
                          };
                          return (
                            <div
                              key={ch.origId}
                              className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-[#101c2d] border border-white/10 p-2.5"
                            >
                              <div className="relative w-11 h-14 rounded-xl overflow-hidden bg-[#0a1320] shrink-0">
                                {ch.thumbnail ? (
                                  <Image
                                    src={ch.thumbnail}
                                    alt="Ch"
                                    fill
                                    unoptimized
                                    className="object-cover"
                                  />
                                ) : null}
                              </div>

                              <input
                                type="number"
                                step="0.5"
                                value={draft.order}
                                onChange={(e) =>
                                  setChapterDrafts((prev) => ({
                                    ...prev,
                                    [ch.origId]: { ...draft, order: e.target.value },
                                  }))
                                }
                                placeholder="#"
                                className="w-20 rounded-xl bg-[#09121e] border border-[#223854] px-2.5 py-1.5 text-xs font-bold text-white"
                              />

                              <input
                                type="text"
                                value={draft.label}
                                onChange={(e) =>
                                  setChapterDrafts((prev) => ({
                                    ...prev,
                                    [ch.origId]: { ...draft, label: e.target.value },
                                  }))
                                }
                                placeholder="Chapter label (e.g. Ch. 1, Extra...)"
                                className="flex-1 min-w-[140px] rounded-xl bg-[#09121e] border border-[#223854] px-3 py-1.5 text-xs text-white"
                              />

                              <div className="text-[11px] text-[#8ea8c2] hidden md:block">
                                {ch.translatorHandle
                                  ? `TL ${formatHandle(ch.translatorHandle)}`
                                  : ""}
                              </div>

                              {ch.transId && (
                                <Link
                                  href={`/post/${ch.transId}`}
                                  target="_blank"
                                  className="text-xs font-bold text-[#3db4f2] hover:underline px-1.5"
                                >
                                  Open ↗
                                </Link>
                              )}

                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleRemoveChapter(ch.origId)}
                                className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-bold text-rose-200 cursor-pointer"
                              >
                                Detach
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <form
                      onSubmit={(e) => handleAddChapter(e, s.id)}
                      className="pt-2.5 border-t border-white/10 flex flex-wrap gap-2"
                    >
                      <input
                        type="text"
                        value={addChapterQuery}
                        onChange={(e) => setAddChapterQuery(e.target.value)}
                        placeholder="Add chapter: paste comic URL (/post/... or X link)"
                        className="flex-1 min-w-[220px] rounded-xl bg-[#101c2d] border border-[#223854] px-3.5 py-2 text-xs text-white placeholder-[#526982]"
                      />
                      <input
                        type="number"
                        step="0.5"
                        value={addChapterOrder}
                        onChange={(e) => setAddChapterOrder(e.target.value)}
                        placeholder="Ch. #"
                        className="w-24 rounded-xl bg-[#101c2d] border border-[#223854] px-3 py-2 text-xs text-white placeholder-[#526982]"
                      />
                      <input
                        type="text"
                        value={addChapterLabel}
                        onChange={(e) => setAddChapterLabel(e.target.value)}
                        placeholder="Label"
                        className="w-32 rounded-xl bg-[#101c2d] border border-[#223854] px-3 py-2 text-xs text-white placeholder-[#526982]"
                      />
                      <button
                        type="submit"
                        disabled={busyAction || !addChapterQuery.trim()}
                        className="px-4 py-2 rounded-xl bg-[#3db4f2] hover:brightness-110 disabled:opacity-45 text-[#071320] text-xs font-black cursor-pointer"
                      >
                        + Add Chapter
                      </button>
                    </form>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-4 py-2 rounded-2xl bg-[#101c2d] border border-[#223955] text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
          >
            ← Prev
          </button>
          <span className="text-xs font-bold text-[#8ea8c2] px-3">
            Page {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-4 py-2 rounded-2xl bg-[#101c2d] border border-[#223955] text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
          >
            Next →
          </button>
        </div>
      )}

      {/* Create Series Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSeries}
            className="w-full max-w-lg rounded-3xl bg-[#101c2d] border border-[#284263] p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white">📚 Create New Series</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="w-8 h-8 rounded-full bg-white/5 text-[#94adc6] hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                  Series Title (EN) *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3.5 py-2.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                  Japanese Title (optional)
                </label>
                <input
                  type="text"
                  value={newJpTitle}
                  onChange={(e) => setNewJpTitle(e.target.value)}
                  className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3.5 py-2.5 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                    Artist @handle
                  </label>
                  <input
                    type="text"
                    value={newArtistHandle}
                    onChange={(e) => setNewArtistHandle(e.target.value)}
                    placeholder="@artist"
                    className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3.5 py-2.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                    Status
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) =>
                      setNewStatus(
                        e.target.value as "ONGOING" | "COMPLETED" | "ONESHOT_COLLECTION"
                      )
                    }
                    className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3 py-2.5 text-xs text-white"
                  >
                    <option value="ONGOING">Ongoing</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="ONESHOT_COLLECTION">Collection</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                  Auto-Match Keywords (one keyword or hashtag per line)
                </label>
                <textarea
                  rows={3}
                  value={newPatterns}
                  onChange={(e) => setNewPatterns(e.target.value)}
                  placeholder="New chapters matching these keywords will auto-join this series..."
                  className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3.5 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-xl bg-white/5 text-xs font-bold text-[#a9c0d6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="px-5 py-2 rounded-xl bg-amber-400 hover:brightness-110 text-[#0b1622] text-xs font-black cursor-pointer"
              >
                {busyAction ? "Creating..." : "Create Series"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Series Modal */}
      {editingSeries && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-[#101c2d] border border-[#284263] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white">✏️ Edit Series</h3>
              <button
                type="button"
                onClick={() => setEditingSeries(null)}
                className="w-8 h-8 rounded-full bg-white/5 text-[#94adc6] hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                  Title (EN)
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3.5 py-2.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                  Japanese Title
                </label>
                <input
                  type="text"
                  value={editJpTitle}
                  onChange={(e) => setEditJpTitle(e.target.value)}
                  className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3.5 py-2.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3.5 py-2 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                    Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(
                        e.target.value as "ONGOING" | "COMPLETED" | "ONESHOT_COLLECTION"
                      )
                    }
                    className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3 py-2.5 text-xs text-white"
                  >
                    <option value="ONGOING">Ongoing</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="ONESHOT_COLLECTION">Collection</option>
                  </select>
                </div>
                <label className="flex items-center gap-2.5 pt-4 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editVerified}
                    onChange={(e) => setEditVerified(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span className="text-xs font-bold text-emerald-300">
                    Verified Series ✓
                  </span>
                </label>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1">
                  Auto-Match Keywords (for daily crawler)
                </label>
                <textarea
                  rows={3}
                  value={editPatterns}
                  onChange={(e) => setEditPatterns(e.target.value)}
                  placeholder="One keyword or hashtag per line..."
                  className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3.5 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSeries(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-xs font-bold text-[#a9c0d6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleSaveMeta}
                className="px-5 py-2 rounded-xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white text-xs font-black cursor-pointer"
              >
                {busyAction ? "Saving..." : "💾 Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Series Modal */}
      {mergingSource && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#101c2d] border border-[#284263] p-5 sm:p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-black text-white">⇄ Merge Duplicate Series</h3>
            <p className="text-xs text-[#9ab3cc] leading-relaxed">
              Move all <strong className="text-white">{mergingSource.chaptersCount}</strong>{" "}
              chapter(s) from{" "}
              <strong className="text-amber-300">&ldquo;{mergingSource.title}&rdquo;</strong> into
              the target series below, then delete the duplicate.
            </p>
            <select
              value={mergeTargetId}
              onChange={(e) => setMergeTargetId(e.target.value)}
              className="w-full rounded-xl bg-[#09121e] border border-[#223854] px-3 py-2.5 text-xs font-semibold text-white"
            >
              <option value="">— Select target series —</option>
              {seriesOptions
                .filter((opt) => opt.id !== mergingSource.id)
                .map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.isVerified ? "✓ " : ""}
                    {opt.title} ({opt.chaptersCount} ch)
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMergingSource(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-xs font-bold text-[#a9c0d6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!mergeTargetId || busyAction}
                onClick={handleMergeSeries}
                className="px-5 py-2 rounded-xl bg-violet-500 hover:brightness-110 disabled:opacity-45 text-white text-xs font-black cursor-pointer"
              >
                {busyAction ? "Merging..." : "Confirm Merge"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
