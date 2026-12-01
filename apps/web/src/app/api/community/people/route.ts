import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { connectionsFlow, peopleActionFlow } from "../../../../lib/server/community-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Connections and pending requests. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => connectionsFlow(user), { unavailable: "Connections are temporarily unavailable." });
}

/** { username, action: "request" | "accept" | "decline" | "remove" | "block" | "unblock" | "message" } */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => peopleActionFlow(user, body), { unavailable: "That could not be done right now.", readBody: true });
}
