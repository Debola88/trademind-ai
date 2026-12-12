import type { Metadata } from "next";
import { PortfolioLabPage } from "@/components/portfolio/portfolio-lab-page";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["portfolio-lab"] };

export default function PortfolioLabRoute() {
  return <PortfolioLabPage />;
}
