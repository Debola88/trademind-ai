import type { Metadata } from "next";
import { TesterPage } from "@/components/pages/tester-page";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["tester"] };

export default function TesterRoute() {
  return <TesterPage />;
}
