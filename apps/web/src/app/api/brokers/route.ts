import type { NextRequest } from "next/server";
import { userRoute } from "../../../lib/server/route";
import { brokersOverviewFlow } from "../../../lib/server/broker-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Supported brokers, the user's connections and whether trading is halted. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => brokersOverviewFlow(user), { unavailable: "Broker settings are temporarily unavailable." });
}
