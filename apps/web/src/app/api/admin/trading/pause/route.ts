import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../lib/server/admin-route";
import { brokerPauseFlow } from "../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** { paused, reason }: pause or resume all broker trading. Owner only, with the authenticator code. */
export function POST(request: NextRequest) {
  return adminRoute(request, "trading.global_pause", (user, body) => brokerPauseFlow(user, body), { unavailable: "Broker trading could not be changed.", readBody: true, stepUp: true });
}
