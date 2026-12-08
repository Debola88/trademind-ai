import type { Metadata } from "next";
import { can } from "@trademind/shared/permissions";
import { AdminHeading } from "@/components/admin/admin-shell";
import { AnnouncementsPanel } from "@/components/admin/announcements-panel";
import { BellPanel } from "@/components/admin/bell-panel";
import { BroadcastHistory } from "@/components/admin/broadcast-history";
import { EmailAdmin } from "@/components/admin/email-admin";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Communications", robots: { index: false, follow: false } };

export default async function EmailAdminPage() {
  const refusal = await adminPageRefusal("comms.view");
  if (refusal) return refusal;
  const user = await adminPageUser();
  return (
    <div className="space-y-6">
      <AdminHeading title="Communications" description="The banner across the app, bell notifications, email templates and broadcasts, and the terms notice. Everything sent is recorded in the audit log." />
      <AnnouncementsPanel canSend={can(user, "comms.send")} />
      {can(user, "comms.send") && <BellPanel />}
      <EmailAdmin />
      <BroadcastHistory />
    </div>
  );
}
