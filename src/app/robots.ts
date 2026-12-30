import type { MetadataRoute } from "next";
import { publicEnv } from "@/config/env";

export default function robots(): MetadataRoute.Robots {
  return {
    // /shared is left crawlable on purpose: search engines must be able to read its noindex rule.
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", "/settings", "/reports/view", "/training/retry"] },
    ...(publicEnv.siteUrl && { sitemap: `${publicEnv.siteUrl}/sitemap.xml` }),
  };
}
