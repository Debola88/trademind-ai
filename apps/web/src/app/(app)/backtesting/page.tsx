import type { Metadata } from "next";
import { BacktestingRoute } from "@/components/routes/classic-pages";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["backtesting"] };

export default function BacktestingPage() {
  return <BacktestingRoute />;
}
