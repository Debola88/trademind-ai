import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { listBrokerAccountsFlow } from "../../../../lib/server/broker-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 30;

/** Checks broker details and lists the accounts they can trade; nothing is stored. */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => listBrokerAccountsFlow(user, body), { unavailable: "The broker could not be checked.", readBody: true });
}
