/**
 * Shared image URL utilities for Twitter/X (pbs.twimg.com) and Pixiv (i.pximg.net) media.
 */

export type TwitterImageSize = "small" | "medium" | "large" | "orig";

export function formatMediaUrl(
  url?: string | null,
  size: TwitterImageSize = "orig",
): string {
  if (!url) return "";

  // Route Pixiv images through our local Referer-safe proxy
  if (url.includes("pximg.net") || url.includes("pixiv.cat")) {
    const rawPximg = url.replace("i.pixiv.cat", "i.pximg.net");
    // For thumbnails, prefer Pixiv's master1200 derivative if available, otherwise proxy as-is
    return `/api/proxy/pixiv?url=${encodeURIComponent(rawPximg)}`;
  }

  // Convert Twitter media size parameter (pbs.twimg.com/media/...)
  if (url.includes("pbs.twimg.com/media/")) {
    if (/[?&]name=[a-zA-Z0-9_]+/.test(url)) {
      return url.replace(/([?&]name=)[a-zA-Z0-9_]+/, `$1${size}`);
    }
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}name=${size}`;
  }

  return url;
}

export function getThumbnailUrl(url?: string | null): string {
  return formatMediaUrl(url, "medium");
}

export function getSmallThumbnailUrl(url?: string | null): string {
  return formatMediaUrl(url, "small");
}
