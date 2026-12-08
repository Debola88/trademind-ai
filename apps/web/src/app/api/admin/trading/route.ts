import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { tradingHealthFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Orders, slippage, broken connections, kill switches, skip reasons and the global pause. */
export function GET(request: NextRequest) {
  return adminRoute(request, "trading.view", () => tradingHealthFlow(), { unavailable: "Trading could not be loaded." });
}
