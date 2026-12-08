import type { Metadata } from "next";
import { can } from "@trademind/shared/permissions";
import { UserDetailPage } from "@/components/admin/user-detail-page";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "User" };

export default async function AdminUser({ params }: { params: Promise<{ id: string }> }) {
  const refusal = await adminPageRefusal("users.view");
  if (refusal) return refusal;
  const { id } = await params;
  const user = await adminPageUser();
  return (
    <UserDetailPage
      id={id}
      can={{ plans: can(user, "users.plans"), support: can(user, "users.support"), disable: can(user, "users.disable"), strategies: can(user, "strategies.view"), remove: can(user, "users.delete"), moderate: can(user, "community.moderate") }}
    />
  );
}
