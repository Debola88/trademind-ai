import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isStaff, visibleTabs } from "@trademind/shared/permissions";
import { AdminShell } from "@/components/admin/admin-shell";
import { adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: { default: "Admin", template: "%s | Admin" }, robots: { index: false, follow: false } };

/**
 * The admin console. The sidebar lists only the tabs this person was given;
 * each page also checks its own permission on the server.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await adminPageUser();
  if (!user) redirect("/login?next=/admin");
  const tabs = isStaff(user) ? visibleTabs(user).map(({ id, label, path }) => ({ id, label, path })) : [];
  return (
    <AdminShell email={user.email} role={user.role} tabs={tabs}>
      {children}
    </AdminShell>
  );
}
