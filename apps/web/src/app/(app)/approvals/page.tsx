import type { Metadata } from "next";
import { ApprovalsPage } from "@/components/trading/approvals-page";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["approvals"] };

export default function ApprovalsRoute() {
  return <ApprovalsPage />;
}
