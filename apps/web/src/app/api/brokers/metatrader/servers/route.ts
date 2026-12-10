import type { NextRequest } from "next/server";
import { userRoute } from "../../../../../lib/server/route";
import { metaTraderServersFlow } from "../../../../../lib/server/broker-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?platform=mt5&query=exness: MetaTrader server names matching what the trader typed. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => metaTraderServersFlow(user, request.nextUrl.searchParams), { unavailable: "Server names could not be loaded." });
}
