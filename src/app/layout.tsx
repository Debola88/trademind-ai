import type { Metadata, Viewport } from "next";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "TradeMind AI — Forex Intelligence",
    template: "%s | TradeMind AI",
  },
  description: "AI market analytics, human-defined strategies, and simulated forex trading.",
  applicationName: "TradeMind AI",
  keywords: ["forex", "market analysis", "signal engine", "strategy builder", "paper trading"],
  openGraph: {
    title: "TradeMind AI",
    description: "Forex intelligence and strategy decision support for historical market review.",
    url: siteUrl,
    siteName: "TradeMind AI",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "TradeMind AI",
    description: "Forex intelligence and strategy decision support for historical market review.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#07111f",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="bg-[var(--bg)] text-[var(--text)] antialiased">{children}</body>
    </html>
  );
}