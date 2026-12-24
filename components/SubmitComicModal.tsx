"use client";

import { useState, useEffect, FormEvent } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";

interface SubmitComicModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function SubmitComicModal({
  isOpen,
  onClose,
}: SubmitComicModalProps) {
  const [url, setUrl] = useState("");
  const [originalUrl, setOriginalUrl] = useState("");
  const [note, setNote] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<
    | { kind: "submitted" }
    | { kind: "already_queued" }
    | { kind: "already_exists"; comicPath: string }
    | null
  >(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, submitting, onClose]);

  const resetForm = () => {
    setUrl("");
    setOriginalUrl("");
    setNote("");
    setHoneypot("");
    setError(null);
    setOutcome(null);
  };

  const handleClose = () => {
    if (submitting) return;
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim() || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          originalUrl: originalUrl.trim() || undefined,
          language: "en",
          note: note.trim() || undefined,
          honeypot,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not submit comic.");
      } else if (data.alreadyExists && data.comicPath) {
        setOutcome({ kind: "already_exists", comicPath: data.comicPath });
      } else if (data.alreadyQueued) {
        setOutcome({ kind: "already_queued" });
      } else {
        setOutcome({ kind: "submitted" });
      }
    } catch {
      setError("Network error. Please try again in a moment.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-80 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg overflow-hidden rounded-3xl bg-[#101c2d] border border-[#284263] shadow-[0_24px_75px_rgba(0,0,0,0.7)]"
      >
        <div className="h-1.5 w-full bg-linear-to-r from-[#3db4f2] via-[#34d399] to-[#f472b6]" />

        <div className="p-5 sm:p-6 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-linear-to-br from-[#3db4f2]/25 to-[#34d399]/25 border border-[#3db4f2]/40 flex items-center justify-center text-xl shrink-0">
                ✨
              </div>
              <div>
                <h3 className="text-lg font-black text-white">
                  Submit a Translated Comic
                </h3>
                <p className="text-xs text-[#8ea8c2] mt-0.5">
                  Found an Uma Musume translation we missed? Share the X link and our mods will add it!
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 text-[#94adc6] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
              aria-label="Close"
            >
              ✕
            </button>
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-500/15 border border-rose-400/40 px-4 py-3 text-xs font-semibold text-rose-200 leading-relaxed">
              ⚠️ {error}
            </div>
          )}

          {outcome ? (
            <div className="rounded-2xl bg-[#0a1320] border border-white/10 p-5 text-center space-y-3">
              {outcome.kind === "already_exists" ? (
                <>
                  <div className="text-3xl">🎉</div>
                  <h4 className="text-base font-black text-white">
                    Good news — it&apos;s already in the archive!
                  </h4>
                  <p className="text-xs text-[#8ea8c2]">
                    This translation has already been indexed on Umazing Index.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={resetForm}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#cbd5e1] cursor-pointer"
                    >
                      Submit Another
                    </button>
                    <Link
                      href={outcome.comicPath}
                      onClick={handleClose}
                      className="px-4 py-2 rounded-xl bg-[#3db4f2] hover:brightness-110 text-[#071320] text-xs font-black"
                    >
                      Open Comic ↗
                    </Link>
                  </div>
                </>
              ) : outcome.kind === "already_queued" ? (
                <>
                  <div className="text-3xl">⏳</div>
                  <h4 className="text-base font-black text-white">
                    Already in the Mod Queue!
                  </h4>
                  <p className="text-xs text-[#8ea8c2]">
                    Someone else recently suggested this comic — our moderators will review and add it soon.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={resetForm}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#cbd5e1] cursor-pointer"
                    >
                      Submit Another
                    </button>
                    <button
                      type="button"
                      onClick={handleClose}
                      className="px-4 py-2 rounded-xl bg-[#3db4f2] text-[#071320] text-xs font-black cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-3xl">🌸</div>
                  <h4 className="text-base font-black text-emerald-300">
                    Thank you for contributing!
                  </h4>
                  <p className="text-xs text-[#8ea8c2]">
                    Your suggestion has been sent to our moderators. Once approved, it will appear on the archive automatically.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={resetForm}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#cbd5e1] cursor-pointer"
                    >
                      Submit Another
                    </button>
                    <button
                      type="button"
                      onClick={handleClose}
                      className="px-4 py-2 rounded-xl bg-emerald-500 text-[#071512] text-xs font-black cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Honeypot */}
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                className="hidden"
                aria-hidden="true"
              />

              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1.5">
                  Translated X / Twitter Link <span className="text-rose-400">*</span>
                </label>
                <input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://x.com/translator/status/123456789..."
                  className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2.5 text-xs text-white placeholder-[#526982]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1.5">
                  Original Artist Link (X or Pixiv){" "}
                  <span className="text-[#6d859e] font-normal">(optional)</span>
                </label>
                <input
                  type="url"
                  value={originalUrl}
                  onChange={(e) => setOriginalUrl(e.target.value)}
                  placeholder="https://x.com/artist/status/... or https://www.pixiv.net/artworks/..."
                  className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2.5 text-xs text-white placeholder-[#526982]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#cbd5e1] mb-1.5">
                  Note for Mods{" "}
                  <span className="text-[#6d859e] font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={250}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Characters featured, series name..."
                  className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2.5 text-xs text-white placeholder-[#526982]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#a9c0d6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !url.trim()}
                  className="px-5 py-2.5 rounded-xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] hover:brightness-110 disabled:opacity-45 text-xs font-black text-white shadow-[0_6px_20px_rgba(61,180,242,0.35)] cursor-pointer"
                >
                  {submitting ? "Submitting..." : "✨ Submit Comic"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
