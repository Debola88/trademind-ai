import type { Metadata } from "next";
import { SettingsRoute } from "@/components/routes/classic-pages";
import { pageTitle } from "@/components/shell/navigation";

export const metadata: Metadata = { title: pageTitle["settings"] };

export default function SettingsRoutePage() {
  return <SettingsRoute />;
}
