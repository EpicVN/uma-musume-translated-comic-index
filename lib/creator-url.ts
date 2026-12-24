export function cleanCreatorHandle(handle?: string | null): string {
  if (!handle) return "";
  return handle.trim().replace(/^@+/, "");
}

export function isLinkableCreatorHandle(handle?: string | null): boolean {
  const clean = cleanCreatorHandle(handle).toLowerCase();
  return Boolean(clean && clean !== "unknown");
}

export function getCreatorHref(handle?: string | null): string | null {
  const clean = cleanCreatorHandle(handle);
  if (!clean || clean.toLowerCase() === "unknown") return null;
  return `/creator/${encodeURIComponent(clean)}`;
}

export function formatCompactViews(count?: number | null): string {
  if (!count || count <= 0) return "";
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return count.toLocaleString();
}
