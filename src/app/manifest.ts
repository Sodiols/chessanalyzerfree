import type { MetadataRoute } from "next";
import { site } from "@/config/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: site.name,
    short_name: site.name,
    description: site.description,
    start_url: "/",
    display: "standalone",
    background_color: "#15181a",
    theme_color: "#15181a",
    icons: [192, 512].flatMap((size) => (["any", "maskable"] as const).map((purpose) => ({ src: `/brand/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose }))),
  };
}
