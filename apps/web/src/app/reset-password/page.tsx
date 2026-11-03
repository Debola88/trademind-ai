import type { Metadata } from "next";
import ResetPasswordForm from "@/components/auth/reset-password-form";

// The address carries a one-time secret: keep it out of search results and referrers.
export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}
