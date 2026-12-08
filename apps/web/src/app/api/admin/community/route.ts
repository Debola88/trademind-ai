import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { communityActionFlow, communityAdminFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reports, moderation log, restricted traders, channels and activity. */
export function GET(request: NextRequest) {
  return adminRoute(request, "community.view", () => communityAdminFlow(), { unavailable: "The community could not be loaded." });
}

/** Lift a mute or ban, or manage channels; each action checks its own permission. */
export function POST(request: NextRequest) {
  return adminRoute(request, "community.view", (user, body) => communityActionFlow(user, body), { unavailable: "That could not be done.", readBody: true });
}
