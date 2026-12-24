"use client";

import { useState, useEffect, useCallback, FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { formatHandle, type NotifyFn } from "./types";

interface ThreadChildPart {
  id: string;
  tweetId: string;
  tweetUrl: string;
  partNumber: number;
  mediaCount: number;
  thumbnail: string;
  postedAt: string;
}

interface AdminThreadItem {
  rootId: string;
  rootTweetId: string;
  rootTweetUrl: string;
  rootThumbnail: string;
  rootMediaCount: number;
  postedAt: string;
  translator: { id: string; handle: string; name: string };
  artist: { id: string; handle: string; name: string };
  totalPagesCount: number;
  childParts: ThreadChildPart[];
}

interface ThreadsManagerTabProps {
  notify: NotifyFn;
  onStatsChanged: () => void;
}

export default function ThreadsManagerTab({
  notify,
  onStatsChanged,
}: ThreadsManagerTabProps) {
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [threads, setThreads] = useState<AdminThreadItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  const [rootQuery, setRootQuery] = useState("");
  const [childQuery, setChildQuery] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [stitching, setStitching] = useState(false);

  const [partDrafts, setPartDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadThreads = useCallback(() => {
    setLoading(true);
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "15",
        });
        if (query) params.set("q", query);
        const res = await fetch(`/api/admin/threads?${params.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          const loaded: AdminThreadItem[] = data.items || [];
          setThreads(loaded);
          setTotal(data.total || 0);
          setTotalPages(data.totalPages || 1);
          const drafts: Record<string, string> = {};
          for (const t of loaded) {
            for (const c of t.childParts) {
              drafts[c.id] = String(c.partNumber);
            }
          }
          setPartDrafts(drafts);
        }
      } catch {
        if (!cancelled) notify("Failed to load stitched threads", "error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, query, refreshTick, notify]);

  async function handleStitch(e: FormEvent) {
    e.preventDefault();
    if (!rootQuery.trim() || !childQuery.trim() || stitching) return;
    setStitching(true);
    try {
      const res = await fetch("/api/admin/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rootQuery: rootQuery.trim(),
          childQuery: childQuery.trim(),
          partNumber: partNumber.trim() ? Number(partNumber) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Could not stitch thread", "error");
      } else {
        notify(`Stitched into thread as Part ${data.partNumber}!`);
        setRootQuery("");
        setChildQuery("");
        setPartNumber("");
        loadThreads();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setStitching(false);
    }
  }

  async function handleDetach(childId: string) {
    setBusyId(childId);
    try {
      const res = await fetch("/api/admin/threads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DETACH", childId }),
      });
      if (!res.ok) {
        notify("Failed to detach part", "error");
      } else {
        notify("Detached part back to standalone comic");
        loadThreads();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveOrder(thread: AdminThreadItem) {
    setBusyId(thread.rootId);
    try {
      const parts = thread.childParts.map((c) => ({
        id: c.id,
        partNumber: Number(partDrafts[c.id] || c.partNumber),
      }));
      const res = await fetch("/api/admin/threads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REORDER", rootId: thread.rootId, parts }),
      });
      if (!res.ok) {
        notify("Failed to save part order", "error");
      } else {
        notify("Saved thread part order!");
        loadThreads();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Quick Stitch Form */}
      <form
        onSubmit={handleStitch}
        className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] p-4 sm:p-5 space-y-3"
      >
        <div>
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <span>🧵</span>
            <span>Stitch Multi-Part Comic Thread</span>
          </h3>
          <p className="text-xs text-[#8ea8c2] mt-0.5">
            Paste website links (<span className="text-[#3db4f2]">/post/...</span>) or X URLs for Part 1 and Part 2+ to combine them into one continuous reader.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={rootQuery}
            onChange={(e) => setRootQuery(e.target.value)}
            placeholder="Part 1 (Root) URL or Tweet ID"
            className="sm:col-span-5 rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2.5 text-xs text-white placeholder-[#526982]"
          />
          <input
            type="text"
            value={childQuery}
            onChange={(e) => setChildQuery(e.target.value)}
            placeholder="Next Part (Part 2, 3...) URL or Tweet ID"
            className="sm:col-span-4 rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2.5 text-xs text-white placeholder-[#526982]"
          />
          <input
            type="number"
            min={2}
            value={partNumber}
            onChange={(e) => setPartNumber(e.target.value)}
            placeholder="Part #"
            className="sm:col-span-1 rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-2.5 py-2.5 text-xs text-white text-center placeholder-[#526982]"
          />
          <button
            type="submit"
            disabled={stitching || !rootQuery.trim() || !childQuery.trim()}
            className="sm:col-span-2 rounded-2xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] hover:brightness-110 disabled:opacity-45 text-white text-xs font-black py-2.5 px-4 cursor-pointer"
          >
            {stitching ? "Stitching..." : "Stitch Thread"}
          </button>
        </div>
      </form>

      {/* Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-3xl bg-[#101c2d]/90 border border-[#223955] p-3.5 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(searchInput.trim());
          }}
          className="flex flex-1 min-w-[220px] gap-2"
        >
          <div className="relative flex-1">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-[#647b93]">
              🔍
            </span>
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search threads by artist or translator..."
              className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none pl-9 pr-4 py-2 text-xs text-white placeholder-[#526982]"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-2xl bg-[#3db4f2] text-[#071320] text-xs font-black cursor-pointer"
          >
            Search
          </button>
        </form>
        <span className="text-xs text-[#8ea8c2] font-semibold">
          {loading ? "Loading..." : `${total} stitched thread(s)`}
        </span>
      </div>

      {/* Threads List */}
      {loading ? (
        <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center text-sm text-[#8ea8c2]">
          Loading stitched threads...
        </div>
      ) : threads.length === 0 ? (
        <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center text-sm text-[#8ea8c2]">
          No multi-part threads found.
        </div>
      ) : (
        <div className="space-y-3">
          {threads.map((th) => (
            <div
              key={th.rootId}
              className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] p-4 space-y-3.5 shadow-md"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#cbd5e1] flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#3db4f2]/15 border border-[#3db4f2]/35 text-[#3db4f2] font-bold">
                    {th.childParts.length + 1} Parts • {th.totalPagesCount} Pages
                  </span>
                  <span className="font-bold text-white">
                    ART {formatHandle(th.artist.handle)}
                  </span>
                  <span className="text-[#4a627a]">•</span>
                  <span className="text-[#a9c0d6]">
                    TL {formatHandle(th.translator.handle)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/post/${th.rootId}`}
                    target="_blank"
                    className="text-xs font-bold text-[#3db4f2] hover:underline"
                  >
                    Open Reader ↗
                  </Link>
                  <button
                    type="button"
                    disabled={busyId === th.rootId}
                    onClick={() => handleSaveOrder(th)}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-bold text-emerald-200 cursor-pointer disabled:opacity-50"
                  >
                    💾 Save Part #
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="rounded-2xl bg-[#0a1320] border border-[#3db4f2]/45 p-2.5 flex items-center gap-3">
                  <div className="relative w-13 h-17 rounded-xl overflow-hidden bg-[#101c2d] shrink-0">
                    {th.rootThumbnail ? (
                      <Image
                        src={th.rootThumbnail}
                        alt="Part 1"
                        fill
                        unoptimized
                        className="object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-black text-[#3db4f2]">Part 1 (Root)</div>
                    <div className="text-[11px] text-[#8ea8c2] mt-0.5">
                      {th.rootMediaCount} page(s)
                    </div>
                  </div>
                </div>

                {th.childParts.map((child) => (
                  <div
                    key={child.id}
                    className="rounded-2xl bg-[#0a1320] border border-white/10 p-2.5 flex items-center gap-3"
                  >
                    <div className="relative w-13 h-17 rounded-xl overflow-hidden bg-[#101c2d] shrink-0">
                      {child.thumbnail ? (
                        <Image
                          src={child.thumbnail}
                          alt={`Part ${child.partNumber}`}
                          fill
                          unoptimized
                          className="object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-[#8ea8c2]">Part</span>
                        <input
                          type="number"
                          min={2}
                          value={partDrafts[child.id] ?? String(child.partNumber)}
                          onChange={(e) =>
                            setPartDrafts((prev) => ({
                              ...prev,
                              [child.id]: e.target.value,
                            }))
                          }
                          className="w-12 rounded-lg bg-[#101c2d] border border-[#284263] px-1.5 py-0.5 text-xs font-black text-white text-center"
                        />
                      </div>
                      <div className="text-[11px] text-[#8ea8c2]">
                        {child.mediaCount} page(s)
                      </div>
                      <button
                        type="button"
                        disabled={busyId === child.id}
                        onClick={() => handleDetach(child.id)}
                        className="text-[11px] font-bold text-rose-300 hover:underline cursor-pointer disabled:opacity-50"
                      >
                        {busyId === child.id ? "Detaching..." : "Detach"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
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
    </div>
  );
}
