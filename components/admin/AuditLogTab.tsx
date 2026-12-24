"use client";

import { useState, useEffect, useCallback, FormEvent } from "react";
import type { NotifyFn } from "./types";

interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: string;
  entityType: "POST" | "SERIES" | "THREAD" | "REPORT" | "BLACKLIST" | string;
  entityId: string;
  action: string;
  summary: string;
  beforeSnapshot: Record<string, unknown> | null;
  afterSnapshot: Record<string, unknown> | null;
  isReverted: boolean;
  revertedAt: string | null;
  revertedBy: string | null;
  createdAt: string;
}

interface AuditLogTabProps {
  hasSeparateOwnerSecret: boolean;
  notify: NotifyFn;
  onStatsChanged: () => void;
}

const ACTION_META: Record<string, { label: string; icon: string; cls: string }> = {
  UPDATE_SITE_SETTINGS: {
    label: "Theme & Site",
    icon: "🎨",
    cls: "bg-amber-500/15 text-amber-200 border-amber-400/40",
  },
  UPDATE_POST: {
    label: "Edited Comic",
    icon: "🏷️",
    cls: "bg-sky-500/15 text-sky-200 border-sky-400/35",
  },
  UPDATE_ORIGINAL_LINK: {
    label: "Updated Source",
    icon: "🔗",
    cls: "bg-emerald-500/15 text-emerald-200 border-emerald-400/35",
  },
  FIX_BROKEN_MEDIA: {
    label: "Restored Images",
    icon: "🖼️",
    cls: "bg-orange-500/15 text-orange-200 border-orange-400/35",
  },
  DELETE_POST: {
    label: "Deleted Comic",
    icon: "🗑️",
    cls: "bg-rose-500/15 text-rose-200 border-rose-400/40",
  },
  CREATE_SERIES: {
    label: "Created Series",
    icon: "📚",
    cls: "bg-amber-500/15 text-amber-200 border-amber-400/35",
  },
  UPDATE_SERIES: {
    label: "Edited Series",
    icon: "✏️",
    cls: "bg-amber-500/15 text-amber-200 border-amber-400/35",
  },
  MERGE_SERIES: {
    label: "Merged Series",
    icon: "⇄",
    cls: "bg-violet-500/15 text-violet-200 border-violet-400/35",
  },
  DELETE_SERIES: {
    label: "Deleted Series",
    icon: "🗑️",
    cls: "bg-rose-500/15 text-rose-200 border-rose-400/40",
  },
  REORDER_CHAPTERS: {
    label: "Reordered Chapters",
    icon: "🔢",
    cls: "bg-amber-500/15 text-amber-200 border-amber-400/35",
  },
  ADD_CHAPTER: {
    label: "Added Chapter",
    icon: "➕",
    cls: "bg-emerald-500/15 text-emerald-200 border-emerald-400/35",
  },
  REMOVE_CHAPTER: {
    label: "Detached Chapter",
    icon: "➖",
    cls: "bg-orange-500/15 text-orange-200 border-orange-400/35",
  },
  STITCH_THREAD: {
    label: "Stitched Thread",
    icon: "🧵",
    cls: "bg-sky-500/15 text-sky-200 border-sky-400/35",
  },
  DETACH_THREAD: {
    label: "Detached Part",
    icon: "✂️",
    cls: "bg-orange-500/15 text-orange-200 border-orange-400/35",
  },
  REORDER_THREAD: {
    label: "Reordered Thread",
    icon: "🔢",
    cls: "bg-sky-500/15 text-sky-200 border-sky-400/35",
  },
  APPROVE_REPORT: {
    label: "Approved Report",
    icon: "✅",
    cls: "bg-emerald-500/15 text-emerald-200 border-emerald-400/35",
  },
  REJECT_REPORT: {
    label: "Rejected Report",
    icon: "❌",
    cls: "bg-slate-500/15 text-slate-200 border-slate-400/35",
  },
  ADD_BLACKLIST: {
    label: "Blocked Account",
    icon: "⛔",
    cls: "bg-rose-500/15 text-rose-200 border-rose-400/40",
  },
  REMOVE_BLACKLIST: {
    label: "Unblocked Account",
    icon: "🔓",
    cls: "bg-emerald-500/15 text-emerald-200 border-emerald-400/35",
  },
};

