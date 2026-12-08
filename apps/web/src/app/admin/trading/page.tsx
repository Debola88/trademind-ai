import type { Metadata } from "next";
import { Suspense } from "react";
import { can } from "@trademind/shared/permissions";
import { TradingPage } from "@/components/admin/trading-page";
import { adminPageRefusal, adminPageUser } from "@/lib/server/admin-page";

export const metadata: Metadata = { title: "Trading" };

export default async function AdminTrading() {
  const refusal = await adminPageRefusal("trading.view");
  if (refusal) return refusal;
  const user = await adminPageUser();
  return <Suspense><TradingPage canPause={can(user, "trading.pause")} canGlobalPause={can(user, "trading.global_pause")} /></Suspense>;
}
