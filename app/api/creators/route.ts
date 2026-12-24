import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";

const getCachedArtists = unstable_cache(
  async () => {
    return prisma.creator.findMany({
      where: { originalPosts: { some: {} } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, handle: true },
    });
  },
  ["creators-dropdown-artists-v1"],
  { revalidate: 300, tags: ["filter-options"] },
);

const getCachedTranslators = unstable_cache(
  async () => {
    return prisma.creator.findMany({
      where: { translatedPosts: { some: {} } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, handle: true },
    });
  },
  ["creators-dropdown-translators-v1"],
  { revalidate: 300, tags: ["filter-options"] },
);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const role = searchParams.get("role") === "translator" ? "translator" : "artist";

  const items =
    role === "translator"
      ? await getCachedTranslators()
      : await getCachedArtists();

  return NextResponse.json(
    { items },
    {
      headers: {
        "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
      },
    },
  );
}
