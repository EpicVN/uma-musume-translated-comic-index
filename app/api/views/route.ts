import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Lightweight in-memory burst throttle (IP + transId -> last counted ms)
const VIEW_THROTTLE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_THROTTLE_ENTRIES = 5000;
const recentViewsMap = new Map<string, number>();

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim().slice(0, 64);
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim().slice(0, 64);
  return "unknown";
}

function shouldCountView(key: string): boolean {
  const now = Date.now();
  const prev = recentViewsMap.get(key);
  if (prev && now - prev < VIEW_THROTTLE_TTL_MS) {
    return false;
  }

  // Prune stale entries occasionally to bound memory
  if (recentViewsMap.size >= MAX_THROTTLE_ENTRIES) {
    for (const [k, ts] of recentViewsMap) {
      if (now - ts >= VIEW_THROTTLE_TTL_MS) {
        recentViewsMap.delete(k);
      }
    }
    if (recentViewsMap.size >= MAX_THROTTLE_ENTRIES) {
      recentViewsMap.clear();
    }
  }

  recentViewsMap.set(key, now);
  return true;
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let transId = "";

    if (contentType.includes("application/json")) {
      const body = (await req.json()) as { transId?: unknown };
      if (typeof body.transId === "string") {
        transId = body.transId.trim();
      }
    } else {
      // Support navigator.sendBeacon plain-text JSON payload
      const raw = await req.text();
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as { transId?: unknown };
          if (typeof parsed.transId === "string") {
            transId = parsed.transId.trim();
          }
        } catch {
          // ignore invalid beacon text
        }
      }
    }

    if (!transId || transId.length > 80) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const ip = getClientIp(req);
    const throttleKey = `${ip}:${transId}`;

    if (!shouldCountView(throttleKey)) {
      return NextResponse.json({ ok: true, counted: false });
    }

    const result = await prisma.translatedPost.updateMany({
      where: {
        parentPostId: null,
        OR: [{ tweetId: transId }, { id: transId }],
      },
      data: {
        viewCount: { increment: 1 },
      },
    });

    return NextResponse.json({ ok: true, counted: result.count > 0 });
  } catch (err) {
    console.error("[Views API] Failed to record view:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
