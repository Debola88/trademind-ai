import type { Metadata } from "next";
import { Suspense } from "react";
import { can } from "@trademind/shared/permissions";
import { UsersPage } from "@/components/admin/users-page";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Users" };

export default async function AdminUsers() {
  const refusal = await adminPageRefusal("users.view");
  if (refusal) return refusal;
  const user = await adminPageUser();
  return (
    <Suspense>
      <UsersPage canCreate={can(user, "users.create")} canGrantPlans={can(user, "users.plans")} canMakeStaff={can(user, "staff.manage")} />
    </Suspense>
  );
}
