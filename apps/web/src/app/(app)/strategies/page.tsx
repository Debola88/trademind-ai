import type { Metadata } from "next";
import { StrategiesPage } from "@/components/strategies/strategies-page";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["strategies"] };

export default function StrategiesRoute() {
  return <StrategiesPage />;
}
