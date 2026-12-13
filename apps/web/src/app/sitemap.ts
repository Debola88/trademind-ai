import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ?? "http://localhost:3000";
  return ["/", "/pricing", "/terms", "/privacy", "/status"].map((path) => ({ url: `${base}${path}` }));
}
