import type { Metadata } from "next";
import { can } from "@trademind/shared/permissions";
import { CommunityAdminPage } from "@/components/admin/community-admin-page";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Community" };

export default async function AdminCommunity() {
  const refusal = await adminPageRefusal("community.view");
  if (refusal) return refusal;
  const user = await adminPageUser();
  return <CommunityAdminPage canModerate={can(user, "community.moderate")} canChannels={can(user, "community.channels")} />;
}
