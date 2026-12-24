"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import type {
  AdminStats,
  AdminTabKey,
  AdminTagOption,
  CompactSeriesOption,
  NotifyFn,
} from "./types";
import PostsManagerTab from "./PostsManagerTab";
import SeriesManagerTab from "./SeriesManagerTab";
import ThreadsManagerTab from "./ThreadsManagerTab";
import ReportsAndBlacklistTab from "./ReportsAndBlacklistTab";
import ScrapeComicModal from "./ScrapeComicModal";
import AuditLogTab from "./AuditLogTab";
import SiteSettingsTab from "./SiteSettingsTab";

interface AdminDashboardProps {
  tagOptions: AdminTagOption[];
  role: "owner" | "mod";
  actorName: string;
  hasSeparateOwnerSecret: boolean;
}

export default function AdminDashboard({
  tagOptions,
  role,
  actorName,
  hasSeparateOwnerSecret,
}: AdminDashboardProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<AdminTabKey>("reports");
  const [postsInitialFilter, setPostsInitialFilter] = useState<string>("all");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [seriesOptions, setSeriesOptions] = useState<CompactSeriesOption[]>([]);
  const [loadingStats, setLoadingStats] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [showScrapeModal, setShowScrapeModal] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "success" | "error" } | null>(
    null
  );

  const isOwner = role === "owner";

  const notify: NotifyFn = useCallback((message, tone = "success") => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchStatsAndSeries = useCallback(() => {
    setLoadingStats(true);
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [statsRes, seriesRes] = await Promise.all([
          fetch("/api/admin/stats", { cache: "no-store" }),
          fetch("/api/admin/series?compact=1", { cache: "no-store" }),
        ]);
        if (cancelled) return;
        if (statsRes.status === 401) {
          router.refresh();
          return;
        }
        if (statsRes.ok) {
          const sData = await statsRes.json();
          if (!cancelled) setStats(sData);
        }
        if (seriesRes.ok) {
          const serData = await seriesRes.json();
          if (!cancelled) setSeriesOptions(serData.items || []);
        }
      } catch {
        if (!cancelled) notify("Could not refresh dashboard overview", "error");
      } finally {
        if (!cancelled) setLoadingStats(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshTick, router, notify]);

  async function handleSignOut() {
    await fetch("/api/admin/auth", { method: "DELETE" });
    router.refresh();
  }

  const tabs: { key: AdminTabKey; label: string; icon: string; badge?: number; ownerOnly?: boolean }[] = [
    {
      key: "reports",
      label: "Reports",
      icon: "📋",
      badge: stats?.pendingReports,
    },
    { key: "posts", label: "Comics & Characters", icon: "🏷️" },
    { key: "series", label: "Series", icon: "📚" },
    { key: "threads", label: "Multi-Part Threads", icon: "🧵" },
    { key: "blacklist", label: "Blacklist", icon: "⛔" },
    ...(isOwner
      ? [
          {
            key: "settings" as AdminTabKey,
            label: "Theme & Site",
            icon: "🎨",
            ownerOnly: true,
          },
          {
            key: "audit" as AdminTabKey,
            label: "History & Restore",
            icon: "🕰️",
            badge: stats?.auditActiveCount,
            ownerOnly: true,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5 pb-16">
      {/* Floating Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm">
          <div
            className={`rounded-2xl px-4 py-3 text-xs font-bold shadow-[0_14px_40px_rgba(0,0,0,0.6)] border flex items-center gap-2.5 backdrop-blur-md ${
              toast.tone === "error"
                ? "bg-[#2c121d]/95 border-rose-500/50 text-rose-100"
                : "bg-[#0e2924]/95 border-emerald-400/50 text-emerald-100"
            }`}
          >
            <span className="text-base">{toast.tone === "error" ? "⚠️" : "✨"}</span>
            <span className="leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-2 text-white/60 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Warm Hero Banner & KPI Overview */}
      <div className="relative overflow-hidden rounded-3xl bg-linear-to-br from-[#122236] via-[#0f1b2b] to-[#0c1624] border border-[#243b57] p-4 sm:p-6 shadow-[0_16px_50px_rgba(0,0,0,0.45)]">
        <div className="pointer-events-none absolute -top-20 -right-16 w-72 h-72 rounded-full bg-[#3db4f2]/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-12 w-64 h-64 rounded-full bg-[#f472b6]/8 blur-3xl" />

        <div className="relative flex flex-wrap items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-linear-to-br from-[#f472b6]/25 via-[#3db4f2]/25 to-[#34d399]/25 border border-white/15 flex items-center justify-center text-2xl shadow-inner shrink-0">
              🌸
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-2xl font-black tracking-tight text-white">
                  Moderation Studio
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    isOwner
                      ? "bg-amber-500/15 text-amber-200 border-amber-400/40"
                      : "bg-sky-500/15 text-sky-200 border-sky-400/35"
                  }`}
                >
                  <span>{isOwner ? "👑" : "🛡️"}</span>
                  <span>
                    {actorName} ({isOwner ? "Owner" : "Mod"})
                  </span>
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#8ea8c2] mt-0.5">
                Review community reports, tag Uma characters, organize series &amp; add new comics.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowScrapeModal(true)}
              className="px-4 py-2.5 rounded-2xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] hover:brightness-110 text-xs font-black text-white shadow-[0_6px_20px_rgba(61,180,242,0.35)] transition-all cursor-pointer"
            >
              ✨ Add Comic (/scrape)
            </button>
            <button
              type="button"
              onClick={fetchStatsAndSeries}
              disabled={loadingStats}
              className="px-3.5 py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-[#cbd5e1] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {loadingStats ? "Syncing..." : "↻ Refresh"}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3.5 py-2.5 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-bold text-rose-200 transition-colors cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>

        {/* 5 Friendly Tactile KPI Cards */}
        <div className="relative grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setActiveTab("reports")}
            className={`group text-left rounded-2xl p-3.5 sm:p-4 border transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
              (stats?.pendingReports ?? 0) > 0
                ? "bg-linear-to-br from-rose-500/20 to-rose-900/10 border-rose-400/45 shadow-[0_4px_20px_rgba(244,63,94,0.18)]"
                : "bg-[#0a1320]/80 border-white/10 hover:border-[#3db4f2]/50"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#9ab3cc]">Pending Reports</span>
              <span className="w-7 h-7 rounded-xl bg-rose-500/15 flex items-center justify-center text-sm">
                📋
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`text-2xl sm:text-3xl font-black ${
                  (stats?.pendingReports ?? 0) > 0 ? "text-rose-200" : "text-white"
                }`}
              >
                {stats ? stats.pendingReports : "—"}
              </span>
              {(stats?.pendingReports ?? 0) === 0 && stats && (
                <span className="text-[11px] font-bold text-emerald-300">All clear ✨</span>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setPostsInitialFilter("untagged");
              setActiveTab("posts");
            }}
            className="group text-left rounded-2xl p-3.5 sm:p-4 bg-[#0a1320]/80 border border-white/10 hover:border-amber-400/50 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#9ab3cc]">Untagged Comics</span>
              <span className="w-7 h-7 rounded-xl bg-amber-500/15 flex items-center justify-center text-sm">
                🏷️
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl sm:text-3xl font-black text-amber-300">
                {stats ? stats.untaggedCount : "—"}
              </span>
              <span className="text-[11px] text-[#6d859e]">
                / {stats ? stats.totalComics.toLocaleString() : "—"}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("series")}
            className="group text-left rounded-2xl p-3.5 sm:p-4 bg-[#0a1320]/80 border border-white/10 hover:border-emerald-400/50 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#9ab3cc]">Comic Series</span>
              <span className="w-7 h-7 rounded-xl bg-emerald-500/15 flex items-center justify-center text-sm">
                📚
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl sm:text-3xl font-black text-white">
                {stats ? stats.totalSeries : "—"}
              </span>
              <span className="text-[11px] font-bold text-emerald-300">
                {stats ? `${stats.verifiedSeries} verified` : ""}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("threads")}
            className="group text-left rounded-2xl p-3.5 sm:p-4 bg-[#0a1320]/80 border border-white/10 hover:border-[#3db4f2]/50 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#9ab3cc]">Stitched Threads</span>
              <span className="w-7 h-7 rounded-xl bg-[#3db4f2]/15 flex items-center justify-center text-sm">
                🧵
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-[#3db4f2]">
                {stats ? stats.totalThreads : "—"}
              </span>
              <span className="text-[11px] text-[#6d859e]">threads</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab(isOwner ? "audit" : "blacklist")}
            className="col-span-2 sm:col-span-1 group text-left rounded-2xl p-3.5 sm:p-4 bg-[#0a1320]/80 border border-white/10 hover:border-amber-400/50 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#9ab3cc]">
                {isOwner ? "Backup History" : "Blacklisted"}
              </span>
              <span
                className={`w-7 h-7 rounded-xl flex items-center justify-center text-sm ${
                  isOwner ? "bg-amber-500/15" : "bg-rose-500/15"
                }`}
              >
                {isOwner ? "🕰️" : "⛔"}
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-white">
                {stats
                  ? isOwner
                    ? stats.auditActiveCount ?? 0
                    : stats.blacklistedCount
                  : "—"}
              </span>
              <span className="text-[11px] text-[#6d859e]">
                {isOwner ? "snapshots" : "accounts"}
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Friendly Pill Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        <div className="inline-flex items-center p-1.5 rounded-2xl bg-[#0b1523] border border-[#1f344e] gap-1 shadow-inner">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  if (tab.key === "posts") setPostsInitialFilter("all");
                  setActiveTab(tab.key);
                }}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? tab.ownerOnly
                      ? "bg-linear-to-r from-amber-400 to-orange-500 text-[#0b1622] shadow-[0_4px_16px_rgba(245,158,11,0.35)]"
                      : "bg-linear-to-r from-[#3db4f2] to-[#2563eb] text-white shadow-[0_4px_16px_rgba(61,180,242,0.35)]"
                    : "text-[#8ea8c2] hover:text-white hover:bg-white/5"
                }`}
              >
                <span>{tab.icon}</span>
                <span>{tab.label}</span>
                {typeof tab.badge === "number" && tab.badge > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      active
                        ? "bg-black/20 text-current"
                        : tab.ownerOnly
                          ? "bg-amber-500/20 text-amber-200 border border-amber-400/35"
                          : "bg-rose-500/25 text-rose-200 border border-rose-400/40"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Tab Content */}
      <div>
        {activeTab === "reports" && (
          <ReportsAndBlacklistTab
            mode="reports"
            tagOptions={tagOptions}
            seriesOptions={seriesOptions}
            notify={notify}
            onStatsChanged={fetchStatsAndSeries}
          />
        )}
        {activeTab === "blacklist" && (
          <ReportsAndBlacklistTab
            mode="blacklist"
            tagOptions={tagOptions}
            seriesOptions={seriesOptions}
            notify={notify}
            onStatsChanged={fetchStatsAndSeries}
          />
        )}
        {activeTab === "posts" && (
          <PostsManagerTab
            key={postsInitialFilter}
            tagOptions={tagOptions}
            seriesOptions={seriesOptions}
            initialFilter={postsInitialFilter}
            notify={notify}
            onStatsChanged={fetchStatsAndSeries}
          />
        )}
        {activeTab === "series" && (
          <SeriesManagerTab
            seriesOptions={seriesOptions}
            notify={notify}
            onStatsChanged={fetchStatsAndSeries}
          />
        )}
        {activeTab === "threads" && (
          <ThreadsManagerTab
            notify={notify}
            onStatsChanged={fetchStatsAndSeries}
          />
        )}
        {activeTab === "settings" && isOwner && (
          <SiteSettingsTab
            notify={notify}
            onStatsChanged={fetchStatsAndSeries}
          />
        )}
        {activeTab === "audit" && isOwner && (
          <AuditLogTab
            hasSeparateOwnerSecret={hasSeparateOwnerSecret}
            notify={notify}
            onStatsChanged={fetchStatsAndSeries}
          />
        )}
      </div>

      {/* Manual Scrape Modal */}
      {showScrapeModal && (
        <ScrapeComicModal
          onClose={() => setShowScrapeModal(false)}
          notify={notify}
          onSuccess={fetchStatsAndSeries}
        />
      )}
    </div>
  );
}
