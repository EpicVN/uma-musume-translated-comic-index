import type { MetadataRoute } from "next";

const AI_AND_SCRAPER_BOTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "CCBot",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "Bytespider",
  "Google-Extended",
  "Meta-ExternalAgent",
  "FacebookBot",
  "Amazonbot",
  "PerplexityBot",
  "Applebot-Extended",
  "Diffbot",
  "PetalBot",
  "SemrushBot",
  "AhrefsBot",
  "MJ12bot",
  "DotBot",
];

export default function robots(): MetadataRoute.Robots {
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL || "https://www.uma-index.top"
  ).replace(/\/+$/, "");

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin", "/library"],
      },
      ...AI_AND_SCRAPER_BOTS.map((bot) => ({
        userAgent: bot,
        disallow: "/",
      })),
    ],
    host: siteUrl,
  };
}
