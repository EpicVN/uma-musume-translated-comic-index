"use client";

import { useState, FormEvent } from "react";
import Link from "next/link";
import type { NotifyFn } from "./types";

interface ScrapeComicModalProps {
  onClose: () => void;
  notify: NotifyFn;
  onSuccess: () => void;
}

interface ScrapeResultData {
  artistName: string;
  artistHandle: string;
  translatorName: string;
  translatorHandle: string;
  sourceType: string;
  sourceUrl: string;
  translatedImagesCount: number;
  comicPath: string;
}

export default function ScrapeComicModal({
  onClose,
  notify,
  onSuccess,
}: ScrapeComicModalProps) {
  const [url, setUrl] = useState("");
  const [originalUrl, setOriginalUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScrapeResultData | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim() || loading) return;
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch("/api/admin/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          originalUrl: originalUrl.trim() || undefined,
          language: "en",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not scrape this link.");
      } else {
        setResult(data.result);
        notify("New comic scraped and indexed!");
        onSuccess();
      }
    } catch {
      setError("Network error while scraping comic.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="relative w-full max-w-lg overflow-hidden rounded-3xl bg-[#101c2c] border border-[#274060] shadow-[0_24px_70px_rgba(0,0,0,0.65)]">
        <div className="h-1.5 w-full bg-linear-to-r from-[#3db4f2] via-[#a78bfa] to-[#f472b6]" />

        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-linear-to-br from-[#3db4f2]/25 to-[#a78bfa]/25 border border-[#3db4f2]/40 flex items-center justify-center text-xl shrink-0">
                ✨
              </div>
              <div>
                <h3 className="text-lg font-black text-white">
                  Add Comic from X / Twitter
                </h3>
                <p className="text-xs text-[#8ba3bc] mt-0.5">
                  Same as Discord <span className="text-[#3db4f2] font-bold">/scrape</span> — fetches images, original source, character tags &amp; series automatically.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 text-[#94adc6] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              ✕
            </button>
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 text-xs text-rose-200 leading-relaxed">
              <strong className="font-bold">Scrape failed:</strong> {error}
            </div>
          )}

          {result ? (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/35 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-black text-emerald-300">
                <span>🎉</span>
                <span>Comic added successfully!</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-[#0a121d] p-2.5 border border-white/5">
                  <div className="text-[10px] uppercase font-bold text-[#7a93a8]">Artist</div>
                  <div className="font-bold text-white truncate mt-0.5">{result.artistName}</div>
                </div>
                <div className="rounded-xl bg-[#0a121d] p-2.5 border border-white/5">
                  <div className="text-[10px] uppercase font-bold text-[#7a93a8]">Translator</div>
                  <div className="font-bold text-white truncate mt-0.5">{result.translatorName}</div>
                </div>
                <div className="rounded-xl bg-[#0a121d] p-2.5 border border-white/5">
                  <div className="text-[10px] uppercase font-bold text-[#7a93a8]">Translated Pages</div>
                  <div className="font-bold text-[#3db4f2] mt-0.5">
                    {result.translatedImagesCount} page(s)
                  </div>
                </div>
                <div className="rounded-xl bg-[#0a121d] p-2.5 border border-white/5">
                  <div className="text-[10px] uppercase font-bold text-[#7a93a8]">Original Source</div>
                  <div className="font-bold text-amber-300 mt-0.5">{result.sourceType}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setUrl("");
                    setOriginalUrl("");
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-white cursor-pointer"
                >
                  Add Another
                </button>
                <Link
                  href={result.comicPath}
                  target="_blank"
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:brightness-110 text-[#071512] text-xs font-black"
                >
                  Open Comic ↗
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1.5">
                  Translated X / Twitter Post URL <span className="text-rose-400">*</span>
                </label>
                <input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://x.com/translator/status/123456789..."
                  className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-3 text-xs text-white placeholder-[#526982]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1.5">
                  Original X or Pixiv URL{" "}
                  <span className="text-[#647b93] font-normal">(optional — auto-detected if blank)</span>
                </label>
                <input
                  type="url"
                  value={originalUrl}
                  onChange={(e) => setOriginalUrl(e.target.value)}
                  placeholder="https://x.com/artist/status/... or https://www.pixiv.net/artworks/..."
                  className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-3 text-xs text-white placeholder-[#526982]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#a9c0d6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || !url.trim()}
                  className="px-5 py-2.5 rounded-xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] hover:brightness-110 disabled:opacity-45 text-xs font-black text-white shadow-[0_6px_20px_rgba(61,180,242,0.35)] cursor-pointer"
                >
                  {loading ? "Scraping..." : "✨ Scrape & Save"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
