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

type ParsedSummary =
  | {
      kind: "CHARACTER_TAG";
      action: "UPDATE" | "ADD" | "REMOVE" | "REPLACE";
      added: string[];
      removed: string[];
      oldTag?: string;
      newTag?: string;
    }
  | {
      kind: "ORIGINAL_LINK";
      platform: "PIXIV" | "X" | "OTHER";
      url: string;
      refId?: string;
    }
  | {
      kind: "BROKEN_MEDIA";
      target: "ORIGINAL" | "TRANSLATED";
      url: string;
      note?: string;
    }
  | {
      kind: "SERIES_SUGGESTION";
      title?: string;
      order?: number;
      relatedUrl?: string;
    }
  | {
      kind: "MERGE_THREAD";
      rootUrl: string;
      partNumber: number;
    }
  | {
      kind: "IRRELEVANT_CONTENT";
      note: string;
    }
  | {
      kind: "COMIC_SUBMISSION";
      url: string;
      originalUrl?: string;
      language: string;
      note?: string;
    }
  | {
      kind: "OTHER";
      text: string;
    };

interface ReportPreview {
  transId: string;
  transTweetId: string;
  transTweetUrl: string;
  origId: string;
  origTweetId: string;
  origTweetUrl: string;
  thumbnail: string;
  mediaUrls: string[];
  origMediaUrls: string[];
  artistHandle: string;
  artistName: string;
  translatorHandle: string;
  translatorName?: string;
  series: { id: string; title: string; slug: string; isVerified?: boolean } | null;
  seriesOrder: number | null;
  chapterLabel: string | null;
  tags: {
    id?: string;
    slug: string;
    name: string;
    jpName?: string | null;
    colorCode: string;
    isManual?: boolean;
  }[];
}

interface ReportItem {
  id: string;
  postId: string;
  type: string;
  content: string;
  summary: ParsedSummary;
  status: "PENDING" | "APPROVED" | "REJECTED";
  handledBy: string | null;
  createdAt: string;
  preview: ReportPreview | null;
}

interface BlacklistItem {
  id: string;
  handle: string;
  type: "ARTIST" | "TRANSLATOR" | "ALL";
  reason: string | null;
  addedBy: string | null;
  createdAt: string;
}

interface ReportsAndBlacklistTabProps {
  mode: "reports" | "blacklist";
  tagOptions: AdminTagOption[];
  seriesOptions: CompactSeriesOption[];
  notify: NotifyFn;
  onStatsChanged: () => void;
}

const REPORT_TYPE_STYLE: Record<string, { label: string; icon: string; cls: string }> = {
  CHARACTER_TAG: {
    label: "Character Tags",
    icon: "🏷️",
    cls: "bg-sky-500/15 text-sky-200 border-sky-400/35",
  },
  SERIES_SUGGESTION: {
    label: "Series Suggestion",
    icon: "📚",
    cls: "bg-amber-500/15 text-amber-200 border-amber-400/35",
  },
  MERGE_THREAD: {
    label: "Merge Thread",
    icon: "🧵",
    cls: "bg-violet-500/15 text-violet-200 border-violet-400/35",
  },
  ORIGINAL_LINK: {
    label: "Original Link",
    icon: "🔗",
    cls: "bg-emerald-500/15 text-emerald-200 border-emerald-400/35",
  },
  BROKEN_MEDIA: {
    label: "Broken Image",
    icon: "🖼️",
    cls: "bg-orange-500/15 text-orange-200 border-orange-400/35",
  },
  IRRELEVANT_CONTENT: {
    label: "Not Umamusume",
    icon: "🚫",
    cls: "bg-rose-500/15 text-rose-200 border-rose-400/40",
  },
  COMIC_SUBMISSION: {
    label: "Comic Submission",
    icon: "✨",
    cls: "bg-cyan-500/15 text-cyan-200 border-cyan-400/40",
  },
  OTHER: {
    label: "Other",
    icon: "💬",
    cls: "bg-slate-500/15 text-slate-200 border-slate-400/35",
  },
};

const STATUS_LABELS: Record<"PENDING" | "APPROVED" | "REJECTED" | "ALL", string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  ALL: "All",
};

const BL_ROLE_LABELS: Record<"ALL" | "ARTIST" | "TRANSLATOR", string> = {
  ALL: "All Roles",
  ARTIST: "Artist",
  TRANSLATOR: "Translator",
};

