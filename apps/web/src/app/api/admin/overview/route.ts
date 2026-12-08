import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { overviewFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  return adminRoute(request, "overview.view", () => overviewFlow(), { unavailable: "The overview could not be loaded." });
}
