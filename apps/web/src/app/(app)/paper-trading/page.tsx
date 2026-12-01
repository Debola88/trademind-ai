import type { Metadata } from "next";
import { PaperTradingRoute } from "@/components/routes/classic-pages";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["paper-trading"] };

export default function PaperTradingPage() {
  return <PaperTradingRoute />;
}
