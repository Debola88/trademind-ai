import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { ownCostsFlow } from "../../../../lib/server/execution-quality-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The slippage the user's own fills show, per market, for tests to use (Pro). */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => ownCostsFlow(user), { unavailable: "Your costs could not be loaded." });
}
