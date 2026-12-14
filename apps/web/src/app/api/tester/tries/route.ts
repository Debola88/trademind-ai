import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { triesFlow } from "../../../../lib/server/tries-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?strategy=<id>: how many variations of the strategy have been tested. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => triesFlow(user, request.nextUrl.searchParams.get("strategy")), { unavailable: "The number of tries could not be loaded." });
}
