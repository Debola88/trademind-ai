import type { Metadata } from "next";
import { SettingsAdminPage } from "@/components/admin/settings-page";
import { adminPageRefusal } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettings() {
  return (await adminPageRefusal("settings.edit")) ?? <SettingsAdminPage />;
}
