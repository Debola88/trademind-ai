import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { leaveFlow } from "../../../../lib/server/team-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The signed-in person leaves the team they are a member of. */
export function POST(request: NextRequest) {
  return userRoute(request, (user) => leaveFlow(user), { unavailable: "You could not leave the team." });
}
