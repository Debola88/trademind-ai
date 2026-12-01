import type { Metadata } from "next";
import { MarketAnalysisRoute } from "@/components/routes/classic-pages";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["market-analysis"] };

export default function MarketAnalysisPage() {
  return <MarketAnalysisRoute />;
}
