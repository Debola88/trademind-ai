import type { Metadata } from "next";
import { AuditLog } from "@/components/admin/audit-log";
import { adminPageRefusal } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Audit log", robots: { index: false, follow: false } };

export default async function AuditLogPage() {
  return (await adminPageRefusal("audit.view")) ?? <AuditLog />;
}
