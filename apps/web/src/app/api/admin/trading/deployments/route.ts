import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../lib/server/admin-route";
import { deploymentsFlow } from "../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every user's running strategies: ?q, status, mode, sort, dir, page. */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return adminRoute(request, "trading.view", () => deploymentsFlow(query), { unavailable: "Running strategies could not be loaded." });
}
