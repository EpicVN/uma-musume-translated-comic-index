import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
    formats: ["image/avif", "image/webp"],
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
    ],
  },
  compress: true,
  async headers() {
    return [
      {
        source: "/",
        headers: [
          {
            key: "Cache-Control",
            value: "public, s-maxage=60, stale-while-revalidate=300",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
