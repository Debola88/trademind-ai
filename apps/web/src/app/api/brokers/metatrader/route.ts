import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { startMetaTraderFlow } from "../../../../lib/server/broker-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One request may wait up to 50 seconds for MetaApi to sign in to the broker.
export const maxDuration = 60;

/** Adds a trader's MT4/MT5 account (login, password, server) to the site's MetaApi. 202 means retry after a moment. */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => startMetaTraderFlow(user, body), { unavailable: "The MetaTrader account could not be added.", readBody: true });
}
