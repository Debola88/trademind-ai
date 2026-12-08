import type { Metadata } from "next";
import { SystemPage } from "@/components/admin/system-page";
import { adminPageRefusal } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "System" };

export default async function AdminSystem() {
  return (await adminPageRefusal("system.view")) ?? <SystemPage />;
}
