import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { can, visibleTabs } from "@trademind/shared/permissions";
import { OverviewPage } from "@/components/admin/overview-page";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Overview" };

export default async function AdminHome() {
  // Staff without the Overview tab start on the first tab they were given.
  const user = await adminPageUser();
  if (user && !can(user, "overview.view")) {
    const first = visibleTabs(user)[0];
    if (first) redirect(first.path);
  }
  return (await adminPageRefusal("overview.view")) ?? <OverviewPage />;
}
