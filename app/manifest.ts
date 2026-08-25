import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HARUWA — 하루와",
    short_name: "HARUWA",
    description: "두 부모가 함께 쓰는 신생아 건강 기록 앱",
    start_url: "/",
    display: "standalone",
    background_color: "#fff9ef",
    theme_color: "#536f5c",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
