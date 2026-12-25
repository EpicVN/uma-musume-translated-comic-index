import { NextRequest, NextResponse } from "next/server";
import {
  verifyKey,
  InteractionType,
  InteractionResponseType,
} from "discord-interactions";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { revalidateComicCaches } from "@/lib/cache-invalidation";
import { scrapeTweetData } from "@/lib/api-twitter-scraper";
import { scrapePixivMetadata, extractPixivId } from "@/lib/scraper-pixiv";
import { scrapeSinglePost } from "@/lib/scrape-single-api";
import { slugifySeriesTitle } from "@/lib/series-detector";
// import { waitUntil } from "@vercel/functions";

interface DiscordCommandOption {
  name: string;
  type?: number;
  value?: string | number | boolean;
}

// Configure maximum execution duration for background serverless jobs on Vercel
export const maxDuration = 60;

interface RevalidateOptions {
  postId?: string;
  originalPostId?: string;
  artistHandle?: string;
  characterSlugs?: string[];
}

export function revalidateComicUpdates(options: RevalidateOptions) {
  try {
    revalidateComicCaches({
      postIds: [options.postId, options.originalPostId],
      creatorHandles: [options.artistHandle],
    });

    if (options.characterSlugs && options.characterSlugs.length > 0) {
      const uniqueSlugs = new Set(
        options.characterSlugs.map((s) => s?.trim()).filter(Boolean),
      );

      for (const slug of uniqueSlugs) {
        revalidatePath(`/character/${slug}`, "page");
        revalidatePath(`/tag/${slug}`, "page");
      }
    }
  } catch (error) {
    console.error("Failed to revalidate paths:", error);
  }
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w\-\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+/g, "")
    .replace(/\-\-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatFriendlyError(err: unknown): {
  reason: string;
  suggestion: string;
} {
  const message = err instanceof Error ? err.message : String(err);

  if (
    message.includes("tweetId") &&
    (message.includes("Unique constraint") ||
      message.includes("already exists"))
  ) {
    return {
      reason:
        "This Twitter or Pixiv link is already assigned to another comic post.",
      suggestion:
        "Please verify if this post already exists, or click Reject if the reporter submitted the wrong link.",
    };
  }

  if (message.includes("No images found")) {
    return {
      reason: "The provided link does not contain any readable images.",
      suggestion:
        "Check if the link points to a private post, text-only tweet, or incorrect URL.",
    };
  }

  if (message.includes("Blacklist")) {
    return {
      reason:
        "This post involves an artist or keyword currently listed on the blacklist.",
      suggestion: "Execution rejected automatically due to moderation rules.",
    };
  }

  if (message.includes("Pixiv illustration")) {
    return {
      reason: "Failed to fetch artwork from Pixiv (deleted, private, or R-18).",
      suggestion:
        "Ensure the Pixiv illust ID is valid and accessible publicly without login.",
    };
  }

  if (
    message.includes("Missing tweet URL") ||
    message.includes("Missing source URL")
  ) {
    return {
      reason: "No valid Twitter or Pixiv link was provided to process.",
      suggestion:
        "Please reject this report and ask the reporter to include a valid link.",
    };
  }

  if (message.includes("Translated comic record not found")) {
    return {
      reason:
        "Could not find the translated chapter associated with this post.",
      suggestion:
        "The translation record may have been removed or unlinked. You can safely reject this report.",
    };
  }

  if (
    message.includes("Record to update not found") ||
    message.includes("P2025")
  ) {
    return {
      reason: "Target comic post could not be found in the database.",
      suggestion:
        "The post may have been removed or had its ID changed. You can safely reject this report.",
    };
  }

  if (message.includes("scrape") || message.includes("fetch")) {
    return {
      reason: "Failed to fetch media metadata from Twitter/X or Pixiv.",
      suggestion:
        "The target post may be restricted or rate-limited. Please try again later.",
    };
  }

  return {
    reason: "An unexpected technical error occurred while applying changes.",
    suggestion:
      "Please retry in a few moments or contact the administrator if this persists.",
  };
}

export async function GET() {
  return NextResponse.json({
    status: "ok",
    message: "Discord interactions endpoint is active. Only POST is accepted.",
  });
}

export async function POST(req: NextRequest) {
  const signature = req.headers.get("x-signature-ed25519");
  const timestamp = req.headers.get("x-signature-timestamp");
  const rawBody = await req.text();

  const CLIENT_PUBLIC_KEY = process.env.DISCORD_PUBLIC_KEY;

  if (!signature || !timestamp || !CLIENT_PUBLIC_KEY) {
    return NextResponse.json(
      { error: "Missing signature or public key" },
      { status: 401 },
    );
  }

  const isValid = await verifyKey(
    rawBody,
    signature,
    timestamp,
    CLIENT_PUBLIC_KEY,
  );

  if (!isValid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const interaction = JSON.parse(rawBody);

  // 1. Handshake response for Discord PING
  if (interaction.type === InteractionType.PING) {
    return NextResponse.json({ type: InteractionResponseType.PONG });
  }

  // =========================================================================
  // 2. SLASH COMMAND HANDLER (/scrape)
  // =========================================================================
  if (interaction.type === InteractionType.APPLICATION_COMMAND) {
    const commandName = interaction.data?.name;

    if (commandName === "scrape") {
      const options = (interaction.data?.options ||
        []) as DiscordCommandOption[];
      const transUrl = options.find((opt) => opt.name === "url")
        ?.value as string;
      const explicitOrigUrl = options.find((opt) => opt.name === "original_url")
        ?.value as string | undefined;
      const language =
        (options.find((opt) => opt.name === "lang")?.value as string) || "en";

      const callerUser =
        interaction.member?.user?.global_name ||
        interaction.member?.user?.username ||
        interaction.user?.username ||
        "Admin";

      // Acknowledge interaction immediately (< 3 seconds) with a deferred response
      const immediateResponse = NextResponse.json({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      });

      void (async () => {
          const webhookEditUrl = `https://discord.com/api/v10/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`;

          try {
            // Execute comprehensive scraping routine with built-in blacklist and Pixiv/Twitter filters
            const scrapeResult = await scrapeSinglePost({
              inputUrl: transUrl,
              explicitOriginalUrl: explicitOrigUrl,
              targetLanguage: language,
            });

            // Revalidate web paths and character indexes
            revalidateComicUpdates({
              postId: scrapeResult.transTweetId,
              originalPostId: scrapeResult.originalPostId,
              artistHandle: scrapeResult.artistHandle,
            });

            const baseUrl =
              process.env.NEXT_PUBLIC_SITE_URL || "https://www.uma-index.top";
            const comicLink = `${baseUrl}/post/${scrapeResult.originalPostId}?tl=${scrapeResult.transTweetId}`;

            let sourceSummary = `⚠️ *Original post not found (Fallback to Unknown Artist)*`;
            if (scrapeResult.sourceType === "PIXIV") {
              const pixivId = extractPixivId(scrapeResult.sourceUrl);
              sourceSummary = `🎨 [Pixiv #${pixivId}](${scrapeResult.sourceUrl})`;
            } else if (scrapeResult.sourceType === "TWITTER") {
              sourceSummary = `🐦 [Twitter Status](${scrapeResult.sourceUrl})`;
            }

            // Edit deferred response with detailed success embed
            await fetch(webhookEditUrl, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                embeds: [
                  {
                    title: `✅ Comic Scraped Successfully!`,
                    color: 0x3db4f2,
                    fields: [
                      {
                        name: "Artist",
                        value: `**${scrapeResult.artistName}** (\`${scrapeResult.artistHandle}\`)`,
                        inline: true,
                      },
                      {
                        name: "Translator",
                        value: `**${scrapeResult.translatorName}** (\`${scrapeResult.translatorHandle}\`)`,
                        inline: true,
                      },
                      {
                        name: "Original Source",
                        value: sourceSummary,
                        inline: false,
                      },
                      {
                        name: "Media",
                        value: `**${scrapeResult.translatedImagesCount}** translated page(s)`,
                        inline: true,
                      },
                      {
                        name: "Invoked By",
                        value: `\`${callerUser}\``,
                        inline: true,
                      },
                      {
                        name: "View Post",
                        value: `[🔗 Open comic on website](${comicLink})`,
                        inline: false,
                      },
                    ],
                    footer: { text: "Umazing Index • Manual Scraper" },
                    timestamp: new Date().toISOString(),
                  },
                ],
              }),
            });
          } catch (err: unknown) {
            console.error("Manual scrape error:", err);
            const errorMessage =
              err instanceof Error ? err.message : String(err);

            await fetch(webhookEditUrl, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                embeds: [
                  {
                    title: `❌ Failed to Scrape Comic`,
                    color: 0xef4444,
                    description: `\`\`\`${errorMessage}\`\`\``,
                    fields: [
                      { name: "Target URL", value: transUrl },
                      { name: "Invoked By", value: `\`${callerUser}\`` },
                    ],
                    timestamp: new Date().toISOString(),
                  },
                ],
              }),
            });
          }
        })();

      return immediateResponse;
    }
  }

  // =========================================================================
  // 3. MESSAGE COMPONENT HANDLER (Approve / Reject Buttons)
  // =========================================================================
  if (interaction.type === InteractionType.MESSAGE_COMPONENT) {
    const customId = interaction.data?.custom_id as string;
    if (!customId) {
      return NextResponse.json({ error: "Invalid component" }, { status: 400 });
    }

    const [action, reportId] = customId.split(":");
    const modUsername =
      interaction.member?.user?.global_name ||
      interaction.member?.user?.username ||
      interaction.user?.username ||
      "A Moderator";

    // Helper: Tìm ra chính xác ID của OriginalPost dù report.postId là bản gốc hay bản dịch
    const resolveOriginalPostId = async (postId: string) => {
      const direct = await prisma.originalPost.findFirst({
        where: { OR: [{ id: postId }, { tweetId: postId }] },
        select: { id: true },
      });
      if (direct) return direct.id;

      const translated = await prisma.translatedPost.findFirst({
        where: { OR: [{ id: postId }, { tweetId: postId }] },
        select: { originalPostId: true },
      });
      return translated?.originalPostId || null;
    };

    try {
      const report = await prisma.comicReport.findUnique({
        where: { id: reportId },
      });

      if (!report) {
        return NextResponse.json({
          type: InteractionResponseType.UPDATE_MESSAGE,
          data: {
            content: "⚠️ This report no longer exists in the database.",
            embeds: [],
            components: [],
          },
        });
      }

      // -----------------------------------------------------------------
      // ACTION 1: APPROVE
      // -----------------------------------------------------------------
      if (action === "approve") {
        const lock = await prisma.comicReport.updateMany({
          where: {
            id: reportId,
            status: "PENDING",
          },
          data: {
            status: "APPROVED",
            handledBy: modUsername,
          },
        });

        if (lock.count === 0) {
          return NextResponse.json({
            type: InteractionResponseType.UPDATE_MESSAGE,
            data: {
              content: "⚠️ This report is already being processed or has been completed.",
              flags: 64,
            },
          });
        }

        // --- 1.0 HANDLE COMIC_SUBMISSION (Auto-scrape brand new submission) ---
        if (report.type === "COMIC_SUBMISSION") {
          let subData: { url?: string; originalUrl?: string; language?: string } = {};
          try {
            subData = JSON.parse(report.content);
          } catch {
            subData = { url: report.content.trim() };
          }
          if (!subData.url) {
            throw new Error("Missing source URL");
          }

          const scrapeResult = await scrapeSinglePost({
            inputUrl: subData.url,
            explicitOriginalUrl: subData.originalUrl,
            targetLanguage: subData.language || "en",
          });

          revalidateComicUpdates({
            postId: scrapeResult.transTweetId,
            originalPostId: scrapeResult.originalPostId,
            artistHandle: scrapeResult.artistHandle,
          });

          const baseUrl =
            process.env.NEXT_PUBLIC_SITE_URL || "https://www.uma-index.top";
          const comicLink = `${baseUrl}/post/${scrapeResult.originalPostId}?tl=${scrapeResult.transTweetId}`;

          return NextResponse.json({
            type: InteractionResponseType.UPDATE_MESSAGE,
            data: {
              embeds: [
                {
                  title: `✅ Submission #${report.id} APPROVED & SCRAPED`,
                  color: 0x22c55e,
                  fields: [
                    {
                      name: "Artist",
                      value: `**${scrapeResult.artistName}** (\`${scrapeResult.artistHandle}\`)`,
                      inline: true,
                    },
                    {
                      name: "Translator",
                      value: `**${scrapeResult.translatorName}** (\`${scrapeResult.translatorHandle}\`)`,
                      inline: true,
                    },
                    {
                      name: "Approved By",
                      value: `**${modUsername}**`,
                      inline: true,
                    },
                    {
                      name: "Indexed Result",
                      value: `✨ Scraped **${scrapeResult.translatedImagesCount}** page(s) • [Open comic on website](${comicLink})`,
                      inline: false,
                    },
                  ],
                  footer: { text: "Umazing Index • Community Submission" },
                  timestamp: new Date().toISOString(),
                },
              ],
              components: [],
            },
          });
        }

        // Lấy đúng ID gốc ĐỂ THÊM TAG VÀ SỬA LINK
        const targetOriginalPostId = await resolveOriginalPostId(report.postId);

        if (!targetOriginalPostId) {
          await prisma.comicReport.update({
            where: { id: reportId },
            data: { status: "PENDING", handledBy: null },
          });

          return NextResponse.json({
            type: InteractionResponseType.UPDATE_MESSAGE,
            data: {
              content: `⚠️ Could not find any original post associated with ID: \`${report.postId}\``,
              flags: 64,
            },
          });
        }

        let appliedDetails = report.content;

        // --- 1.1 HANDLE ORIGINAL_LINK (PIXIV & TWITTER) ---
        if (report.type === "ORIGINAL_LINK") {
          const pixivId = extractPixivId(report.content);
          const tweetIdMatch = report.content.match(/status\/(\d+)/);

          if (pixivId) {
            const pixivData = await scrapePixivMetadata(report.content);
            if (!pixivData || pixivData.mediaUrls.length === 0) {
              throw new Error("Pixiv illustration metadata not found or has no images.");
            }

            const artistHandle = `@${pixivData.artistAccount}`;
            const creator = await prisma.creator.upsert({
              where: { handle: artistHandle },
              update: { name: pixivData.artistName, profileUrl: pixivData.profileUrl },
              create: { handle: artistHandle, name: pixivData.artistName, profileUrl: pixivData.profileUrl, role: "ARTIST" },
            });

            const pixivUniqueId = `pixiv-${pixivId}`;
            const existingOriginalPost = await prisma.originalPost.findUnique({ where: { tweetId: pixivUniqueId } });

            let finalOriginalPostId = targetOriginalPostId;

            if (existingOriginalPost) {
              finalOriginalPostId = existingOriginalPost.id;

              await prisma.translatedPost.updateMany({
                where: { OR: [{ id: report.postId }, { originalPostId: targetOriginalPostId }] },
                data: { originalPostId: existingOriginalPost.id },
              });

              await prisma.originalPost.update({
                where: { id: existingOriginalPost.id },
                data: {
                  mediaUrls: pixivData.mediaUrls,
                  mediaCount: pixivData.mediaUrls.length,
                  content: pixivData.title || undefined,
                  postedAt: new Date(pixivData.postedAt),
                  artistId: creator.id,
                },
              });

              if (targetOriginalPostId !== existingOriginalPost.id) {
                const remaining = await prisma.translatedPost.count({ where: { originalPostId: targetOriginalPostId } });
                if (remaining === 0) {
                  await prisma.postTag.deleteMany({ where: { postId: targetOriginalPostId } });
                  await prisma.originalPost.delete({ where: { id: targetOriginalPostId } }).catch(() => {});
                }
              }
            } else {
              await prisma.originalPost.update({
                where: { id: targetOriginalPostId },
                data: {
                  tweetId: pixivUniqueId,
                  tweetUrl: `https://www.pixiv.net/artworks/${pixivId}`,
                  content: pixivData.title || "",
                  mediaUrls: pixivData.mediaUrls,
                  mediaCount: pixivData.mediaUrls.length,
                  postedAt: new Date(pixivData.postedAt),
                  artist: { connect: { id: creator.id } },
                },
              });
            }

            revalidateComicUpdates({
              postId: report.postId,
              originalPostId: finalOriginalPostId,
              artistHandle: artistHandle,
            });
            appliedDetails = [
              `🎨 **Pixiv Source Linked:** [Pixiv #${pixivId}](https://www.pixiv.net/artworks/${pixivId})`,
              `Artist: **${pixivData.artistName}** (\`${artistHandle}\`)`,
              `Images: **${pixivData.mediaUrls.length}** page(s)`,
            ].join(" • ");
            
          } else if (tweetIdMatch) {
            const tweetId = tweetIdMatch[1];
            const tweetUrl = `https://x.com/i/status/${tweetId}`;
            const scraped = await scrapeTweetData(tweetUrl);

            let artistId: string | undefined = undefined;
            let artistInfo = "";

            if (scraped?.artistHandle) {
              const cleanHandle = scraped.artistHandle.replace(/^@+/, "").trim();
              const dbArtistHandle = `@${cleanHandle}`;
              const artistName = scraped.artistName || cleanHandle;
              const profileUrl = `https://x.com/${cleanHandle}`;

              const existingCreator = await prisma.creator.findFirst({
                where: {
                  OR: [
                    { handle: { equals: dbArtistHandle, mode: "insensitive" } },
                    { handle: { equals: cleanHandle, mode: "insensitive" } },
                  ],
                },
              });
              const creator = existingCreator
                ? await prisma.creator.update({
                    where: { id: existingCreator.id },
                    data: { name: artistName, profileUrl },
                  })
                : await prisma.creator.create({
                    data: {
                      handle: dbArtistHandle,
                      name: artistName,
                      profileUrl,
                      role: "ARTIST",
                    },
                  });
              artistId = creator.id;
              artistInfo = `Artist: **${artistName}** (\`${dbArtistHandle}\`)`;
            }

            const existingOriginalPost = await prisma.originalPost.findUnique({ where: { tweetId } });
            let finalOriginalPostId = targetOriginalPostId;

            if (existingOriginalPost) {
              finalOriginalPostId = existingOriginalPost.id;
              await prisma.translatedPost.updateMany({
                where: { OR: [{ id: report.postId }, { originalPostId: targetOriginalPostId }] },
                data: { originalPostId: existingOriginalPost.id },
              });

              if (scraped && scraped.mediaUrls.length > 0) {
                await prisma.originalPost.update({
                  where: { id: existingOriginalPost.id },
                  data: {
                    mediaUrls: scraped.mediaUrls,
                    mediaCount: scraped.mediaUrls.length,
                    ...(scraped.text ? { content: scraped.text } : {}),
                    ...(scraped.postedAt ? { postedAt: scraped.postedAt } : {}),
                    ...(artistId ? { artistId } : {}),
                  },
                });
              }

              if (targetOriginalPostId !== existingOriginalPost.id) {
                const remaining = await prisma.translatedPost.count({ where: { originalPostId: targetOriginalPostId } });
                if (remaining === 0) {
                  await prisma.postTag.deleteMany({ where: { postId: targetOriginalPostId } });
                  await prisma.originalPost.delete({ where: { id: targetOriginalPostId } }).catch(() => {});
                }
              }
            } else {
              const updateData: Prisma.OriginalPostUpdateInput = {
                tweetId,
                tweetUrl,
                ...(artistId ? { artist: { connect: { id: artistId } } } : {}),
              };

              if (scraped && scraped.mediaUrls.length > 0) {
                updateData.mediaUrls = scraped.mediaUrls;
                updateData.mediaCount = scraped.mediaUrls.length;
                if (scraped.text) updateData.content = scraped.text;
                if (scraped.postedAt) updateData.postedAt = scraped.postedAt;
              }

              await prisma.originalPost.update({
                where: { id: targetOriginalPostId },
                data: updateData,
              });
            }

            revalidateComicUpdates({
              postId: report.postId,
              originalPostId: finalOriginalPostId,
              artistHandle: scraped?.artistHandle,
            });
            const imgCount = scraped?.mediaUrls.length || 0;
            appliedDetails = [
              existingOriginalPost ? `🔗 Linked to Existing Original Post (\`${finalOriginalPostId}\`)` : `Updated Tweet URL: ${tweetUrl}`,
              artistInfo,
              imgCount > 0 ? `Fetched **${imgCount}** raw image(s)` : "",
            ].filter(Boolean).join(" • ");
            
          } else {
            throw new Error("Invalid link: Must be a Twitter/X or Pixiv artwork URL.");
          }
        }

        // --- 1.2 HANDLE CHARACTER_TAG ---
        else if (report.type === "CHARACTER_TAG") {
          let tagData: { action: string; tags?: string[]; tag?: string; oldTag?: string; newTag?: string; } = { action: "ADD" };

          try {
            tagData = JSON.parse(report.content);
          } catch {
            tagData = { action: "ADD", tag: report.content.trim() };
          }

          const targetTags: string[] = Array.isArray(tagData.tags)
            ? tagData.tags.map((t) => t.trim()).filter(Boolean)
            : tagData.tag ? tagData.tag.split(",").map((t) => t.trim()).filter(Boolean) : [];

          const affectedSlugs: string[] = [];

          if (tagData.action === "ADD" && targetTags.length > 0) {
            const addedNames: string[] = [];
            const removedNames: string[] = [];

            for (const rawName of targetTags) {
              const normalized = rawName.replace(/^(REMOVE::)+/, "REMOVE::").trim();
              if (!normalized) continue;

              if (normalized.startsWith("REMOVE::")) {
                const cleanName = normalized.replace(/^REMOVE::/, "").trim();
                if (!cleanName) continue;
                const slug = slugify(cleanName);
                if (slug) affectedSlugs.push(slug);

                const existing = await prisma.tag.findFirst({
                  where: {
                    OR: [
                      { name: { equals: cleanName, mode: "insensitive" } },
                      ...(slug ? [{ slug }] : []),
                    ],
                  },
                });
                if (existing) {
                  await prisma.postTag.deleteMany({
                    where: { postId: targetOriginalPostId, tagId: existing.id },
                  });
                }
                removedNames.push(cleanName);
              } else {
                const slug = slugify(normalized) || `tag-${Date.now()}`;
                affectedSlugs.push(slug);

                const existing = await prisma.tag.findFirst({
                  where: {
                    OR: [
                      { name: { equals: normalized, mode: "insensitive" } },
                      { slug },
                    ],
                  },
                });

                const tag =
                  existing ||
                  (await prisma.tag.create({
                    data: { name: normalized, slug, category: "CHARACTER" },
                  }));

                await prisma.postTag.upsert({
                  where: {
                    postId_tagId: { postId: targetOriginalPostId, tagId: tag.id },
                  },
                  update: { isManual: true },
                  create: {
                    postId: targetOriginalPostId,
                    tagId: tag.id,
                    isManual: true,
                  },
                });
                addedNames.push(tag.name);
              }
            }

            const parts: string[] = [];
            if (addedNames.length > 0) {
              parts.push(`➕ Added: ${addedNames.map((t) => `**${t}**`).join(", ")}`);
            }
            if (removedNames.length > 0) {
              parts.push(`❌ Removed: ${removedNames.map((t) => `**${t}**`).join(", ")}`);
            }
            appliedDetails = parts.join(" • ") || "Updated tags";
            
          } else if (tagData.action === "REMOVE" && targetTags.length > 0) {
            const cleanedRemoved: string[] = [];
            for (const rawName of targetTags) {
              const tagName = rawName.replace(/^(REMOVE::)+/, "").trim();
              if (!tagName) continue;
              const slug = slugify(tagName);
              if (slug) affectedSlugs.push(slug);

              const tag = await prisma.tag.findFirst({
                where: {
                  OR: [
                    { name: { equals: tagName, mode: "insensitive" } },
                    ...(slug ? [{ slug }] : []),
                  ],
                },
              });

              if (tag) {
                await prisma.postTag.deleteMany({
                  where: { postId: targetOriginalPostId, tagId: tag.id },
                });
              }
              cleanedRemoved.push(tagName);
            }
            appliedDetails = `❌ Removed Tag(s): ${cleanedRemoved.map((t) => `**${t}**`).join(", ")}`;
            
          } else if (tagData.action === "REPLACE" && tagData.oldTag && tagData.newTag) {
            if (tagData.oldTag) affectedSlugs.push(slugify(tagData.oldTag));
            if (tagData.newTag) affectedSlugs.push(slugify(tagData.newTag));

            const oldTag = await prisma.tag.findUnique({ where: { name: tagData.oldTag } });

            if (oldTag) {
              await prisma.postTag.deleteMany({
                where: { postId: targetOriginalPostId, tagId: oldTag.id },
              });
            }

            const newSlug = slugify(tagData.newTag) || `tag-${Date.now()}`;
            const newTag = await prisma.tag.upsert({
              where: { name: tagData.newTag },
              update: {},
              create: { name: tagData.newTag, slug: newSlug, category: "CHARACTER" },
            });

            await prisma.postTag.upsert({
              where: {
                postId_tagId: { postId: targetOriginalPostId, tagId: newTag.id },
              },
              update: { isManual: true },
              create: { postId: targetOriginalPostId, tagId: newTag.id, isManual: true },
            });
            appliedDetails = `🔄 Replaced: **${tagData.oldTag}** ➔ **${tagData.newTag}**`;
          }
          revalidateComicUpdates({
            postId: report.postId,
            originalPostId: targetOriginalPostId,
            characterSlugs: affectedSlugs,
          });
        }

        // --- 1.3 HANDLE BROKEN_MEDIA ---
        else if (report.type === "BROKEN_MEDIA") {
          let mediaData: { target?: "ORIGINAL" | "TRANSLATED"; tweetUrl?: string; note?: string; } = {};

          try {
            mediaData = JSON.parse(report.content);
          } catch {
            mediaData = { target: "TRANSLATED", tweetUrl: report.content.trim() };
          }

          if (!mediaData.tweetUrl) throw new Error("Missing source URL to scrape images.");

          let mediaUrls: string[] = [];
          let textContent: string | undefined = undefined;
          const pixivId = extractPixivId(mediaData.tweetUrl);

          if (pixivId) {
            const pixivScraped = await scrapePixivMetadata(mediaData.tweetUrl);
            if (!pixivScraped || pixivScraped.mediaUrls.length === 0) throw new Error("No images found in the provided Pixiv artwork.");
            mediaUrls = pixivScraped.mediaUrls;
            textContent = pixivScraped.title;
          } else {
            const scraped = await scrapeTweetData(mediaData.tweetUrl);
            if (!scraped || scraped.mediaUrls.length === 0) throw new Error("No images found in the provided Twitter post.");
            mediaUrls = scraped.mediaUrls;
            textContent = scraped.text;
          }

          if (mediaData.target === "ORIGINAL") {
            await prisma.originalPost.update({
              where: { id: targetOriginalPostId },
              data: { mediaUrls, mediaCount: mediaUrls.length, ...(textContent ? { content: textContent } : {}) },
            });
            appliedDetails = `🖼️ **Restored Raw Images:** Replaced with **${mediaUrls.length}** image(s) from [Source](${mediaData.tweetUrl})`;
          } else {
            const translatedPost = await prisma.translatedPost.findFirst({
              where: { OR: [{ id: report.postId }, { originalPostId: targetOriginalPostId }] },
            });
            if (!translatedPost) throw new Error("Translated comic record not found.");

            await prisma.translatedPost.update({
              where: { id: translatedPost.id },
              data: { mediaUrls },
            });
            appliedDetails = `🌐 **Restored Translated Images:** Replaced with **${mediaUrls.length}** image(s) from [Source](${mediaData.tweetUrl})`;
          }
          revalidateComicUpdates({
            postId: report.postId,
            originalPostId: targetOriginalPostId,
          });
        }

        // --- 1.4 HANDLE SERIES_SUGGESTION ---
        else if (report.type === "SERIES_SUGGESTION") {
          let payload: {
            title?: string;
            order?: number;
            relatedUrl?: string;
          } = {};
          try {
            payload = JSON.parse(report.content);
          } catch {
            payload = { title: report.content.trim() };
          }

          const origPost = await prisma.originalPost.findUnique({
            where: { id: targetOriginalPostId },
            include: {
              translations: {
                where: { parentPostId: null },
                take: 1,
                select: { mediaUrls: true },
              },
            },
          });
          if (!origPost) throw new Error("Target comic post could not be found in the database.");

          let targetSeries = null;

          // Try resolving from relatedUrl (/series/<slug> or /post/<id> or status/<tweetId>)
          if (payload.relatedUrl) {
            const seriesSlugMatch = payload.relatedUrl.match(/\/series\/([^/?#]+)/i);
            const postMatch =
              payload.relatedUrl.match(/\/post\/([^/?#]+)/i) ||
              payload.relatedUrl.match(/\/status\/(\d+)/i);

            if (seriesSlugMatch) {
              targetSeries = await prisma.series.findUnique({
                where: { slug: decodeURIComponent(seriesSlugMatch[1]) },
              });
            } else if (postMatch) {
              const refId = postMatch[1];
              const refOrig = await prisma.originalPost.findFirst({
                where: {
                  OR: [
                    { id: refId },
                    { tweetId: refId },
                    { translations: { some: { OR: [{ id: refId }, { tweetId: refId }] } } },
                  ],
                },
                include: { series: true },
              });
              if (refOrig?.series) {
                targetSeries = refOrig.series;
              }
            }
          }

          if (!targetSeries && payload.title) {
            targetSeries = await prisma.series.findFirst({
              where: {
                artistId: origPost.artistId,
                title: { equals: payload.title.trim(), mode: "insensitive" },
              },
            });

            if (!targetSeries) {
              const cleanTitle = payload.title.trim();
              const slug = slugifySeriesTitle(
                cleanTitle,
                origPost.id.slice(-5),
              );
              targetSeries = await prisma.series.create({
                data: {
                  title: cleanTitle,
                  slug,
                  artistId: origPost.artistId,
                  coverUrl:
                    origPost.translations[0]?.mediaUrls?.[0] ||
                    origPost.mediaUrls?.[0] ||
                    null,
                  isVerified: true,
                  status: "ONGOING",
                },
              });
            } else if (!targetSeries.isVerified) {
              targetSeries = await prisma.series.update({
                where: { id: targetSeries.id },
                data: { isVerified: true },
              });
            }
          }

          if (!targetSeries) {
            throw new Error("Missing series title or valid existing series reference.");
          }

          const existingMax = await prisma.originalPost.aggregate({
            where: { seriesId: targetSeries.id },
            _max: { seriesOrder: true },
          });
          const finalOrder =
            payload.order ?? (existingMax._max.seriesOrder || 0) + 1;

          await prisma.originalPost.update({
            where: { id: targetOriginalPostId },
            data: {
              seriesId: targetSeries.id,
              seriesOrder: finalOrder,
              chapterLabel: `Ch. ${finalOrder}`,
            },
          });

          revalidateComicCaches({
            postIds: [report.postId, targetOriginalPostId],
            seriesSlugs: [targetSeries.slug],
          });

          appliedDetails = `📚 **Assigned to Verified Series:** **${targetSeries.title}** (\`Ch. ${finalOrder}\`)`;
        }

        // --- 1.5 HANDLE MERGE_THREAD ---
        else if (report.type === "MERGE_THREAD") {
          let payload: { rootUrl?: string; partNumber?: number } = {};
          try {
            payload = JSON.parse(report.content);
          } catch {
            payload = { rootUrl: report.content.trim(), partNumber: 2 };
          }

          if (!payload.rootUrl) {
            throw new Error("Missing source URL");
          }

          const refToken =
            payload.rootUrl.match(/\/status\/(\d+)/i)?.[1] ||
            payload.rootUrl.match(/\/post\/([^/?#]+)/i)?.[1] ||
            payload.rootUrl.trim();

          const rootTrans = await prisma.translatedPost.findFirst({
            where: {
              OR: [
                { id: refToken },
                { tweetId: refToken },
                { originalPostId: refToken },
              ],
            },
            orderBy: [{ parentPostId: "asc" }, { postedAt: "asc" }],
          });

          if (!rootTrans) {
            throw new Error("Translated comic record not found");
          }

          const finalRootId = rootTrans.parentPostId || rootTrans.id;
          const childTrans = await prisma.translatedPost.findFirst({
            where: {
              OR: [
                { id: report.postId },
                { tweetId: report.postId },
                { originalPostId: targetOriginalPostId },
              ],
            },
          });

          if (!childTrans || childTrans.id === finalRootId) {
            throw new Error("Translated comic record not found");
          }

          const assignedPart = payload.partNumber || 2;
          await prisma.translatedPost.update({
            where: { id: finalRootId },
            data: { partNumber: 1, parentPostId: null },
          });
          await prisma.translatedPost.update({
            where: { id: childTrans.id },
            data: {
              parentPostId: finalRootId,
              partNumber: assignedPart,
            },
          });

          revalidateComicCaches({
            postIds: [report.postId, targetOriginalPostId, finalRootId],
          });
          appliedDetails = `🧵 **Merged Multi-Part Thread:** Attached \`${childTrans.tweetId}\` as **Part ${assignedPart}** under root \`${rootTrans.tweetId}\``;
        }

        // --- 1.6 HANDLE IRRELEVANT_CONTENT ---
        else if (report.type === "IRRELEVANT_CONTENT") {
          await prisma.postTag.deleteMany({ where: { postId: targetOriginalPostId } });
          await prisma.translatedPost.deleteMany({ where: { originalPostId: targetOriginalPostId } });
          await prisma.originalPost.delete({ where: { id: targetOriginalPostId } }).catch(() => {});
          revalidateComicUpdates({
            postId: report.postId,
            originalPostId: targetOriginalPostId,
          });
          appliedDetails = `🗑️ **Content Deleted:** The post and all its translations/tags have been permanently removed.`;
        }

        // UPDATE MESSAGE THÀNH CÔNG GỬI LÊN DISCORD (Không dùng fetch patch nữa)
        return NextResponse.json({
          type: InteractionResponseType.UPDATE_MESSAGE,
          data: {
            embeds: [
              {
                title: `✅ Report #${report.id} APPROVED`,
                color: 0x22c55e,
                fields: [
                  { name: "Original Post ID", value: `\`${targetOriginalPostId}\``, inline: true },
                  { name: "Type", value: `\`${report.type}\``, inline: true },
                  { name: "Approved By", value: `**${modUsername}**`, inline: true },
                  { name: "Applied Action", value: appliedDetails },
                ],
                footer: { text: "Umazing Index • Status Updated" },
                timestamp: new Date().toISOString(),
              },
            ],
            components: [],
          },
        });
      }

      // -----------------------------------------------------------------
      // ACTION 2: REJECT
      // -----------------------------------------------------------------
      else if (action === "reject") {
        const lock = await prisma.comicReport.updateMany({
          where: { id: reportId, status: "PENDING" },
          data: { status: "REJECTED", handledBy: modUsername },
        });

        if (lock.count === 0) {
          return NextResponse.json({
            type: InteractionResponseType.UPDATE_MESSAGE,
            data: { content: "⚠️ This report has already been processed.", flags: 64 },
          });
        }

        return NextResponse.json({
          type: InteractionResponseType.UPDATE_MESSAGE,
          data: {
            embeds: [
              {
                title: `❌ Report #${report.id} REJECTED`,
                color: 0xef4444,
                fields: [
                  { name: "Report ID", value: `\`${report.id}\``, inline: true },
                  { name: "Type", value: `\`${report.type}\``, inline: true },
                  { name: "Rejected By", value: `**${modUsername}**`, inline: true },
                  { name: "Submitted Content", value: report.content || "*(Empty)*" },
                ],
                footer: { text: "Umazing Index • Dismissed" },
                timestamp: new Date().toISOString(),
              },
            ],
            components: [],
          },
        });
      }
    } catch (err) {
      console.error("Action error:", err);

      await prisma.comicReport.update({
        where: { id: reportId },
        data: { status: "PENDING", handledBy: null },
      }).catch(() => {});

      const { reason, suggestion } = formatFriendlyError(err);

      return NextResponse.json({
        type: InteractionResponseType.UPDATE_MESSAGE,
        data: {
          embeds: [
            {
              title: `⚠️ Action Failed: Report #${reportId}`,
              color: 0xf59e0b,
              fields: [
                { name: "📌 Reason", value: reason, inline: false },
                { name: "💡 Suggestion", value: suggestion, inline: false },
                { name: "Attempted By", value: `**${modUsername}**`, inline: true },
              ],
              footer: { text: "Umazing Index • Action aborted, report restored to PENDING" },
              timestamp: new Date().toISOString(),
            },
          ],
          components: [],
        },
      });
    }
  }

  return NextResponse.json({ error: "Unhandled interaction" }, { status: 400 });
}
