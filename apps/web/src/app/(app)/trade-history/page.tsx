import type { Metadata } from "next";
import { TradeHistoryRoute } from "@/components/routes/classic-pages";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["trade-history"] };

export default function TradeHistoryPage() {
  return <TradeHistoryRoute />;
}
