"use client";

import { useState, useEffect, useCallback, FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import ComicEditorModal from "./ComicEditorModal";
import {
  formatHandle,
  type AdminTagOption,
  type CompactSeriesOption,
  type EditableComicTarget,
  type NotifyFn,
} from "./types";

interface AdminPostItem {
  transId: string;
  transTweetId: string;
  transTweetUrl: string;
  transContent: string;
  postedAt: string;
  mediaCount: number;
  mediaUrls: string[];
  origMediaUrls: string[];
  thumbnail: string;
  childPartsCount: number;
  translator: { id: string; handle: string; name: string };
  origId: string;
  origTweetId: string;
  origTweetUrl: string;
  origContent: string;
  artist: { id: string; handle: string; name: string };
  series: { id: string; title: string; slug: string; isVerified: boolean } | null;
  seriesOrder: number | null;
  chapterLabel: string | null;
  tags: {
    id: string;
    slug: string;
    name: string;
    jpName: string | null;
    colorCode: string;
    isManual: boolean;
  }[];
}

interface PostsManagerTabProps {
  tagOptions: AdminTagOption[];
  seriesOptions: CompactSeriesOption[];
  initialFilter?: string;
  notify: NotifyFn;
  onStatsChanged: () => void;
}

export default function PostsManagerTab({
  tagOptions,
  seriesOptions,
  initialFilter = "all",
  notify,
  onStatsChanged,
}: PostsManagerTabProps) {
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(initialFilter);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [posts, setPosts] = useState<AdminPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  const [editingComic, setEditingComic] = useState<EditableComicTarget | null>(null);

  const loadPosts = useCallback(() => {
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
          filter,
        });
        if (query) params.set("q", query);
        const res = await fetch(`/api/admin/posts?${params.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          setPosts(data.items || []);
          setTotal(data.total || 0);
          setTotalPages(data.totalPages || 1);
        }
      } catch {
        if (!cancelled) notify("Failed to load comics", "error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, filter, query, refreshTick, notify]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    setQuery(searchInput.trim());
  }

  function openEditor(post: AdminPostItem) {
    setEditingComic({
      transId: post.transId,
      transTweetId: post.transTweetId,
      transTweetUrl: post.transTweetUrl,
      origId: post.origId,
      origTweetId: post.origTweetId,
      origTweetUrl: post.origTweetUrl,
      artistHandle: post.artist.handle,
      artistName: post.artist.name,
      translatorHandle: post.translator.handle,
      translatorName: post.translator.name,
      thumbnail: post.thumbnail,
      mediaUrls: post.mediaUrls || [],
      origMediaUrls: post.origMediaUrls || [],
      series: post.series,
      seriesOrder: post.seriesOrder,
      chapterLabel: post.chapterLabel,
      tags: post.tags,
    });
  }

  const tagThumbMap = new Map(tagOptions.map((t) => [t.slug, t.thumbImg]));

  return (
    <div className="space-y-4">
      {/* Friendly Search & Filter Bar */}
      <div className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] p-4 space-y-3">
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-[#647b93]">
              🔍
            </span>
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by artist, translator, Uma character, series title, or caption..."
              className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none pl-9 pr-4 py-2.5 text-xs text-white placeholder-[#526982]"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-2xl bg-[#3db4f2] hover:brightness-110 text-[#071320] text-xs font-black transition-all cursor-pointer"
          >
            Search
          </button>
          {query && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setQuery("");
                setPage(1);
              }}
              className="px-3.5 py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#a9c0d6] cursor-pointer"
            >
              Clear
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: "all", label: "All Comics" },
              { key: "untagged", label: "🏷️ Untagged" },
              { key: "noseries", label: "Standalone" },
              { key: "multipart", label: "🧵 Multi-Part" },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setFilter(f.key);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  filter === f.key
                    ? "bg-[#3db4f2]/20 text-[#3db4f2] border border-[#3db4f2]/50"
                    : "bg-[#0a1320] text-[#8ea8c2] hover:text-white border border-white/10"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-[#8ea8c2] font-semibold">
            {loading ? "Loading..." : `${total.toLocaleString()} comic(s)`}
          </span>
        </div>
      </div>

      {/* Posts List */}
      {loading ? (
        <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center text-sm text-[#8ea8c2]">
          Loading comics...
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center">
          <div className="text-3xl mb-2">🔎</div>
          <p className="text-sm font-bold text-white">No comics match your filter</p>
        </div>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => (
            <div
              key={post.transId}
              className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] hover:border-[#32547c] p-3.5 sm:p-4 flex flex-col sm:flex-row gap-4 transition-colors shadow-md"
            >
              {/* Clickable Thumbnail opens Editor */}
              <button
                type="button"
                onClick={() => openEditor(post)}
                className="relative w-full sm:w-24 h-44 sm:h-28 rounded-2xl overflow-hidden bg-[#09121e] border border-white/10 shrink-0 group cursor-pointer"
                title="Click to open Comic Editor"
              >
                {post.thumbnail ? (
                  <Image
                    src={post.thumbnail}
                    alt="Comic"
                    fill
                    unoptimized
                    className="object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-[#526982]">
                    No Image
                  </div>
                )}
                {post.childPartsCount > 0 && (
                  <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-black/80 text-[10px] font-black text-[#3db4f2]">
                    {post.childPartsCount + 1} Parts
                  </span>
                )}
                {post.mediaCount > 1 && (
                  <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/75 text-[10px] font-bold text-white">
                    {post.mediaCount}p
                  </span>
                )}
              </button>

              {/* Metadata */}
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[#cbd5e1] flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-200 font-bold text-[10px]">
                      ART
                    </span>
                    <span className="font-bold text-white">
                      {formatHandle(post.artist.handle)}
                    </span>
                    <span className="text-[#4a627a]">•</span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 font-bold text-[10px]">
                      TL
                    </span>
                    <span className="font-semibold text-[#cbd5e1]">
                      {formatHandle(post.translator.handle)}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#6d859e]">
                    {new Date(post.postedAt).toLocaleDateString()}
                  </span>
                </div>

                {(post.transContent || post.origContent) && (
                  <p className="text-xs text-[#8ea8c2] line-clamp-1">
                    {post.transContent || post.origContent}
                  </p>
                )}

                {/* Tags & Series pills with Uma portraits */}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {post.series && (
                    <Link
                      href={`/series/${post.series.slug}`}
                      target="_blank"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25"
                    >
                      📚 {post.series.title}
                      {post.seriesOrder !== null && ` #${post.seriesOrder}`}
                      {post.chapterLabel ? ` (${post.chapterLabel})` : ""}
                    </Link>
                  )}

                  {post.tags.length === 0 ? (
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-400/30 text-rose-200">
                      Untagged
                    </span>
                  ) : (
                    post.tags.map((t) => {
                      const thumb = tagThumbMap.get(t.slug);
                      return (
                        <span
                          key={t.slug}
                          className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-[#0a1320] border border-white/15 text-[11px] font-bold text-[#e2e8f0]"
                        >
                          {thumb ? (
                            <span className="relative w-5 h-5 rounded-full overflow-hidden shrink-0">
                              <Image
                                src={thumb}
                                alt={t.name}
                                fill
                                unoptimized
                                className="object-cover object-top"
                              />
                            </span>
                          ) : (
                            <span
                              className="w-2.5 h-2.5 rounded-full ml-1 shrink-0"
                              style={{ backgroundColor: t.colorCode }}
                            />
                          )}
                          <span>{t.name}</span>
                          {t.isManual && (
                            <span
                              className="text-[9px] text-emerald-400"
                              title="Manually verified tag"
                            >
                              ✓
                            </span>
                          )}
                        </span>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Actions */}
              <div className="flex sm:flex-col items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditor(post)}
                  className="flex-1 sm:flex-none w-full px-4 py-2.5 rounded-2xl bg-linear-to-r from-[#3db4f2]/20 to-[#2563eb]/20 hover:from-[#3db4f2]/30 hover:to-[#2563eb]/30 border border-[#3db4f2]/45 text-xs font-black text-white transition-all cursor-pointer"
                >
                  ✏️ Edit
                </button>
                <Link
                  href={`/post/${post.transId}`}
                  target="_blank"
                  className="px-3.5 py-2 rounded-2xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#94adc6] hover:text-white transition-colors"
                >
                  Open ↗
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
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

      {/* Shared Rich Visual Editor Modal */}
      {editingComic && (
        <ComicEditorModal
          comic={editingComic}
          tagOptions={tagOptions}
          seriesOptions={seriesOptions}
          onClose={() => setEditingComic(null)}
          onSaved={() => {
            loadPosts();
            onStatsChanged();
          }}
          notify={notify}
        />
      )}
    </div>
  );
}
