import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
    formats: ["image/avif", "image/webp"],
    localPatterns: [
      {
        pathname: "/api/proxy/pixiv",
      },
      {
        pathname: "/**",
        search: "",
      },
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "pbs.twimg.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "abs.twimg.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "full-moon-cafe.up.railway.app",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "mangadex.org",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "i.pixiv.cat",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "images.microcms-assets.io",
        pathname: "/**",
      },
    ],
  },
  compress: true,
  async headers() {
    const edgeCacheHeader = [
      {
        key: "Cache-Control",
        value:
          "public, max-age=0, must-revalidate, s-maxage=60, stale-while-revalidate=300",
      },
    ];

    return [
      {
        source: "/",
        headers: edgeCacheHeader,
      },
      {
        source: "/series",
        headers: edgeCacheHeader,
      },
      {
        source: "/series/:slug",
        headers: edgeCacheHeader,
      },
      {
        source: "/creator/:handle",
        headers: edgeCacheHeader,
      },
      {
        source: "/characters",
        headers: [
          {
            key: "Cache-Control",
            value:
              "public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=600",
          },
        ],
      },
      {
        source: "/post/:id",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-cache, no-store, max-age=0, must-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
