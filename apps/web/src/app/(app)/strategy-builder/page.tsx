import type { Metadata } from "next";
import { StrategyBuilderRoute } from "@/components/routes/classic-pages";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["strategy-builder"] };

export default function StrategyBuilderPage() {
  return <StrategyBuilderRoute />;
}
