import { NextRequest, NextResponse } from "next/server";
import { BlacklistTargetType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/admin-auth";
import { recordAdminAudit } from "@/lib/admin-audit";

function normalizeHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(www\.)?(x\.com|twitter\.com)\//i, "")
    .replace(/^@+/, "")
    .split(/[/?#]/)[0]
    .trim()
    .toLowerCase();
}

export async function GET() {
  if (!(await getAdminSession())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const items = await prisma.blacklistedAccount.findMany({
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      items: items.map((item) => ({
        id: item.id,
        handle: item.handle,
        type: item.type,
        reason: item.reason,
        addedBy: item.addedBy,
        createdAt: item.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("[Admin Blacklist GET] Error:", error);
    return NextResponse.json({ error: "Failed to load blacklist" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const rawHandle = typeof body?.handle === "string" ? body.handle : "";
    const handle = normalizeHandle(rawHandle);
    const rawType = typeof body?.type === "string" ? body.type.toUpperCase() : "ALL";
    const type = (["ARTIST", "TRANSLATOR", "ALL"].includes(rawType)
      ? rawType
      : "ALL") as BlacklistTargetType;
    const reason =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim()
        : null;

    if (!handle) {
      return NextResponse.json({ error: "Invalid handle" }, { status: 400 });
    }

    const existingBefore = await prisma.blacklistedAccount.findUnique({
      where: { handle },
    });

    const record = await prisma.blacklistedAccount.upsert({
      where: { handle },
      update: { type, reason, addedBy: session.actorName },
      create: { handle, type, reason, addedBy: session.actorName },
    });

    await recordAdminAudit({
      session,
      entityType: "BLACKLIST",
      entityId: record.id,
      action: "ADD_BLACKLIST",
      summary: `Blacklisted @${record.handle} (${record.type})${reason ? ` — ${reason}` : ""}`,
      beforeSnapshot: existingBefore
        ? {
            id: existingBefore.id,
            handle: existingBefore.handle,
            type: existingBefore.type,
            reason: existingBefore.reason,
            addedBy: existingBefore.addedBy,
          }
        : null,
      afterSnapshot: {
        id: record.id,
        handle: record.handle,
        type: record.type,
        reason: record.reason,
        addedBy: record.addedBy,
      },
    });

    return NextResponse.json({
      ok: true,
      item: {
        id: record.id,
        handle: record.handle,
        type: record.type,
        reason: record.reason,
        addedBy: record.addedBy,
        createdAt: record.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error("[Admin Blacklist POST] Error:", error);
    return NextResponse.json({ error: "Failed to add to blacklist" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    let id = searchParams.get("id") || "";

    if (!id) {
      try {
        const body = await request.json();
        id = typeof body?.id === "string" ? body.id.trim() : "";
      } catch {
        // ignore
      }
    }

    if (!id) {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }

    const before = await prisma.blacklistedAccount.findUnique({ where: { id } });
    await prisma.blacklistedAccount.delete({ where: { id } });

    if (before) {
      await recordAdminAudit({
        session,
        entityType: "BLACKLIST",
        entityId: id,
        action: "REMOVE_BLACKLIST",
        summary: `Unblocked @${before.handle} (${before.type})`,
        beforeSnapshot: {
          id: before.id,
          handle: before.handle,
          type: before.type,
          reason: before.reason,
          addedBy: before.addedBy,
        },
        afterSnapshot: null,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Admin Blacklist DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to remove from blacklist" }, { status: 500 });
  }
}