export default function ReportsAndBlacklistTab({
  mode,
  tagOptions,
  seriesOptions,
  notify,
  onStatsChanged,
}: ReportsAndBlacklistTabProps) {
  const [statusFilter, setStatusFilter] = useState<"PENDING" | "APPROVED" | "REJECTED" | "ALL">(
    "PENDING"
  );
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [loadingReports, setLoadingReports] = useState(true);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [reportsTick, setReportsTick] = useState(0);
  const [editingComic, setEditingComic] = useState<EditableComicTarget | null>(null);

  const [blacklist, setBlacklist] = useState<BlacklistItem[]>([]);
  const [loadingBlacklist, setLoadingBlacklist] = useState(true);
  const [blacklistTick, setBlacklistTick] = useState(0);
  const [newHandle, setNewHandle] = useState("");
  const [newType, setNewType] = useState<"ALL" | "ARTIST" | "TRANSLATOR">("ALL");
  const [newReason, setNewReason] = useState("");
  const [addingBlacklist, setAddingBlacklist] = useState(false);
  const [blSearch, setBlSearch] = useState("");

  const loadReports = useCallback(() => {
    setLoadingReports(true);
    setReportsTick((t) => t + 1);
  }, []);

  const loadBlacklist = useCallback(() => {
    setLoadingBlacklist(true);
    setBlacklistTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (mode !== "reports") return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/admin/reports?status=${statusFilter}&limit=60`, {
          cache: "no-store",
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          setReports(data.items || []);
        }
      } catch {
        if (!cancelled) notify("Failed to load reports", "error");
      } finally {
        if (!cancelled) setLoadingReports(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, statusFilter, reportsTick, notify]);

  useEffect(() => {
    if (mode !== "blacklist") return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/blacklist", { cache: "no-store" });
        if (res.ok && !cancelled) {
          const data = await res.json();
          setBlacklist(data.items || []);
        }
      } catch {
        if (!cancelled) notify("Failed to load blacklist", "error");
      } finally {
        if (!cancelled) setLoadingBlacklist(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, blacklistTick, notify]);

  async function handleReportAction(reportId: string, action: "APPROVE" | "REJECT") {
    setBusyReportId(reportId);
    try {
      const res = await fetch("/api/admin/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId, action }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Action failed", "error");
      } else {
        notify(
          action === "APPROVE"
            ? data.note || "Report approved & applied!"
            : "Report rejected"
        );
        loadReports();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setBusyReportId(null);
    }
  }

  async function handleAddBlacklist(e: FormEvent) {
    e.preventDefault();
    if (!newHandle.trim() || addingBlacklist) return;
    setAddingBlacklist(true);
    try {
      const res = await fetch("/api/admin/blacklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: newHandle,
          type: newType,
          reason: newReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Failed to add account", "error");
      } else {
        notify(`Blacklisted ${formatHandle(data.item.handle)}`);
        setNewHandle("");
        setNewReason("");
        loadBlacklist();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    } finally {
      setAddingBlacklist(false);
    }
  }

  async function handleDeleteBlacklist(item: BlacklistItem) {
    try {
      const res = await fetch(`/api/admin/blacklist?id=${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        notify("Failed to remove account", "error");
      } else {
        notify(`Unblocked ${formatHandle(item.handle)}`);
        loadBlacklist();
        onStatsChanged();
      }
    } catch {
      notify("Network error", "error");
    }
  }

  function findTagMeta(nameOrSlug: string) {
    const clean = nameOrSlug.trim().toLowerCase();
    return tagOptions.find(
      (t) =>
        t.name.toLowerCase() === clean ||
        t.slug.toLowerCase() === clean ||
        (t.jpName || "").toLowerCase() === clean
    );
  }

  function renderFriendlySummary(summary: ParsedSummary) {
    if (summary.kind === "CHARACTER_TAG") {
      if (summary.action === "REPLACE" && summary.oldTag && summary.newTag) {
        return (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#8ba3bc] font-semibold">Replace tag:</span>
            <span className="px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-400/35 text-rose-200 font-bold line-through">
              {summary.oldTag}
            </span>
            <span className="text-[#7a93a8]">➔</span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-bold">
              {summary.newTag}
            </span>
          </div>
        );
      }

      return (
        <div className="space-y-2">
          {summary.added.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-emerald-300 mr-1">
                ➕ Add:
              </span>
              {summary.added.map((name) => {
                const meta = findTagMeta(name);
                return (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-xs font-bold text-emerald-100"
                  >
                    {meta?.thumbImg ? (
                      <span className="relative w-5 h-5 rounded-full overflow-hidden shrink-0">
                        <Image
                          src={meta.thumbImg}
                          alt={name}
                          fill
                          unoptimized
                          className="object-cover object-top"
                        />
                      </span>
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-emerald-400 ml-1" />
                    )}
                    {meta?.name || name}
                  </span>
                );
              })}
            </div>
          )}

          {summary.removed.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-rose-300 mr-1">
                ➖ Remove:
              </span>
              {summary.removed.map((name) => {
                const meta = findTagMeta(name);
                return (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/35 text-xs font-bold text-rose-100"
                  >
                    {meta?.thumbImg ? (
                      <span className="relative w-5 h-5 rounded-full overflow-hidden shrink-0">
                        <Image
                          src={meta.thumbImg}
                          alt={name}
                          fill
                          unoptimized
                          className="object-cover object-top"
                        />
                      </span>
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-rose-400 ml-1" />
                    )}
                    {meta?.name || name}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (summary.kind === "ORIGINAL_LINK") {
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 font-bold text-emerald-200">
            {summary.platform === "PIXIV"
              ? `🎨 Pixiv${summary.refId ? ` #${summary.refId}` : ""}`
              : `🐦 X / Twitter${summary.refId ? ` #${summary.refId}` : ""}`}
          </span>
          <a
            href={summary.url}
            target="_blank"
            rel="noreferrer"
            className="text-[#3db4f2] hover:underline truncate max-w-full"
          >
            {summary.url} ↗
          </a>
        </div>
      );
    }

    if (summary.kind === "BROKEN_MEDIA") {
      return (
        <div className="space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-orange-500/15 border border-orange-400/35 text-orange-200 font-bold">
              {summary.target === "ORIGINAL" ? "🇯🇵 Original / Raw" : "🌐 Translated"}
            </span>
            {summary.url && (
              <a
                href={summary.url}
                target="_blank"
                rel="noreferrer"
                className="text-[#3db4f2] hover:underline truncate"
              >
                Source URL ↗
              </a>
            )}
          </div>
          {summary.note && <p className="text-[#cbd5e1]">Note: {summary.note}</p>}
        </div>
      );
    }

    if (summary.kind === "SERIES_SUGGESTION") {
      return (
        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {summary.title && (
              <span className="font-bold text-amber-200">
                📚 Series: {summary.title}
              </span>
            )}
            {summary.order !== undefined && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 font-bold">
                Ch. {summary.order}
              </span>
            )}
          </div>
          {summary.relatedUrl && (
            <a
              href={summary.relatedUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[#3db4f2] hover:underline block truncate"
            >
              Reference: {summary.relatedUrl} ↗
            </a>
          )}
        </div>
      );
    }

    if (summary.kind === "MERGE_THREAD") {
      return (
        <div className="space-y-1 text-xs">
          <div className="font-bold text-violet-200">
            🧵 Attach as Part {summary.partNumber} under:
          </div>
          <a
            href={summary.rootUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[#3db4f2] hover:underline block truncate"
          >
            {summary.rootUrl} ↗
          </a>
        </div>
      );
    }

    if (summary.kind === "IRRELEVANT_CONTENT") {
      return (
        <div className="text-xs text-rose-200">
          🚫 <strong className="font-bold">Requested removal:</strong> {summary.note}
        </div>
      );
    }

    if (summary.kind === "COMIC_SUBMISSION") {
      return (
        <div className="space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 font-bold text-[10px] uppercase">
              {summary.language}
            </span>
            <a
              href={summary.url}
              target="_blank"
              rel="noreferrer"
              className="text-[#3db4f2] hover:underline font-semibold truncate max-w-full"
            >
              🐦 {summary.url} ↗
            </a>
          </div>
          {summary.originalUrl && (
            <a
              href={summary.originalUrl}
              target="_blank"
              rel="noreferrer"
              className="text-emerald-300 hover:underline block truncate"
            >
              🎨 Source: {summary.originalUrl} ↗
            </a>
          )}
          {summary.note && (
            <p className="text-[#cbd5e1]">Note: {summary.note}</p>
          )}
        </div>
      );
    }

    return <div className="text-xs text-[#cbd5e1]">{summary.text}</div>;
  }

  if (mode === "reports") {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0f1b2b]/90 border border-[#1f344e] p-3.5 sm:p-4">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(["PENDING", "APPROVED", "REJECTED", "ALL"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  statusFilter === st
                    ? "bg-[#3db4f2] text-[#071320] shadow-sm"
                    : "bg-[#0a1320] text-[#8ea8c2] hover:text-white border border-white/10"
                }`}
              >
                {STATUS_LABELS[st]}
              </button>
            ))}
          </div>
          <span className="text-xs text-[#8ea8c2] font-semibold">
            {loadingReports ? "Loading..." : `${reports.length} report(s)`}
          </span>
        </div>

        {loadingReports ? (
          <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center text-sm text-[#8ea8c2]">
            Loading reports...
          </div>
        ) : reports.length === 0 ? (
          <div className="rounded-3xl bg-[#0f1b2b]/70 border border-[#1f344e] p-12 text-center">
            <div className="text-4xl mb-2.5">🌸</div>
            <p className="text-base font-black text-white">
              No {STATUS_LABELS[statusFilter].toLowerCase()} reports!
            </p>
            <p className="text-xs text-[#8ea8c2] mt-1">
              Everything in this queue is clean and up to date.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {reports.map((rep) => {
              const typeStyle = REPORT_TYPE_STYLE[rep.type] || REPORT_TYPE_STYLE.OTHER;
              const isBusy = busyReportId === rep.id;

              return (
                <div
                  key={rep.id}
                  className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] hover:border-[#305075] p-4 sm:p-5 flex flex-col gap-3.5 shadow-lg transition-colors"
                >
                  <div className="flex items-start gap-3.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (!rep.preview) return;
                        setEditingComic({ ...rep.preview });
                      }}
                      className="relative w-20 h-24 rounded-2xl overflow-hidden bg-[#09121e] border border-white/10 shrink-0 group cursor-pointer"
                      title="Click to preview & edit comic"
                    >
                      {rep.preview?.thumbnail ? (
                        <Image
                          src={rep.preview.thumbnail}
                          alt="Comic preview"
                          fill
                          unoptimized
                          className="object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xs text-[#526982]">
                          N/A
                        </div>
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${typeStyle.cls}`}
                        >
                          <span>{typeStyle.icon}</span>
                          <span>{typeStyle.label}</span>
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                            rep.status === "APPROVED"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : rep.status === "REJECTED"
                                ? "bg-rose-500/15 text-rose-300"
                                : "bg-amber-500/15 text-amber-200"
                          }`}
                        >
                          {STATUS_LABELS[rep.status]}
                        </span>
                        <span className="text-[11px] text-[#6d859e] ml-auto">
                          {new Date(rep.createdAt).toLocaleDateString()}
                        </span>
                      </div>

                      {rep.preview ? (
                        <div className="text-xs text-[#cbd5e1] truncate">
                          <span className="text-rose-300 font-bold">ART</span>{" "}
                          {formatHandle(rep.preview.artistHandle)}{" "}
                          <span className="text-[#4a627a]">•</span>{" "}
                          <span className="text-amber-300 font-bold">TL</span>{" "}
                          {formatHandle(rep.preview.translatorHandle)}
                        </div>
                      ) : rep.type === "COMIC_SUBMISSION" ? (
                        <div className="text-xs text-cyan-200 font-semibold">
                          New community comic suggestion — click Approve to auto-scrape
                        </div>
                      ) : (
                        <div className="text-xs text-[#7a93a8]">
                          Target comic not found (may have been deleted)
                        </div>
                      )}

                      {rep.preview && rep.preview.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          <span className="text-[10px] text-[#6d859e] self-center mr-0.5">
                            Current:
                          </span>
                          {rep.preview.tags.slice(0, 4).map((t) => (
                            <span
                              key={t.slug}
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[#cbd5e1]"
                            >
                              {t.name}
                            </span>
                          ))}
                          {rep.preview.tags.length > 4 && (
                            <span className="text-[10px] text-[#7a93a8] self-center">
                              +{rep.preview.tags.length - 4}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Friendly Human-Readable Proposed Change Box */}
                  <div className="rounded-2xl bg-[#0a1320] border border-white/10 p-3.5">
                    {renderFriendlySummary(rep.summary)}
                  </div>

                  {/* Action Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-3">
                      {rep.preview?.transId && (
                        <Link
                          href={`/post/${rep.preview.transId}`}
                          target="_blank"
                          className="text-xs font-bold text-[#3db4f2] hover:underline"
                        >
                          Open Comic ↗
                        </Link>
                      )}
                      {rep.preview && (
                        <button
                          type="button"
                          onClick={() => setEditingComic(rep.preview)}
                          className="text-xs font-bold text-[#cbd5e1] hover:text-white cursor-pointer"
                        >
                          ✏️ Edit Directly
                        </button>
                      )}
                      {rep.handledBy && (
                        <span className="text-[11px] text-[#6d859e]">
                          by {rep.handledBy}
                        </span>
                      )}
                    </div>

                    {rep.status === "PENDING" && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReportAction(rep.id, "REJECT")}
                          className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-xs font-bold text-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReportAction(rep.id, "APPROVE")}
                          className="px-4 py-2 rounded-xl bg-emerald-500 hover:brightness-110 text-[#071512] text-xs font-black transition-all cursor-pointer disabled:opacity-50 shadow-[0_4px_14px_rgba(16,185,129,0.28)]"
                        >
                          {isBusy
                            ? rep.type === "COMIC_SUBMISSION"
                              ? "Scraping..."
                              : "Applying..."
                            : rep.type === "COMIC_SUBMISSION"
                              ? "✨ Approve & Scrape"
                              : "✓ Approve & Apply"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {editingComic && (
          <ComicEditorModal
            comic={editingComic}
            tagOptions={tagOptions}
            seriesOptions={seriesOptions}
            onClose={() => setEditingComic(null)}
            onSaved={() => {
              loadReports();
              onStatsChanged();
            }}
            notify={notify}
          />
        )}
      </div>
    );
  }

  // BLACKLIST MODE
  const filteredBl = blacklist.filter((b) => {
    if (!blSearch.trim()) return true;
    const q = blSearch.trim().toLowerCase().replace(/^@+/, "");
    return (
      b.handle.toLowerCase().includes(q) ||
      (b.reason || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleAddBlacklist}
        className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] p-4 sm:p-5 space-y-3"
      >
        <div>
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <span>⛔</span>
            <span>Add Account to Crawler Blacklist</span>
          </h3>
          <p className="text-xs text-[#8ea8c2] mt-0.5">
            The automatic crawler will skip all posts from accounts listed below.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={newHandle}
            onChange={(e) => setNewHandle(e.target.value)}
            placeholder="@handle or x.com/handle"
            className="sm:col-span-4 rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2.5 text-xs text-white placeholder-[#526982]"
          />
          <select
            value={newType}
            onChange={(e) => setNewType(e.target.value as "ALL" | "ARTIST" | "TRANSLATOR")}
            className="sm:col-span-2 rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-3 py-2.5 text-xs font-bold text-white"
          >
            <option value="ALL">All Roles</option>
            <option value="ARTIST">Artist Only</option>
            <option value="TRANSLATOR">Translator Only</option>
          </select>
          <input
            type="text"
            value={newReason}
            onChange={(e) => setNewReason(e.target.value)}
            placeholder="Reason (optional, e.g. AI spam / non-Uma)"
            className="sm:col-span-4 rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2.5 text-xs text-white placeholder-[#526982]"
          />
          <button
            type="submit"
            disabled={addingBlacklist || !newHandle.trim()}
            className="sm:col-span-2 rounded-2xl bg-rose-500 hover:bg-rose-600 disabled:opacity-45 text-white text-xs font-black py-2.5 px-4 transition-colors cursor-pointer"
          >
            {addingBlacklist ? "Adding..." : "+ Block"}
          </button>
        </div>
      </form>

      <div className="rounded-3xl bg-[#101c2d]/95 border border-[#223955] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="text"
            value={blSearch}
            onChange={(e) => setBlSearch(e.target.value)}
            placeholder="🔍 Filter blacklisted handles..."
            className="w-full sm:w-80 rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2 text-xs text-white placeholder-[#526982]"
          />
          <span className="text-xs text-[#8ea8c2] font-semibold">
            {loadingBlacklist ? "Loading..." : `${filteredBl.length} account(s)`}
          </span>
        </div>

        {filteredBl.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#8ea8c2]">
            No blacklisted accounts match your search.
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {filteredBl.map((item) => (
              <div
                key={item.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black text-white">
                      {formatHandle(item.handle)}
                    </span>
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-200 border border-rose-400/30">
                      {BL_ROLE_LABELS[item.type]}
                    </span>
                  </div>
                  <div className="text-xs text-[#8ea8c2] mt-0.5">
                    {item.reason || "No reason specified"}{" "}
                    {item.addedBy ? `• added by ${item.addedBy}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteBlacklist(item)}
                  className="px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/40 text-xs font-bold text-[#cbd5e1] hover:text-rose-200 transition-colors cursor-pointer"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
