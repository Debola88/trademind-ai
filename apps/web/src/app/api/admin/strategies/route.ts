import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { strategiesFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every saved strategy: ?q, owner, timeframe, gate, minTrades, running, sort, dir, page. */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return adminRoute(request, "strategies.view", () => strategiesFlow(query), { unavailable: "Strategies could not be loaded." });
}
