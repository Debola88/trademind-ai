import type { Metadata } from "next";
import { ExecutionQualityPage } from "@/components/execution/execution-quality-page";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["execution"] };

export default function ExecutionRoute() {
  return <ExecutionQualityPage />;
}
