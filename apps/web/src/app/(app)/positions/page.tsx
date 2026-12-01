import type { Metadata } from "next";
import { PositionsPage } from "@/components/trading/positions-page";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["positions"] };

export default function PositionsRoute() {
  return <PositionsPage />;
}
