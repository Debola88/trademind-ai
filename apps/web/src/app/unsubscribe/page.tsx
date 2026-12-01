import type { Metadata } from "next";
import UnsubscribePanel from "@/components/auth/unsubscribe-panel";

// The address carries a signed token: keep it out of search results and referrers.
export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function UnsubscribePage() {
  return <UnsubscribePanel />;
}
