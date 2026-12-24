import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "A Certain Umazing Index",
    short_name: "Umazing Index",
    description:
      "Archive of translated Uma Musume comics, multi-part threads & series from X and Pixiv.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b1622",
    theme_color: "#0b1622",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
