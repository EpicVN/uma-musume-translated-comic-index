import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type SiteThemeId = "default" | "christmas";
export type SnowIntensity = "off" | "gentle" | "festive";

export interface SiteSettings {
  theme: SiteThemeId;
  snowIntensity: SnowIntensity;
  festiveBannerEnabled: boolean;
  festiveBannerTitle: string;
  festiveBannerSubtitle: string;
  maintenanceEnabled: boolean;
  maintenanceTitle: string;
  maintenanceMessage: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

export const SITE_SETTINGS_KEY = "appearance";
export const SITE_SETTINGS_TAG = "site-settings";

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  theme: "default",
  snowIntensity: "gentle",
  festiveBannerEnabled: true,
  festiveBannerTitle: "Merry Christmas, Trainers!",
  festiveBannerSubtitle:
    "Grab a warm drink and enjoy cozy translated Uma Musume comics this winter season.",
  maintenanceEnabled: false,
  maintenanceTitle: "Archives Taking a Quick Nap!",
  maintenanceMessage:
    "Some older comics are undergoing routine maintenance. New comics remain available.",
  updatedBy: null,
  updatedAt: null,
};

function sanitizeTheme(val: unknown): SiteThemeId {
  return val === "christmas" ? "christmas" : "default";
}

function sanitizeSnowIntensity(val: unknown): SnowIntensity {
  if (val === "off" || val === "festive" || val === "gentle") return val;
  return "gentle";
}

function sanitizeText(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== "string") return fallback;
  const cleaned = val.replace(/[\r\n]+/g, " ").trim().slice(0, maxLen);
  return cleaned || fallback;
}

export function normalizeSiteSettings(
  raw: unknown,
  meta?: { updatedBy?: string | null; updatedAt?: Date | string | null },
): SiteSettings {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  return {
    theme: sanitizeTheme(obj.theme),
    snowIntensity: sanitizeSnowIntensity(obj.snowIntensity),
    festiveBannerEnabled:
      typeof obj.festiveBannerEnabled === "boolean"
        ? obj.festiveBannerEnabled
        : DEFAULT_SITE_SETTINGS.festiveBannerEnabled,
    festiveBannerTitle: sanitizeText(
      obj.festiveBannerTitle,
      DEFAULT_SITE_SETTINGS.festiveBannerTitle,
      90,
    ),
    festiveBannerSubtitle: sanitizeText(
      obj.festiveBannerSubtitle,
      DEFAULT_SITE_SETTINGS.festiveBannerSubtitle,
      200,
    ),
    maintenanceEnabled:
      typeof obj.maintenanceEnabled === "boolean"
        ? obj.maintenanceEnabled
        : DEFAULT_SITE_SETTINGS.maintenanceEnabled,
    maintenanceTitle: sanitizeText(
      obj.maintenanceTitle,
      DEFAULT_SITE_SETTINGS.maintenanceTitle,
      90,
    ),
    maintenanceMessage: sanitizeText(
      obj.maintenanceMessage,
      DEFAULT_SITE_SETTINGS.maintenanceMessage,
      240,
    ),
    updatedBy: meta?.updatedBy ?? null,
    updatedAt: meta?.updatedAt
      ? new Date(meta.updatedAt).toISOString()
      : null,
  };
}

export async function getLiveSiteSettings(): Promise<SiteSettings> {
  try {
    const row = await prisma.siteSetting.findUnique({
      where: { key: SITE_SETTINGS_KEY },
    });
    if (!row) return { ...DEFAULT_SITE_SETTINGS };
    return normalizeSiteSettings(row.value, {
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    });
  } catch (err) {
    console.error("[SiteSettings] Failed to read site settings:", err);
    return { ...DEFAULT_SITE_SETTINGS };
  }
}

export const getSiteSettings = unstable_cache(
  async (): Promise<SiteSettings> => getLiveSiteSettings(),
  ["site-settings-appearance-v1"],
  { revalidate: 300, tags: [SITE_SETTINGS_TAG] },
);

export async function saveSiteSettings(
  patch: Partial<Omit<SiteSettings, "updatedBy" | "updatedAt">>,
  actorName: string,
): Promise<{ before: SiteSettings; after: SiteSettings }> {
  const before = await getLiveSiteSettings();
  const merged = normalizeSiteSettings({
    ...before,
    ...patch,
  });

  const payload = {
    theme: merged.theme,
    snowIntensity: merged.snowIntensity,
    festiveBannerEnabled: merged.festiveBannerEnabled,
    festiveBannerTitle: merged.festiveBannerTitle,
    festiveBannerSubtitle: merged.festiveBannerSubtitle,
    maintenanceEnabled: merged.maintenanceEnabled,
    maintenanceTitle: merged.maintenanceTitle,
    maintenanceMessage: merged.maintenanceMessage,
  };

  const saved = await prisma.siteSetting.upsert({
    where: { key: SITE_SETTINGS_KEY },
    update: {
      value: payload as Prisma.InputJsonValue,
      updatedBy: actorName,
    },
    create: {
      key: SITE_SETTINGS_KEY,
      value: payload as Prisma.InputJsonValue,
      updatedBy: actorName,
    },
  });

  const after = normalizeSiteSettings(saved.value, {
    updatedBy: saved.updatedBy,
    updatedAt: saved.updatedAt,
  });

  // Immediately expire cached settings across all routes
  revalidateTag(SITE_SETTINGS_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  revalidatePath("/", "page");
  revalidatePath("/series", "page");
  revalidatePath("/characters", "page");
  revalidatePath("/library", "page");

  return { before, after };
}
