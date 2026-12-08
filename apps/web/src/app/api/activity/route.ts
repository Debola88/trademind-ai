import type { NextRequest } from "next/server";
import { touchPresence } from "@trademind/api/lib/community/store";
import { userRoute } from "../../../lib/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The heartbeat an open app sends about once a minute: updates "last seen"
 * and marks today as a day the user was active. Not behaviour tracking.
 */
export function POST(request: NextRequest) {
  return userRoute(request, async (user) => {
    await touchPresence(user.id);
    return { status: 200, body: { success: true } };
  }, { unavailable: "Activity could not be recorded." });
}
