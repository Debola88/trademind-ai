import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { channelsFlow } from "../../../../lib/server/community-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public channels and the user's direct messages, with unread counts. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => channelsFlow(user), { unavailable: "Channels are temporarily unavailable." });
}
