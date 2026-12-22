import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "The House Of Labels — Luxury Indian Couture",
    short_name: "House Of Labels",
    description:
      "Handcrafted raw silk sarees, pure Chanderi anarkalis, velvet suit sets, and bridal couture by Rimple Bhandari.",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF7F2",
    theme_color: "#12100E",
    icons: [
      {
        src: "/brand/favicon.webp",
        sizes: "192x192",
        type: "image/webp",
      },
    ],
  };
}

