import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { executionQualityFlow } from "../../../../lib/server/execution-quality-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the user's brokers actually gave: slippage and refused orders (Pro). */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => executionQualityFlow(user), { unavailable: "The execution report could not be loaded." });
}
