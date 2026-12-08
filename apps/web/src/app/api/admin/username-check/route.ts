import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { adminUsernameCheckFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?name=&for=<user id>: whether a username can be given to that account (or a new one). */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return adminRoute(request, "users.view", () => adminUsernameCheckFlow(query), { unavailable: "The username could not be checked." });
}
