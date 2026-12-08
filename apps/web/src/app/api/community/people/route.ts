import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { connectionsFlow, peopleActionFlow, searchPeopleFlow } from "../../../../lib/server/community-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Connections and pending requests; with ?search=, traders whose username starts with it. */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  if (query.has("search")) return userRoute(request, (user) => searchPeopleFlow(user, query), { unavailable: "Search is temporarily unavailable." });
  return userRoute(request, (user) => connectionsFlow(user), { unavailable: "Connections are temporarily unavailable." });
}

/** { username, action: "request" | "accept" | "decline" | "remove" | "block" | "unblock" | "message" | "report", reason?, detail? } */
export function POST(request: NextRequest) {
  return userRoute(request, (user, body) => peopleActionFlow(user, body), { unavailable: "That could not be done right now.", readBody: true });
}
