import type { Metadata } from "next";
import Header from "@/components/Header";
import AdminLoginForm from "@/components/admin/AdminLoginForm";
import AdminDashboard from "@/components/admin/AdminDashboard";
import type { AdminTagOption } from "@/components/admin/types";
import {
  getAdminSession,
  hasConfiguredAdminSecret,
  hasSeparateOwnerSecret,
} from "@/lib/admin-auth";
import { getCharacterColor } from "@/lib/character-colors";
import { prisma } from "@/lib/prisma";
import charactersConfig from "@/config/characters.json";
import characterVisualsConfig from "@/config/character-visuals.json";
import themesConfig from "@/config/themes.json";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Moderation Studio | A Certain Umazing Index",
  robots: { index: false, follow: false },
};

interface CharacterConfigEntry {
  slug: string;
  name: string;
  jp?: string;
  aliases?: string[];
}

interface CharacterVisualEntry {
  thumbImg?: string;
  colorMain?: string;
  colorSub?: string;
}

interface ThemeConfigEntry {
  slug: string;
  name: string;
  jp?: string;
  category: "THEME" | "EVENT";
  emoji?: string;
  colorCode: string;
}

const VISUALS = characterVisualsConfig as Record<string, CharacterVisualEntry>;
const THEME_CONFIG_BY_SLUG = new Map(
  (themesConfig as ThemeConfigEntry[]).map((t) => [t.slug, t]),
);

export default async function AdminPage() {
  const session = await getAdminSession();
  const isSecretConfigured = hasConfiguredAdminSecret();
  const separateOwnerSecret = hasSeparateOwnerSecret();

  let tagOptions: AdminTagOption[] = [];

  if (session) {
    const dbTags = await prisma.tag.findMany({
      orderBy: { name: "asc" },
      select: { slug: true, name: true, jpName: true, category: true, colorCode: true },
    });

    const merged = new Map<string, AdminTagOption>();

    for (const cfg of charactersConfig as CharacterConfigEntry[]) {
      const vis = VISUALS[cfg.slug];
      merged.set(cfg.slug, {
        slug: cfg.slug,
        name: cfg.name,
        jpName: cfg.jp || null,
        aliases: cfg.aliases || [],
        colorCode: vis?.colorMain || getCharacterColor(cfg.slug, null),
        thumbImg: vis?.thumbImg || null,
        category: "CHARACTER",
      });
    }

    for (const th of themesConfig as ThemeConfigEntry[]) {
      merged.set(th.slug, {
        slug: th.slug,
        name: th.name,
        jpName: th.jp || null,
        aliases: [],
        colorCode: th.colorCode,
        thumbImg: null,
        category: th.category,
        emoji: th.emoji || null,
      });
    }

    for (const t of dbTags) {
      const existing = merged.get(t.slug);
      const vis = VISUALS[t.slug];
      const th = THEME_CONFIG_BY_SLUG.get(t.slug);
      merged.set(t.slug, {
        slug: t.slug,
        name: t.name,
        jpName: t.jpName || existing?.jpName || null,
        aliases: existing?.aliases || [],
        colorCode:
          th?.colorCode ||
          vis?.colorMain ||
          getCharacterColor(t.slug, t.colorCode),
        thumbImg: vis?.thumbImg || existing?.thumbImg || null,
        category: t.category,
        emoji: th?.emoji || existing?.emoji || null,
      });
    }

    tagOptions = Array.from(merged.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  return (
    <main className="min-h-screen bg-[#0b1622] text-[#e2e8f0] px-4 sm:px-6 lg:px-8 py-5 sm:py-8">
      <div className="max-w-7xl mx-auto">
        <Header activeNav="admin" />
        {session ? (
          <AdminDashboard
            tagOptions={tagOptions}
            role={session.role}
            actorName={session.actorName}
            hasSeparateOwnerSecret={separateOwnerSecret}
          />
        ) : (
          <AdminLoginForm isSecretConfigured={isSecretConfigured} />
        )}
      </div>
    </main>
  );
}
