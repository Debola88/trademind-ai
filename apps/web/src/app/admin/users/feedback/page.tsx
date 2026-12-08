import type { Metadata } from "next";
import { can } from "@trademind/shared/permissions";
import { FeedbackInbox } from "@/components/admin/feedback-inbox";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Help & feedback" };

export default async function AdminFeedback() {
  const refusal = await adminPageRefusal("users.view");
  if (refusal) return refusal;
  const user = await adminPageUser();
  return <FeedbackInbox canHandle={can(user, "users.support")} />;
}
