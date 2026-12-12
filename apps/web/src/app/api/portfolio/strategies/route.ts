import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { portfolioStrategiesFlow } from "../../../../lib/server/portfolio-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Each saved strategy's latest finished test with its trades, for Portfolio Lab (Pro). */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => portfolioStrategiesFlow(user), { unavailable: "Your tested strategies could not be loaded." });
}
