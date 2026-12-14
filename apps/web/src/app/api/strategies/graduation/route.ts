import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { graduationFlow } from "../../../../lib/server/strategies-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?strategy=<id>: where the strategy's current rules stand on the way to live trading. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => graduationFlow(user, request.nextUrl.searchParams.get("strategy")), { unavailable: "Its progress could not be loaded." });
}
