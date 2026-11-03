import type { Metadata } from "next";
import ReactivatePanel from "@/components/auth/reactivate-panel";

// The address carries a one-time secret: keep it out of search results and referrers.
export const metadata: Metadata = {
  title: "Reactivate your account",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ReactivatePage() {
  return <ReactivatePanel />;
}
