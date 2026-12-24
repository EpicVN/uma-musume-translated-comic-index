import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function extractTwitterInfo(url: string): { handle: string | null; tweetId: string } | null {
  const match = url.match(
    /https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]+)\/status\/(\d{10,25})/i,
  );
  if (!match) return null;
  const rawHandle = match[1];
  const handle = rawHandle.toLowerCase() === "i" ? null : rawHandle;
  return { handle, tweetId: match[2] };
}

function isValidOriginalUrl(url: string): boolean {
  const isTwitter = /(?:twitter\.com|x\.com)\/[a-zA-Z0-9_]+\/status\/\d+/i.test(url);
  const isPixiv =
    /pixiv\.net\/(?:en\/)?(?:artworks\/\d+|member_illust\.php\?[^\s]*illust_id=\d+|i\/\d+)/i.test(
      url,
    );
  return isTwitter || isPixiv;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // 1. Honeypot spam protection
    if (body?.honeypot) {
      return NextResponse.json({ success: true });
    }

    const url = typeof body?.url === "string" ? body.url.trim() : "";
    const originalUrl =
      typeof body?.originalUrl === "string" ? body.originalUrl.trim() : "";
    const language = "en";
    const note =
      typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "";

    const twInfo = extractTwitterInfo(url);
    if (!twInfo) {
      return NextResponse.json(
        { error: "Please enter a valid X / Twitter post URL (e.g. https://x.com/user/status/123...)." },
        { status: 400 },
      );
    }

    if (originalUrl && !isValidOriginalUrl(originalUrl)) {
      return NextResponse.json(
        { error: "Original source URL must be a valid X / Twitter or Pixiv artwork link." },
        { status: 400 },
      );
    }

    // 2. Check if already indexed in archive
    const existingPost = await prisma.translatedPost.findUnique({
      where: { tweetId: twInfo.tweetId },
      select: { id: true, tweetId: true, originalPostId: true },
    });

    if (existingPost) {
      return NextResponse.json({
        success: true,
        alreadyExists: true,
        comicPath: `/post/${existingPost.originalPostId}?tl=${existingPost.tweetId}`,
      });
    }

    // 3. Check if already queued in pending submissions
    const existingPending = await prisma.comicReport.findFirst({
      where: {
        postId: twInfo.tweetId,
        type: "COMIC_SUBMISSION",
        status: "PENDING",
      },
      select: { id: true },
    });

    if (existingPending) {
      return NextResponse.json({
        success: true,
        alreadyQueued: true,
        reportId: existingPending.id,
      });
    }

    // 4. Check blacklist upfront
    if (twInfo.handle) {
      const cleanHandle = twInfo.handle.toLowerCase();
      const blocked = await prisma.blacklistedAccount.findFirst({
        where: {
          handle: { in: [cleanHandle, `@${cleanHandle}`], mode: "insensitive" },
          type: { in: ["TRANSLATOR", "ALL"] },
        },
        select: { id: true },
      });
      if (blocked) {
        return NextResponse.json(
          { error: "This account is currently excluded by moderation rules." },
          { status: 400 },
        );
      }
    }

    // 5. Rate Limit (shared 10 submissions/reports per 10 mins per IP)
    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";

    if (process.env.DISABLE_RATE_LIMIT !== "true") {
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
      const count = await prisma.comicReport.count({
        where: { ipAddress, createdAt: { gte: tenMinutesAgo } },
      });
      if (count >= 10) {
        return NextResponse.json(
          { error: "You can submit up to 10 suggestions every 10 minutes. Please wait a bit!" },
          { status: 429 },
        );
      }
    }

    // 6. Queue submission in ComicReport
    const payload = {
      url,
      ...(originalUrl ? { originalUrl } : {}),
      language,
      ...(note ? { note } : {}),
    };

    const report = await prisma.comicReport.create({
      data: {
        postId: twInfo.tweetId,
        type: "COMIC_SUBMISSION",
        content: JSON.stringify(payload),
        ipAddress,
        status: "PENDING",
      },
    });

    // 7. Notify Discord channel with Approve & Scrape / Reject buttons
    const channelId = process.env.DISCORD_CHANNEL_ID;
    const botToken = process.env.DISCORD_BOT_TOKEN;
    const webhookUrl = process.env.DISCORD_WEBHOOK_URL;

    if ((channelId && botToken) || webhookUrl) {
      const lines = [
        `🐦 **Translated Post:** ${url}`,
        ...(originalUrl ? [`🎨 **Original Source:** ${originalUrl}`] : []),
        `🌐 **Language:** \`${language.toUpperCase()}\``,
        ...(note ? [`📝 **Note:** ${note}`] : []),
      ];

      const discordPayload = {
        embeds: [
          {
            title: "✨ New Community Comic Submission",
            color: 0x3db4f2,
            fields: [
              { name: "Action / Type", value: "`Comic Submission`", inline: true },
              { name: "Report ID", value: `\`${report.id}\``, inline: true },
              { name: "Submitted Details", value: lines.join("\n"), inline: false },
            ],
            footer: { text: "Umazing Index • Click Approve to auto-scrape" },
            timestamp: new Date().toISOString(),
          },
        ],
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 3,
                label: "Approve & Scrape",
                custom_id: `approve:${report.id}`,
              },
              {
                type: 2,
                style: 4,
                label: "Reject",
                custom_id: `reject:${report.id}`,
              },
            ],
          },
        ],
      };

      if (channelId && botToken) {
        await fetch(
          `https://discord.com/api/v10/channels/${channelId}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bot ${botToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(discordPayload),
          },
        ).catch(() => {});
      } else if (webhookUrl) {
        await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(discordPayload),
        }).catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      reportId: report.id,
    });
  } catch (error) {
    console.error("[Community Submission API] Error:", error);
    return NextResponse.json(
      { error: "Failed to submit comic. Please try again later." },
      { status: 500 },
    );
  }
}
