import type { Metadata } from "next";
import { NewStrategyPage } from "@/components/nl-strategy/new-strategy-page";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["strategy-new"] };

export default function NewStrategyRoute() {
  return <NewStrategyPage />;
}
