// lib/scraper-pixiv.ts

export interface PixivSeriesNavData {
  seriesId: string;
  title: string;
  order: number;
}

export interface PixivScrapedData {
  illustId: string;
  title: string;
  caption: string;
  artistId: string;
  artistName: string;
  artistAccount: string;
  profileUrl: string;
  postedAt: string;
  pageCount: number;
  mediaUrls: string[];
  seriesNavData?: PixivSeriesNavData | null;
}

/**
 * Trích xuất Illust ID từ URL Pixiv
 * Hỗ trợ: https://www.pixiv.net/artworks/123456
 *         https://www.pixiv.net/en/artworks/123456
 */
export function extractPixivId(url: string): string | null {
  const match =
    url.match(/artworks\/(\d+)/i) ||
    url.match(/illust_id=(\d+)/i) ||
    url.match(/pixiv\.net\/i\/(\d+)/i);
  return match ? match[1] : null;
}

/**
 * Cào metadata và link ảnh gốc từ Pixiv Ajax API
 */
export async function scrapePixivMetadata(
  pixivUrl: string,
  cookiePhpsessid?: string, // Truyền PHPSESSID nếu cần cào bài R-18 / yêu cầu login
): Promise<PixivScrapedData | null> {
  const illustId = extractPixivId(pixivUrl);
  if (!illustId) return null;

  try {
    const headers: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Referer: `https://www.pixiv.net/artworks/${illustId}`,
    };

    const resolvedCookie = cookiePhpsessid || process.env.PIXIV_PHPSESSID?.trim();
    if (resolvedCookie) {
      headers["Cookie"] = `PHPSESSID=${resolvedCookie}`;
    }

    // 1. Lấy thông tin chung của tác phẩm & tác giả
    const mainRes = await fetch(
      `https://www.pixiv.net/ajax/illust/${illustId}?lang=en`,
      { headers, signal: AbortSignal.timeout(10000) },
    );

    if (!mainRes.ok) {
      console.error(
        `[Pixiv] Lỗi fetch illust ${illustId}: Status ${mainRes.status}`,
      );
      return null;
    }

    const mainJson = await mainRes.json();
    if (mainJson.error) {
      console.error(`[Pixiv API Error]:`, mainJson.message);
      return null;
    }

    const body = mainJson.body;
    const pageCount: number = body.pageCount || 1;
    const originalPhotos: string[] = [];

    // 2. Lấy link ảnh gốc (fallback sang /pages nếu urls.original bị null)
    const singleUrl =
      body.urls?.original || body.urls?.regular || body.urls?.small || null;
    if (pageCount === 1 && singleUrl) {
      originalPhotos.push(singleUrl);
    } else {
      const pagesRes = await fetch(
        `https://www.pixiv.net/ajax/illust/${illustId}/pages?lang=en`,
        { headers, signal: AbortSignal.timeout(10000) },
      );
      if (pagesRes.ok) {
        const pagesJson = await pagesRes.json();
        if (!pagesJson.error && Array.isArray(pagesJson.body)) {
          for (const p of pagesJson.body) {
            const pageUrl =
              p.urls?.original || p.urls?.regular || p.urls?.small;
            if (pageUrl) {
              originalPhotos.push(pageUrl);
            }
          }
        }
      }
      if (originalPhotos.length === 0 && singleUrl) {
        originalPhotos.push(singleUrl);
      }
    }

    let seriesNavData: PixivSeriesNavData | null = null;
    if (body.seriesNavData && body.seriesNavData.seriesId) {
      seriesNavData = {
        seriesId: String(body.seriesNavData.seriesId),
        title: String(
          body.seriesNavData.title || body.title || "Pixiv Series",
        ).trim(),
        order: Number(body.seriesNavData.order) || 1,
      };
    }

    return {
      illustId,
      title: body.title || "",
      caption: body.description || "",
      artistId: body.userId,
      artistName: body.userName || "Pixiv Artist",
      artistAccount: body.userAccount || `pixiv_${body.userId}`,
      profileUrl: `https://www.pixiv.net/users/${body.userId}`,
      postedAt: body.createDate || new Date().toISOString(),
      pageCount,
      mediaUrls: originalPhotos, // Lưu thẳng mảng URL gốc "https://i.pximg.net/..."
      seriesNavData,
    };
  } catch (err) {
    console.error(`[Pixiv Scraper Error] ${pixivUrl}:`, err);
    return null;
  }
}
