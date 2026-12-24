import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/admin-auth";
import { revertAuditLog } from "@/lib/admin-audit";

export async function GET(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "owner") {
    return NextResponse.json(
      { error: "Owner permission required to inspect audit logs." },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const entityType = (searchParams.get("entityType") || "ALL").toUpperCase();
    const status = (searchParams.get("status") || "all").toLowerCase();
    const q = (searchParams.get("q") || "").trim();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "25", 10) || 25));
    const skip = (page - 1) * limit;

    const where: Prisma.AdminAuditLogWhereInput = {};
    const andConditions: Prisma.AdminAuditLogWhereInput[] = [];

    if (entityType !== "ALL") {
      andConditions.push({ entityType });
    }
    if (status === "active") {
      andConditions.push({ isReverted: false });
    } else if (status === "reverted") {
      andConditions.push({ isReverted: true });
    }
    if (q) {
      andConditions.push({
        OR: [
          { summary: { contains: q, mode: "insensitive" } },
          { actorName: { contains: q, mode: "insensitive" } },
          { action: { contains: q, mode: "insensitive" } },
          { entityId: { contains: q, mode: "insensitive" } },
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const [total, activeTotal, items] = await Promise.all([
      prisma.adminAuditLog.count({ where }),
      prisma.adminAuditLog.count({ where: { isReverted: false } }),
      prisma.adminAuditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
    ]);

    return NextResponse.json({
      items: items.map((item) => ({
        id: item.id,
        actorName: item.actorName,
        actorRole: item.actorRole,
        entityType: item.entityType,
        entityId: item.entityId,
        action: item.action,
        summary: item.summary,
        beforeSnapshot: item.beforeSnapshot,
        afterSnapshot: item.afterSnapshot,
        isReverted: item.isReverted,
        revertedAt: item.revertedAt ? item.revertedAt.toISOString() : null,
        revertedBy: item.revertedBy,
        createdAt: item.createdAt.toISOString(),
      })),
      total,
      activeTotal,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error("[Admin Audit GET] Error:", error);
    return NextResponse.json({ error: "Failed to load audit log" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "owner") {
    return NextResponse.json(
      { error: "Owner permission required to restore changes." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const auditId = typeof body?.auditId === "string" ? body.auditId.trim() : "";
    if (!auditId) {
      return NextResponse.json({ error: "Missing auditId" }, { status: 400 });
    }

    const result = await revertAuditLog(auditId, session.actorName);
    return NextResponse.json({ ok: true, note: result.note });
  } catch (error) {
    console.error("[Admin Audit Rollback] Error:", error);
    const message = error instanceof Error ? error.message : "Failed to restore change";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
