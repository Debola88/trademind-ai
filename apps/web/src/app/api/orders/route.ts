import type { NextRequest } from "next/server";
import { userRoute } from "../../../lib/server/route";
import { ordersFlow } from "../../../lib/server/broker-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 30;

/** ?filter=pending | open | recent */
export function GET(request: NextRequest) {
  const value = request.nextUrl.searchParams.get("filter");
  const filter = value === "pending" || value === "open" ? value : "recent";
  return userRoute(request, (user) => ordersFlow(user, filter), { unavailable: "Orders are temporarily unavailable." });
}
