import type { NextRequest } from "next/server";
import { userRoute } from "../../../../lib/server/route";
import { usernameCheckFlow } from "../../../../lib/server/community-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?name= : whether that username can be used, checked while the user types. */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return userRoute(request, (user) => usernameCheckFlow(user, query), { unavailable: "The username could not be checked right now." });
}
