import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { systemFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Jobs, data freshness, email delivery, AI usage, switches and security signals. */
export function GET(request: NextRequest) {
  return adminRoute(request, "system.view", () => systemFlow(), { unavailable: "System health could not be loaded." });
}
