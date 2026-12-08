import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../lib/server/admin-route";
import { paymentsFlow } from "../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The payments ledger: ?currency, status, provider, page. */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return adminRoute(request, "money.view", () => paymentsFlow(query), { unavailable: "Payments could not be loaded." });
}
