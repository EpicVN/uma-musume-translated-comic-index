"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import type { NotifyFn } from "./types";
import type {
  SiteSettings,
  SiteThemeId,
  SnowIntensity,
} from "@/lib/site-settings";

interface SiteSettingsTabProps {
  notify: NotifyFn;
  onStatsChanged: () => void;
}

const DEFAULT_DRAFT: SiteSettings = {
  theme: "default",
  snowIntensity: "gentle",
  festiveBannerEnabled: true,
  festiveBannerTitle: "Merry Christmas, Trainers!",
  festiveBannerSubtitle:
    "Grab a warm drink and enjoy cozy translated Uma Musume comics this winter season.",
  maintenanceEnabled: false,
  maintenanceTitle: "Archives Taking a Quick Nap!",
  maintenanceMessage:
    "Some older comics are undergoing routine maintenance. New comics remain available.",
  updatedBy: null,
  updatedAt: null,
};

export default function SiteSettingsTab({
  notify,
  onStatsChanged,
}: SiteSettingsTabProps) {
  const [saved, setSaved] = useState<SiteSettings | null>(null);
  const [draft, setDraft] = useState<SiteSettings>(DEFAULT_DRAFT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/settings", { cache: "no-store" });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || "Could not load site settings.");
        }
        const data = await res.json();
        if (!cancelled && data.settings) {
          setSaved(data.settings);
          setDraft(data.settings);
        }
      } catch (err) {
        if (!cancelled) {
          notify(
            err instanceof Error ? err.message : "Failed to load site settings",
            "error",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notify]);

  const hasUnsavedChanges =
    saved !== null &&
    (draft.theme !== saved.theme ||
      draft.snowIntensity !== saved.snowIntensity ||
      draft.festiveBannerEnabled !== saved.festiveBannerEnabled ||
      draft.festiveBannerTitle !== saved.festiveBannerTitle ||
      draft.festiveBannerSubtitle !== saved.festiveBannerSubtitle ||
      draft.maintenanceEnabled !== saved.maintenanceEnabled ||
      draft.maintenanceTitle !== saved.maintenanceTitle ||
      draft.maintenanceMessage !== saved.maintenanceMessage);

  async function persistSettings(
    payload: Partial<SiteSettings>,
    successMsg: string,
  ) {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to save site settings.");
      }
      setSaved(data.settings);
      setDraft(data.settings);
      notify(successMsg, "success");
      onStatsChanged();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Could not update site settings",
        "error",
      );
    } finally {
      setSaving(false);
    }
  }

  function handleSaveAll() {
    void persistSettings(
      {
        theme: draft.theme,
        snowIntensity: draft.snowIntensity,
        festiveBannerEnabled: draft.festiveBannerEnabled,
        festiveBannerTitle: draft.festiveBannerTitle,
        festiveBannerSubtitle: draft.festiveBannerSubtitle,
        maintenanceEnabled: draft.maintenanceEnabled,
        maintenanceTitle: draft.maintenanceTitle,
        maintenanceMessage: draft.maintenanceMessage,
      },
      draft.theme === "christmas"
        ? "Christmas Winter theme & settings are now live!"
        : "Original Classic UI & site settings saved!",
    );
  }

  function handleQuickSwitchTheme(targetTheme: SiteThemeId) {
    setDraft((prev) => ({ ...prev, theme: targetTheme }));
    void persistSettings(
      {
        ...draft,
        theme: targetTheme,
      },
      targetTheme === "christmas"
        ? "Switched Home Page to Christmas Winter Edition!"
        : "Restored Home Page to Original Classic UI!",
    );
  }

  if (loading) {
    return (
      <div className="rounded-3xl bg-[#0e1a2a] border border-[#1f344e] p-8 text-center text-sm text-[#8ea8c2]">
        Loading Owner Site Settings...
      </div>
    );
  }

  const activeTheme = saved?.theme || "default";

  return (
    <div className="space-y-5">
      {/* Owner Exclusive Header */}
      <div className="relative overflow-hidden rounded-3xl bg-linear-to-br from-[#1d1912] via-[#131d2d] to-[#0d1726] border border-amber-400/30 p-5 sm:p-6 shadow-xl">
        <div className="pointer-events-none absolute -top-16 -right-12 w-56 h-56 rounded-full bg-amber-400/10 blur-3xl" />

        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-black uppercase tracking-widest">
                👑 Owner Exclusive
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                  activeTheme === "christmas"
                    ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
                    : "bg-sky-500/15 border-sky-400/35 text-sky-200"
                }`}
              >
                Live: {activeTheme === "christmas" ? "🎄 Christmas Winter" : "🌙 Classic Midnight"}
              </span>
            </div>
            <h3 className="text-lg sm:text-xl font-black text-white">
              Seasonal Theme &amp; Site Controls
            </h3>
            <p className="text-xs sm:text-sm text-[#9ab3cc] max-w-2xl">
              Switch the Home Page atmosphere instantly with one click. Changes take effect immediately for all visitors and are logged in History &amp; Restore.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTheme === "christmas" ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickSwitchTheme("default")}
                className="px-4 py-2.5 rounded-2xl bg-white/8 hover:bg-white/15 border border-white/15 text-xs font-black text-white transition-all cursor-pointer disabled:opacity-50"
              >
                ↩ Revert to Original UI
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleQuickSwitchTheme("christmas")}
                className="px-4 py-2.5 rounded-2xl bg-linear-to-r from-rose-500 via-amber-500 to-emerald-500 hover:brightness-110 text-xs font-black text-white shadow-[0_6px_20px_rgba(245,158,11,0.3)] transition-all cursor-pointer disabled:opacity-50"
              >
                🎄 Turn On Christmas Theme
              </button>
            )}

            <Link
              href="/"
              target="_blank"
              className="px-3.5 py-2.5 rounded-2xl bg-[#102033] hover:bg-[#172d47] border border-[#294361] text-xs font-bold text-[#cbd5e1] hover:text-white transition-colors"
            >
              Preview Home ↗
            </Link>
          </div>
        </div>
      </div>

      {/* Section 1: Visual Theme Cards */}
      <div className="rounded-3xl bg-[#0e1928]/90 border border-[#1f344e] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm sm:text-base font-black text-white">
              1. Website Theme (Feed, Series, Umas &amp; Library)
            </h4>
            <p className="text-xs text-[#7f9bb5]">
              Choose the active look across all public pages. Switch back to the original UI anytime with one click.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Option A: Classic Original UI */}
          <button
            type="button"
            onClick={() => setDraft((prev) => ({ ...prev, theme: "default" }))}
            className={`group text-left rounded-2xl p-4 border-2 transition-all cursor-pointer ${
              draft.theme === "default"
                ? "bg-[#112236] border-[#3db4f2] shadow-[0_0_25px_rgba(61,180,242,0.2)]"
                : "bg-[#0a1320] border-[#1c2e45] hover:border-[#3db4f2]/50"
            }`}
          >
            {/* Mini Visual Preview */}
            <div className="relative h-28 rounded-xl overflow-hidden bg-linear-to-b from-[#162945] via-[#0b1622] to-[#08101a] border border-white/10 p-3 mb-3.5">
              <div className="absolute -top-6 -left-6 w-24 h-24 rounded-full bg-[#3db4f2]/20 blur-xl" />
              <div className="relative flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-[#19304d] border border-[#3db4f2]/50" />
                  <div className="space-y-1">
                    <div className="h-2 w-24 rounded bg-white/80" />
                    <div className="h-1.5 w-16 rounded bg-[#3db4f2]/60" />
                  </div>
                </div>
                <div className="flex gap-1">
                  <span className="h-4 w-10 rounded-full bg-[#3db4f2]" />
                  <span className="h-4 w-8 rounded-full bg-white/10" />
                </div>
              </div>
              <div className="relative grid grid-cols-4 gap-2 mt-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-11 rounded-lg bg-[#122235] border border-white/10"
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-lg">🌙</span>
                <span className="text-sm font-black text-white">
                  Classic Midnight (Original UI)
                </span>
              </div>
              {draft.theme === "default" && (
                <span className="px-2 py-0.5 rounded-full bg-[#3db4f2]/20 border border-[#3db4f2]/50 text-[#7dd3fc] text-[10px] font-black uppercase">
                  Selected
                </span>
              )}
            </div>
            <p className="text-xs text-[#8ea8c2] mt-1.5 leading-relaxed">
              The clean, original A Certain Umazing Index design with cool sapphire gradients and classic cyan accents.
            </p>
          </button>

          {/* Option B: Christmas Winter Edition */}
          <button
            type="button"
            onClick={() =>
              setDraft((prev) => ({ ...prev, theme: "christmas" }))
            }
            className={`group text-left rounded-2xl p-4 border-2 transition-all cursor-pointer ${
              draft.theme === "christmas"
                ? "bg-linear-to-br from-[#102624] via-[#131d2d] to-[#23141c] border-amber-400 shadow-[0_0_25px_rgba(251,191,36,0.2)]"
                : "bg-[#0a1320] border-[#1c2e45] hover:border-amber-400/50"
            }`}
          >
            {/* Mini Visual Preview */}
            <div className="relative h-28 rounded-xl overflow-hidden bg-linear-to-b from-[#112d31] via-[#0a1824] to-[#07111a] border border-amber-300/25 p-3 mb-3.5">
              {/* Mini Fairy Lights */}
              <div className="absolute top-1.5 inset-x-3 flex justify-between">
                {["#fbbf24", "#f43f5e", "#34d399", "#7dd3fc", "#fbbf24", "#f43f5e", "#34d399"].map(
                  (col, idx) => (
                    <span
                      key={idx}
                      style={{ backgroundColor: col, boxShadow: `0 0 8px ${col}` }}
                      className="w-1.5 h-1.5 rounded-full"
                    />
                  ),
                )}
              </div>
              <div className="absolute -top-4 -right-4 w-24 h-24 rounded-full bg-amber-400/20 blur-xl" />
              <div className="absolute -bottom-6 -left-4 w-24 h-24 rounded-full bg-emerald-500/20 blur-xl" />

              <div className="relative flex items-center justify-between mt-2">
                <div className="flex items-center gap-2">
                  <div className="relative w-6 h-6 rounded-lg bg-[#152f36] border border-amber-300/60 flex items-center justify-center text-[10px]">
                    🎅
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 w-24 rounded bg-amber-100/90" />
                    <div className="h-1.5 w-16 rounded bg-emerald-300/70" />
                  </div>
                </div>
                <div className="flex gap-1">
                  <span className="h-4 w-10 rounded-full bg-linear-to-r from-rose-500 to-amber-500" />
                  <span className="h-4 w-8 rounded-full bg-white/10" />
                </div>
              </div>
              <div className="relative grid grid-cols-4 gap-2 mt-3.5">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-10 rounded-lg bg-[#10212b] border border-amber-300/25"
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-lg">🎄</span>
                <span className="text-sm font-black text-amber-100">
                  Christmas Winter Edition
                </span>
              </div>
              {draft.theme === "christmas" && (
                <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-200 text-[10px] font-black uppercase">
                  Selected
                </span>
              )}
            </div>
            <p className="text-xs text-[#9ab3cc] mt-1.5 leading-relaxed">
              Cozy winter pine backdrop, warm twinkling fairy lights, Santa-hat logo, gentle snowfall canvas &amp; festive Gift Comic unwrapper.
            </p>
          </button>
        </div>
      </div>

      {/* Section 2: Christmas Atmosphere Options */}
      <div
        className={`rounded-3xl bg-[#0e1928]/90 border border-[#1f344e] p-5 sm:p-6 space-y-5 transition-opacity ${
          draft.theme === "christmas" ? "opacity-100" : "opacity-65"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm sm:text-base font-black text-white">
              2. Christmas Atmosphere Details
            </h4>
            <p className="text-xs text-[#7f9bb5]">
              {draft.theme === "christmas"
                ? "Fine-tune snowfall intensity and the holiday greeting card on the Home Page."
                : "These options apply automatically whenever Christmas Winter Edition is active."}
            </p>
          </div>
        </div>

        {/* Snowfall Intensity */}
        <div className="space-y-2">
          <label className="block text-xs font-black uppercase tracking-wider text-[#9ab3cc]">
            Snowfall Effect
          </label>
          <div className="grid grid-cols-3 gap-2 max-w-md">
            {(
              [
                { key: "off", label: "Off", icon: "🚫" },
                { key: "gentle", label: "Gentle", icon: "❄️" },
                { key: "festive", label: "Festive", icon: "🌨️" },
              ] as { key: SnowIntensity; label: string; icon: string }[]
            ).map((opt) => {
              const selected = draft.snowIntensity === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, snowIntensity: opt.key }))
                  }
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-black transition-all cursor-pointer ${
                    selected
                      ? "bg-amber-400/20 border-amber-400/60 text-amber-100 shadow-sm"
                      : "bg-[#09121e] border-[#1f344e] text-[#8ea8c2] hover:text-white hover:border-white/20"
                  }`}
                >
                  <span>{opt.icon}</span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[#6d859e]">
            Optimized lightweight canvas (auto-reduces particles on mobile and includes a local Snow On/Off toggle for visitors).
          </p>
        </div>

        {/* Festive Greeting Banner */}
        <div className="pt-4 border-t border-[#1b2d44] space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-black uppercase tracking-wider text-[#9ab3cc]">
                Festive Home Greeting Card
              </div>
              <p className="text-[11px] text-[#6d859e] mt-0.5">
                Displays a cozy holiday strip above the feed with an interactive &ldquo;Unwrap a Random Comic&rdquo; gift button.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.festiveBannerEnabled}
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  festiveBannerEnabled: !prev.festiveBannerEnabled,
                }))
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                draft.festiveBannerEnabled
                  ? "bg-emerald-500/80 border-emerald-400"
                  : "bg-[#162334] border-[#283e5a]"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  draft.festiveBannerEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          {draft.festiveBannerEnabled && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#8ea8c2] mb-1">
                  Holiday Headline
                </label>
                <input
                  type="text"
                  maxLength={90}
                  value={draft.festiveBannerTitle}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      festiveBannerTitle: e.target.value,
                    }))
                  }
                  placeholder="Merry Christmas, Trainers!"
                  className="w-full rounded-xl bg-[#09121e] border border-[#223852] focus:border-amber-400 px-3.5 py-2.5 text-xs text-white placeholder-[#5a738c] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#8ea8c2] mb-1">
                  Holiday Subtitle
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={draft.festiveBannerSubtitle}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      festiveBannerSubtitle: e.target.value,
                    }))
                  }
                  placeholder="Grab a warm drink and enjoy cozy translated Uma Musume comics..."
                  className="w-full rounded-xl bg-[#09121e] border border-[#223852] focus:border-amber-400 px-3.5 py-2.5 text-xs text-white placeholder-[#5a738c] focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section 3: Global Maintenance Notice */}
      <div className="rounded-3xl bg-[#0e1928]/90 border border-[#1f344e] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="text-sm sm:text-base font-black text-white">
              3. Site-Wide Maintenance Notice (Optional)
            </h4>
            <p className="text-xs text-[#7f9bb5]">
              Toggle the floating carrot maintenance popup across the website without needing a code redeploy.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draft.maintenanceEnabled}
            onClick={() =>
              setDraft((prev) => ({
                ...prev,
                maintenanceEnabled: !prev.maintenanceEnabled,
              }))
            }
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
              draft.maintenanceEnabled
                ? "bg-amber-500 border-amber-400"
                : "bg-[#162334] border-[#283e5a]"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                draft.maintenanceEnabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {draft.maintenanceEnabled && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-bold text-[#8ea8c2] mb-1">
                Notice Title
              </label>
              <input
                type="text"
                maxLength={90}
                value={draft.maintenanceTitle}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    maintenanceTitle: e.target.value,
                  }))
                }
                className="w-full rounded-xl bg-[#09121e] border border-[#223852] focus:border-amber-400 px-3.5 py-2.5 text-xs text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#8ea8c2] mb-1">
                Notice Message
              </label>
              <input
                type="text"
                maxLength={240}
                value={draft.maintenanceMessage}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    maintenanceMessage: e.target.value,
                  }))
                }
                className="w-full rounded-xl bg-[#09121e] border border-[#223852] focus:border-amber-400 px-3.5 py-2.5 text-xs text-white focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Bottom Save Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0b1523] border border-[#1f344e] px-4 py-3.5">
        <div className="text-xs text-[#7f9bb5]">
          {hasUnsavedChanges ? (
            <span className="text-amber-300 font-bold">
              ● You have unsaved changes
            </span>
          ) : saved?.updatedAt ? (
            <span>
              Last saved by{" "}
              <strong className="text-[#cbd5e1]">
                {saved.updatedBy || "Owner"}
              </strong>{" "}
              · {new Date(saved.updatedAt).toLocaleString()}
            </span>
          ) : (
            <span>All settings are synced with live site.</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {hasUnsavedChanges && saved && (
            <button
              type="button"
              disabled={saving}
              onClick={() => setDraft(saved)}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-[#cbd5e1] cursor-pointer"
            >
              Discard
            </button>
          )}
          <button
            type="button"
            disabled={saving || !hasUnsavedChanges}
            onClick={handleSaveAll}
            className="px-5 py-2.5 rounded-xl bg-linear-to-r from-amber-400 to-orange-500 hover:brightness-110 disabled:opacity-45 text-[#0b1622] text-xs font-black shadow-[0_6px_20px_rgba(245,158,11,0.3)] transition-all cursor-pointer disabled:cursor-not-allowed"
          >
            {saving ? "Saving..." : "✨ Save & Apply Live"}
          </button>
        </div>
      </div>
    </div>
  );
}
