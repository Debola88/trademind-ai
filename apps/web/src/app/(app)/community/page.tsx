import type { Metadata } from "next";
import { CommunityPage } from "@/components/community/community-page";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["community"] };

export default function CommunityRoute() {
  return <CommunityPage />;
}
