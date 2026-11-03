import type { Metadata } from "next";
import { Privacy } from "@/components/marketing/privacy";

export const metadata: Metadata = { title: "Privacy Policy" };
// The contact address is read from the environment at request time.
export const dynamic = "force-dynamic";

export default function PrivacyPage() {
  return <Privacy />;
}
