import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import { all } from "@/lib/db";

// Coins are added all the time, so build it per request rather than once at build.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "hourly", priority: 1 },
    { url: `${SITE_URL}/coins`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE_URL}/launch`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${SITE_URL}/protocols`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/board`, changeFrequency: "daily", priority: 0.7 },
    { url: `${SITE_URL}/docs`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/transparency`, changeFrequency: "daily", priority: 0.6 },
    { url: `${SITE_URL}/rewards`, changeFrequency: "monthly", priority: 0.4 },
  ];
  const coins = await all<{ address: string; created_at: number }>("SELECT address, created_at FROM coins ORDER BY created_at DESC LIMIT 45000");
  return [...pages, ...coins.map((c) => ({ url: `${SITE_URL}/coin/${c.address}`, lastModified: new Date(c.created_at * 1000), changeFrequency: "daily" as const, priority: 0.6 }))];
}
