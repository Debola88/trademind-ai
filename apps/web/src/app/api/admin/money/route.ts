import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { moneyFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Money per currency: MRR, revenue, churn, renewals, cohorts. */
export function GET(request: NextRequest) {
  return adminRoute(request, "money.view", () => moneyFlow(), { unavailable: "The money figures could not be loaded." });
}
