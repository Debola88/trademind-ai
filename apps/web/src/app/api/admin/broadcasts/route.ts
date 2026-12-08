import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { adminBroadcastHistoryFlow } from "../../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The latest broadcasts and how delivery went. */
export function GET(request: NextRequest) {
  return adminRoute(request, "comms.view", () => adminBroadcastHistoryFlow(), { unavailable: "Broadcast history could not be loaded." });
}
