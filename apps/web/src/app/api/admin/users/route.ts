import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { createAccountFlow, usersFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The users table: ?q, sort, dir, plan, status, role, page. */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return adminRoute(request, "users.view", () => usersFlow(query), { unavailable: "Users could not be loaded." });
}

/** Opens an account for someone and emails them a link to choose a password. */
export function POST(request: NextRequest) {
  return adminRoute(request, "users.create", (user, body) => createAccountFlow(user, body), { unavailable: "The account could not be created.", readBody: true });
}
