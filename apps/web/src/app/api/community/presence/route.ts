import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { presenceFlow } from "../../../../lib/server/community-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The heartbeat an open app sends, so the user's connections see them online. */
export function POST(request: NextRequest) {
  return userRoute(request, (user) => presenceFlow(user), { unavailable: "Presence could not be recorded." });
}
