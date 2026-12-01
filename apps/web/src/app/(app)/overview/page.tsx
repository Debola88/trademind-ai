import type { Metadata } from "next";
import { OverviewRoute } from "@/components/routes/classic-pages";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["overview"] };

export default function OverviewPage() {
  return <OverviewRoute />;
}
