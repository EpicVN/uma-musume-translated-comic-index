import { revalidatePath, revalidateTag } from "next/cache";

export interface RevalidateComicCacheOptions {
  postIds?: (string | null | undefined)[];
  seriesSlugs?: (string | null | undefined)[];
  creatorHandles?: (string | null | undefined)[];
  includeFilters?: boolean;
}

/**
 * Purges both Next.js Data Cache tags (unstable_cache with immediate expire: 0)
 * and Route Cache paths so edits, report approvals, scrapes, and rollbacks
 * appear immediately on both Feed cards AND intercepted / standalone Reader modals.
 */
export function revalidateComicCaches(options?: RevalidateComicCacheOptions) {
  try {
    revalidateTag("comics-feed", { expire: 0 });
    revalidateTag("series-hub", { expire: 0 });
    revalidateTag("characters-directory", { expire: 0 });

    if (options?.includeFilters !== false) {
      revalidateTag("filter-options", { expire: 0 });
    }

    revalidatePath("/", "page");
    revalidatePath("/series", "page");
    revalidatePath("/characters", "page");
    revalidatePath("/post/[id]", "page");
    revalidatePath("/(.)post/[id]", "page");

    if (options?.postIds) {
      const seen = new Set<string>();
      for (const raw of options.postIds) {
        const id = raw?.trim();
        if (id && !seen.has(id)) {
          seen.add(id);
          revalidatePath(`/post/${id}`, "page");
        }
      }
    }

    if (options?.seriesSlugs) {
      const seen = new Set<string>();
      for (const raw of options.seriesSlugs) {
        const slug = raw?.trim();
        if (slug && !seen.has(slug)) {
          seen.add(slug);
          revalidatePath(`/series/${slug}`, "page");
        }
      }
    }

    if (options?.creatorHandles) {
      const seen = new Set<string>();
      for (const raw of options.creatorHandles) {
        const clean = raw?.trim().replace(/^@+/, "");
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          revalidatePath(`/creator/${encodeURIComponent(clean)}`, "page");
        }
      }
    }
  } catch (err) {
    console.error("[CacheInvalidation] Failed to revalidate comic caches:", err);
  }
}
