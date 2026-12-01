import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { saveBrokerConnectionFlow } from "../../../../lib/server/broker-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 60;

/** Saves the chosen account (credentials encrypted) and resolves its markets. */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => saveBrokerConnectionFlow(user, body), { unavailable: "The connection could not be saved.", readBody: true });
}
