import type { Metadata } from "next";
import { StaffPage } from "@/components/admin/staff-page";
import { adminPageRefusal } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Staff" };

export default async function AdminStaff() {
  return (await adminPageRefusal("staff.manage")) ?? <StaffPage />;
}
