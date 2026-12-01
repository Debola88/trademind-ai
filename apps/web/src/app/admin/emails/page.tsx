import type { Metadata } from "next";
import { EmailAdmin } from "@/components/admin/email-admin";

export const metadata: Metadata = { title: "Email", robots: { index: false, follow: false } };

// Signed-in users reach the page; the admin API refuses everyone but admins.
export default function EmailAdminPage() {
  return <EmailAdmin />;
}
