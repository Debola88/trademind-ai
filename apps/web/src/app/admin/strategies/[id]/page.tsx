import type { Metadata } from "next";
import { can } from "@trademind/shared/permissions";
import { StrategyDetailPage } from "@/components/admin/strategy-detail-page";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Strategy" };

export default async function AdminStrategy({ params }: { params: Promise<{ id: string }> }) {
  const refusal = await adminPageRefusal("strategies.view");
  if (refusal) return refusal;
  const { id } = await params;
  return <StrategyDetailPage id={id} canCopy={can(await adminPageUser(), "strategies.copy")} />;
}
