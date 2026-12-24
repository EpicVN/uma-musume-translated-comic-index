import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/admin-auth";

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [
      totalComics,
      totalSeries,
      verifiedSeries,
      totalThreads,
      pendingReports,
      blacklistedCount,
      untaggedCount,
      auditActiveCount,
    ] = await Promise.all([
      prisma.translatedPost.count({ where: { parentPostId: null } }),
      prisma.series.count(),
      prisma.series.count({ where: { isVerified: true } }),
      prisma.translatedPost.count({
        where: {
          parentPostId: null,
          childParts: { some: {} },
        },
      }),
      prisma.comicReport.count({ where: { status: "PENDING" } }),
      prisma.blacklistedAccount.count(),
      prisma.originalPost.count({ where: { tags: { none: {} } } }),
      session.role === "owner"
        ? prisma.adminAuditLog.count({ where: { isReverted: false } })
        : Promise.resolve(0),
    ]);

    return NextResponse.json({
      totalComics,
      totalSeries,
      verifiedSeries,
      totalThreads,
      pendingReports,
      blacklistedCount,
      untaggedCount,
      ...(session.role === "owner" ? { auditActiveCount } : {}),
    });
  } catch (error) {
    console.error("[Admin Stats API] Error:", error);
    return NextResponse.json(
      { error: "Failed to load admin stats" },
      { status: 500 }
    );
  }
}
