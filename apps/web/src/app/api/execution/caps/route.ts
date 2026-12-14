import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { getCapsFlow, saveCapsFlow } from "../../../../lib/server/account-caps-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The caps across all of the user's strategies on each broker account. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => getCapsFlow(user), { unavailable: "Your account limits could not be loaded." });
}

/** { maxDailyLossPercent, maxOpenRiskPercent }, each a percentage or null for no cap. */
export function PUT(request: NextRequest) {
  return userRoute(request, (user, body) => saveCapsFlow(user, body), { unavailable: "Your account limits could not be saved.", readBody: true });
}
