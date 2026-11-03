import type { Metadata } from "next";
import VerifyEmailPanel from "@/components/auth/verify-email-panel";

// The address carries a one-time secret: keep it out of search results and referrers.
export const metadata: Metadata = {
  title: "Confirm your email",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function VerifyEmailPage() {
  return <VerifyEmailPanel />;
}