function renderCompactSnapshotInfo(snap: Record<string, unknown> | null) {
  if (!snap) return <span className="text-[#6d859e] italic">Empty (did not exist)</span>;

  const lines: { label: string; value: string }[] = [];

  if (typeof snap.artistHandle === "string") {
    lines.push({ label: "Artist", value: snap.artistHandle });
  }
  if (Array.isArray(snap.tags)) {
    const names = (snap.tags as { name?: string }[])
      .map((t) => t.name)
      .filter(Boolean)
      .join(", ");
    lines.push({ label: "Tags", value: names || "(none)" });
  }
  if (typeof snap.seriesTitle === "string") {
    lines.push({
      label: "Series",
      value: `${snap.seriesTitle}${snap.seriesOrder ? ` #${snap.seriesOrder}` : ""}`,
    });
  } else if ("seriesId" in snap && snap.seriesId === null && !("title" in snap)) {
    lines.push({ label: "Series", value: "Standalone" });
  }
  if (typeof snap.title === "string") {
    lines.push({ label: "Title", value: snap.title });
  }
  if (typeof snap.isVerified === "boolean") {
    lines.push({ label: "Verified", value: snap.isVerified ? "Yes ✓" : "No" });
  }
  if (Array.isArray(snap.chapters)) {
    lines.push({ label: "Chapters", value: `${snap.chapters.length} chapter(s)` });
  }
  if (Array.isArray(snap.translations)) {
    lines.push({
      label: "Translations",
      value: `${snap.translations.length} translation(s)`,
    });
  }
  if (Array.isArray(snap.parts)) {
    const pSummary = (snap.parts as { tweetId?: string; partNumber?: number | null; parentPostId?: string | null }[])
      .map((p) => `${p.tweetId?.slice(-6) || "?"} (Part ${p.partNumber ?? "standalone"})`)
      .join(" • ");
    lines.push({ label: "Thread Parts", value: pSummary });
  }
  if (typeof snap.handle === "string") {
    lines.push({
      label: "Account",
      value: `@${snap.handle.replace(/^@+/, "")} (${String(snap.type || "ALL")})`,
    });
  }
  if (typeof snap.reportStatus === "string") {
    lines.push({ label: "Report Status", value: snap.reportStatus });
  }
  if (typeof snap.note === "string") {
    lines.push({ label: "Result", value: snap.note });
  }

  if (lines.length === 0) {
    return (
      <span className="text-[#8ea8c2] text-[11px]">
        Snapshot saved ({Object.keys(snap).length} fields)
      </span>
    );
  }

  return (
    <div className="space-y-1">
      {lines.map((row) => (
        <div key={row.label} className="text-[11px] flex gap-1.5">
          <span className="text-[#7a93a8] font-bold shrink-0">{row.label}:</span>
          <span className="text-[#e2e8f0] break-words">{row.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function AuditLogTab({
  hasSeparateOwnerSecret,
  notify,
  onStatsChanged,
}: AuditLogTabProps) {
  const [entityType, setEntityType] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "reverted">("all");
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [revertingId, setRevertingId] = useState<string | null>(null);

  const loadLogs = useCallback(() => {
    setLoading(true);
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "25",
          entityType,
          status: statusFilter,
        });
        if (query) params.set("q", query);
        const res = await fetch(`/api/admin/audit?${params.toString()}`, {
          cache: "no-store",
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          setItems(data.items || []);
          setTotal(data.total || 0);
          setTotalPages(data.totalPages || 1);
        }
      } catch {
        if (!cancelled) notify("Failed to load change history", "error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, entityType, statusFilter, query, refreshTick, notify]);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    setQuery(searchInput.trim());
  }

  async function handleRevert(entry: AuditLogEntry) {
    if (
      !window.confirm(
        `Undo this change and restore the previous state?\n\n"${entry.summary}"`
      )
    ) {
      return;
    }
    setRevertingId(entry.id);
    try {
      const res = await fetch("/api/admin/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auditId: entry.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Could not restore change", "error");
      } else {
        notify(data.note || "Restored previous state!");
        loadLogs();
        onStatsChanged();
      }
    } catch {
      notify("Network error while restoring", "error");
    } finally {
      setRevertingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Owner Vault Info Banner */}
      <div className="rounded-3xl bg-linear-to-r from-amber-500/12 via-[#101c2d] to-violet-500/12 border border-amber-400/30 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center text-xl shrink-0">
            👑
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-white">
              Owner Safety Vault &amp; 1-Click Restore
            </h3>
            <p className="text-xs text-[#9ab3cc] mt-0.5 leading-relaxed">
              Every moderator change (including deleted comics, merged series, and tag edits) is automatically backed up here with full snapshots so you can inspect or restore anytime.
            </p>
            {!hasSeparateOwnerSecret && (
              <p className="text-[11px] text-amber-200/90 mt-1.5">
                💡 Tip: Add <code className="px-1.5 py-0.5 rounded bg-black/40 text-amber-300">OWNER_SECRET</code> to your environment variables so moderators using <code className="px-1.5 py-0.5 rounded bg-black/40 text-amber-300">ADMIN_SECRET</code> cannot see or access this Owner Vault.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] p-4 space-y-3">
        <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-[#647b93]">
              🔍
            </span>
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by mod name, artist, series title, or action..."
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: "ALL", label: "All Activity" },
              { key: "POST", label: "🏷️ Comics" },
              { key: "SERIES", label: "📚 Series" },
              { key: "THREAD", label: "🧵 Threads" },
              { key: "REPORT", label: "📋 Reports" },
              { key: "BLACKLIST", label: "⛔ Blacklist" },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setEntityType(f.key);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  entityType === f.key
                    ? "bg-amber-500/20 text-amber-200 border border-amber-400/45"
                    : "bg-[#0a1320] text-[#8ea8c2] hover:text-white border border-white/10"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                { key: "all", label: "All" },
                { key: "active", label: "Active" },
                { key: "reverted", label: "Restored" },
              ] as const
            ).map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => {
                  setStatusFilter(s.key);
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-xl text-[11px] font-bold cursor-pointer ${
                  statusFilter === s.key
                    ? "bg-[#3db4f2] text-[#071320]"
                    : "bg-[#0a1320] text-[#8ea8c2] border border-white/10"
                }`}
              >
                {s.label}
              </button>
            ))}
            <span className="text-xs text-[#8ea8c2] font-semibold ml-1">
              {loading ? "..." : `${total} log(s)`}
            </span>
          </div>
        </div>
      </div>

      {/* Audit Timeline */}
      {loading ? (
        <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center text-sm text-[#8ea8c2]">
          Loading change history...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center">
          <div className="text-4xl mb-2">🕰️</div>
          <p className="text-base font-black text-white">No recorded changes yet</p>
          <p className="text-xs text-[#8ea8c2] mt-1">
            Any edits, merges, or deletions made in Moderation Studio will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((entry) => {
            const meta = ACTION_META[entry.action] || {
              label: entry.action,
              icon: "📝",
              cls: "bg-slate-500/15 text-slate-200 border-slate-400/35",
            };
            const isExpanded = expandedId === entry.id;
            const isReverting = revertingId === entry.id;

            return (
              <div
                key={entry.id}
                className={`rounded-3xl border p-4 transition-colors ${
                  entry.isReverted
                    ? "bg-[#0d1623]/75 border-white/10 opacity-85"
                    : "bg-[#101c2d]/95 border-[#223955] hover:border-[#32547c]"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${meta.cls}`}
                      >
                        <span>{meta.icon}</span>
                        <span>{meta.label}</span>
                      </span>

                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/5 text-[#cbd5e1]">
                        <span>{entry.actorRole === "owner" ? "👑" : "🛡️"}</span>
                        <span>{entry.actorName}</span>
                      </span>

                      {entry.isReverted && (
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
                          ✓ Restored{entry.revertedBy ? ` by ${entry.revertedBy}` : ""}
                        </span>
                      )}

                      <span className="text-[11px] text-[#6d859e]">
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm font-semibold text-white leading-snug break-words">
                      {entry.summary}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                      className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-[#cbd5e1] cursor-pointer"
                    >
                      {isExpanded ? "▲ Hide Diff" : "▼ View Snapshot"}
                    </button>

                    {!entry.isReverted && (
                      <button
                        type="button"
                        disabled={isReverting}
                        onClick={() => handleRevert(entry)}
                        className="px-3.5 py-2 rounded-xl bg-amber-400 hover:brightness-110 disabled:opacity-50 text-[#0b1622] text-xs font-black cursor-pointer shadow-sm"
                      >
                        {isReverting ? "Restoring..." : "↩️ Undo & Restore"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Before / After Snapshot Comparison */}
                {isExpanded && (
                  <div className="mt-3.5 pt-3.5 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-[#0a1320] border border-amber-400/25 p-3.5 space-y-2">
                      <div className="text-[11px] font-black uppercase tracking-wider text-amber-300">
                        Before Change (Restorable Snapshot)
                      </div>
                      {renderCompactSnapshotInfo(entry.beforeSnapshot)}
                    </div>
                    <div className="rounded-2xl bg-[#0a1320] border border-sky-400/25 p-3.5 space-y-2">
                      <div className="text-[11px] font-black uppercase tracking-wider text-sky-300">
                        After Change
                      </div>
                      {renderCompactSnapshotInfo(entry.afterSnapshot)}
                    </div>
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
    </div>
  );
}
