import type { Metadata } from "next";
import { SignalsRoute } from "@/components/routes/classic-pages";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["ai-signals"] };

export default function SignalsPage() {
  return <SignalsRoute />;
}
