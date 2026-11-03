import type { Metadata } from "next";
import { Terms } from "@/components/marketing/terms";

export const metadata: Metadata = { title: "Terms of Service" };
// The contact address is read from the environment at request time.
export const dynamic = "force-dynamic";

export default function TermsPage() {
  return <Terms />;
}
