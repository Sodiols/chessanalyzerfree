import type { MetadataRoute } from "next";
import { publicEnv } from "@/config/env";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = publicEnv.siteUrl ?? "http://localhost:3000";
  return ["", "/analyzer", "/studio", "/training", "/dashboard", "/openings", "/reports", "/method", "/privacy", "/licenses"].map((path) => ({ url: `${base}${path}` }));
}
