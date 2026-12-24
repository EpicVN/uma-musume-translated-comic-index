import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { recordAdminAudit } from "@/lib/admin-audit";
import {
  getLiveSiteSettings,
  saveSiteSettings,
  type SiteThemeId,
  type SnowIntensity,
} from "@/lib/site-settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "owner") {
    return NextResponse.json(
      { error: "Owner access is required to manage site settings." },
      { status: 403 },
    );
  }

  const settings = await getLiveSiteSettings();
  return NextResponse.json({ settings });
}

export async function PATCH(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "owner") {
    return NextResponse.json(
      { error: "Owner access is required to update site settings." },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const patch: {
      theme?: SiteThemeId;
      snowIntensity?: SnowIntensity;
      festiveBannerEnabled?: boolean;
      festiveBannerTitle?: string;
      festiveBannerSubtitle?: string;
      maintenanceEnabled?: boolean;
      maintenanceTitle?: string;
      maintenanceMessage?: string;
    } = {};

    if (body.theme === "default" || body.theme === "christmas") {
      patch.theme = body.theme;
    }
    if (
      body.snowIntensity === "off" ||
      body.snowIntensity === "gentle" ||
      body.snowIntensity === "festive"
    ) {
      patch.snowIntensity = body.snowIntensity;
    }
    if (typeof body.festiveBannerEnabled === "boolean") {
      patch.festiveBannerEnabled = body.festiveBannerEnabled;
    }
    if (typeof body.festiveBannerTitle === "string") {
      patch.festiveBannerTitle = body.festiveBannerTitle;
    }
    if (typeof body.festiveBannerSubtitle === "string") {
      patch.festiveBannerSubtitle = body.festiveBannerSubtitle;
    }
    if (typeof body.maintenanceEnabled === "boolean") {
      patch.maintenanceEnabled = body.maintenanceEnabled;
    }
    if (typeof body.maintenanceTitle === "string") {
      patch.maintenanceTitle = body.maintenanceTitle;
    }
    if (typeof body.maintenanceMessage === "string") {
      patch.maintenanceMessage = body.maintenanceMessage;
    }

    const { before, after } = await saveSiteSettings(patch, session.actorName);

    const themeLabel =
      after.theme === "christmas" ? "Christmas Winter" : "Classic (Original)";
    const summaryParts = [`Theme: ${themeLabel}`];
    if (after.theme === "christmas") {
      summaryParts.push(`Snow: ${after.snowIntensity}`);
    }
    if (after.maintenanceEnabled !== before.maintenanceEnabled) {
      summaryParts.push(
        `Maintenance: ${after.maintenanceEnabled ? "ON" : "OFF"}`,
      );
    }

    await recordAdminAudit({
      session,
      entityType: "SETTINGS",
      entityId: "appearance",
      action: "UPDATE_SITE_SETTINGS",
      summary: `Updated site settings (${summaryParts.join(" · ")})`,
      beforeSnapshot: before,
      afterSnapshot: after,
    });

    return NextResponse.json({
      ok: true,
      settings: after,
    });
  } catch (err) {
    console.error("[Admin Settings API] PATCH failed:", err);
    return NextResponse.json(
      { error: "Failed to save site settings." },
      { status: 500 },
    );
  }
}
