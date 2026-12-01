import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { killSwitchFlow } from "../../../../lib/server/broker-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 60;

/** { action: "halt", confirm: "STOP", closePositions } or { action: "resume" } */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => killSwitchFlow(user, body), { unavailable: "The kill switch could not be applied. Close positions at your broker directly.", readBody: true });
}
