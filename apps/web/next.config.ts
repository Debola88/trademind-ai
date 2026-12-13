import type { NextConfig } from "next";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const workspaceRoot = path.resolve(__dirname, "../..");

// The env files live at the repo root, but Next only reads them from apps/web.
// Without this the server saw NEXT_PUBLIC_* values (through the API package's
// own loader) while the browser bundle did not: the human check rendered on the
// server only, so pages failed to hydrate and the check never appeared locally.
// Only NEXT_PUBLIC_* values are taken (the browser needs nothing else), .env.local
// before .env, and a value already set (Vercel's settings, a shell override) is
// never replaced.
for (const file of [".env.local", ".env"]) {
  const full = path.join(workspaceRoot, file);
  if (!existsSync(full)) continue;
  for (const line of readFileSync(full, "utf8").split(/\r?\n/)) {
    const match = /^(NEXT_PUBLIC_[A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  }
}

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
const production = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: workspaceRoot,
  turbopack: {
    root: workspaceRoot,
  },
  transpilePackages: ["@trademind/api", "@trademind/shared"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          // Browsers that have seen the site once only ever use HTTPS for it (production only; localhost is plain HTTP).
          // Not includeSubDomains: other subdomains (email link tracking, for example) may not all serve HTTPS.
          ...(production ? [{ key: "Strict-Transport-Security", value: "max-age=63072000" }] : []),
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com${production ? "" : " 'unsafe-eval'"}`,
              // Cloudflare Turnstile, the human check on sign-up and password reset.
              "frame-src https://challenges.cloudflare.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com data:",
              "img-src 'self' data: blob:",
              // Local servers and websockets (hot reload) only while developing.
              `connect-src 'self' https://challenges.cloudflare.com${production ? "" : " http://localhost:3000 http://localhost:3002 ws: wss:"}`,
              "object-src 'none'",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;

export const metadataBase = new URL(siteUrl);