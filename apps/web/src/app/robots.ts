import type { MetadataRoute } from "next";

// Only the public pages are for search engines; everything else needs a sign-in.
export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  return {
    rules: [{ userAgent: "*", allow: ["/", "/pricing", "/terms", "/privacy", "/status"], disallow: ["/api/", "/r/"] }],
    ...(base ? { sitemap: `${base}/sitemap.xml` } : {}),
  };
}
