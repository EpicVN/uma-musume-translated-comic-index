"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";

interface AdminLoginFormProps {
  isSecretConfigured: boolean;
}

export default function AdminLoginForm({ isSecretConfigured }: AdminLoginFormProps) {
  const router = useRouter();
  const [actorName, setActorName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password.trim() || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, actorName: actorName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Incorrect passphrase");
        setLoading(false);
        return;
      }
      router.refresh();
    } catch {
      setError("Network error while signing in");
      setLoading(false);
    }
  }

  return (
    <div className="max-w-md mx-auto mt-10 sm:mt-16">
      <div className="relative overflow-hidden rounded-3xl bg-linear-to-b from-[#132338] to-[#0e1929] border border-[#264060] shadow-[0_24px_70px_rgba(0,0,0,0.6)] p-6 sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-linear-to-r from-[#f472b6] via-[#3db4f2] to-[#34d399]" />

        <div className="flex items-center gap-3.5 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-linear-to-br from-[#f472b6]/25 to-[#3db4f2]/25 border border-white/15 flex items-center justify-center text-2xl shadow-inner shrink-0">
            🌸
          </div>
          <div>
            <h2 className="text-xl font-black tracking-tight text-white">
              Moderation Studio
            </h2>
            <p className="text-xs text-[#8ea8c2] mt-0.5">
              Sign in with your Moderator or Owner passphrase to continue.
            </p>
          </div>
        </div>

        {!isSecretConfigured && (
          <div className="mb-5 rounded-2xl bg-amber-500/10 border border-amber-400/35 px-4 py-3 text-xs text-amber-200 leading-relaxed">
            <strong className="font-bold block mb-1">Admin passphrase not configured</strong>
            Please set <code className="px-1.5 py-0.5 rounded bg-black/40 text-amber-300">ADMIN_SECRET</code>{" "}
            (and optionally <code className="px-1.5 py-0.5 rounded bg-black/40 text-amber-300">OWNER_SECRET</code>) in your environment variables and restart the server.
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-2xl bg-rose-500/15 border border-rose-400/40 px-4 py-2.5 text-xs font-semibold text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-actor-name"
              className="block text-xs font-bold text-[#cbd5e1] mb-1.5"
            >
              Your Name / Nickname{" "}
              <span className="text-[#6d859e] font-normal">(recorded in change history)</span>
            </label>
            <input
              id="admin-actor-name"
              type="text"
              value={actorName}
              onChange={(e) => setActorName(e.target.value)}
              placeholder="e.g. Owner, Mod Alex..."
              maxLength={40}
              disabled={!isSecretConfigured || loading}
              className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-2.5 text-sm text-white placeholder-[#526982] transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="admin-passphrase"
              className="block text-xs font-bold text-[#cbd5e1] mb-1.5"
            >
              Passphrase
            </label>
            <div className="relative">
              <input
                id="admin-passphrase"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter passphrase..."
                autoFocus
                disabled={!isSecretConfigured || loading}
                className="w-full rounded-2xl bg-[#0a1320] border border-[#223854] focus:border-[#3db4f2] focus:outline-none px-4 py-3 pr-16 text-sm text-white placeholder-[#526982] transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#8ea8c2] hover:text-white px-2 py-1 rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={!isSecretConfigured || loading || !password.trim()}
            className="w-full rounded-2xl bg-linear-to-r from-[#3db4f2] to-[#2563eb] hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed text-white font-black text-sm py-3 shadow-[0_6px_22px_rgba(61,180,242,0.35)] transition-all cursor-pointer"
          >
            {loading ? "Signing in..." : "Unlock Moderation Studio"}
          </button>
        </form>

        <p className="text-[11px] text-[#6d859e] text-center mt-5">
          Your session stays signed in securely for 7 days.
        </p>
      </div>
    </div>
  );
}
