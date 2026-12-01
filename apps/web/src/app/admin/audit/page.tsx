import type { Metadata } from "next";
import { AuditLog } from "@/components/admin/audit-log";

export const metadata: Metadata = { title: "Admin audit log", robots: { index: false, follow: false } };

// Signed-in users reach the page; the admin API refuses everyone but admins with two-step sign-in.
export default function AuditLogPage() {
  return <AuditLog />;
}
