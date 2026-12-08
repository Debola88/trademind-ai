import type { Metadata } from "next";
import { Suspense } from "react";
import { StrategiesPage } from "@/components/admin/strategies-page";
import { adminPageRefusal } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Strategies" };

export default async function AdminStrategies() {
  return (await adminPageRefusal("strategies.view")) ?? <Suspense><StrategiesPage /></Suspense>;
}
