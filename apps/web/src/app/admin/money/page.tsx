import type { Metadata } from "next";
import { Suspense } from "react";
import { can } from "@trademind/shared/permissions";
import { MoneyPage } from "@/components/admin/money-page";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Money" };

export default async function AdminMoney() {
  const refusal = await adminPageRefusal("money.view");
  if (refusal) return refusal;
  return <Suspense><MoneyPage canExport={can(await adminPageUser(), "money.export")} /></Suspense>;
}
