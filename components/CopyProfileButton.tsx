"use client";

import { useState } from "react";

interface CopyProfileButtonProps {
  handle: string;
}

export default function CopyProfileButton({ handle }: CopyProfileButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const clean = handle.trim().replace(/^@+/, "");
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/creator/${encodeURIComponent(clean)}`
        : `https://uma-index.top/creator/${encodeURIComponent(clean)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all active:scale-95 cursor-pointer ${
        copied
          ? "bg-emerald-500/20 border-emerald-400/55 text-emerald-200"
          : "bg-white/6 hover:bg-white/12 border-white/12 hover:border-[#3db4f2]/50 text-[#cbd5e1] hover:text-white"
      }`}
      title="Copy shareable creator profile link"
    >
      <span>{copied ? "✓" : "🔗"}</span>
      <span>{copied ? "Link Copied!" : "Share Profile"}</span>
    </button>
  );
}
