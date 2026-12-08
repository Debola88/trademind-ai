import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../../lib/server/admin-route";
import { bulkCreateFlow } from "../../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Creates up to 200 accounts from rows; each row succeeds or fails on its own. */
export function POST(request: NextRequest) {
  return adminRoute(request, "users.create", (user, body) => bulkCreateFlow(user, body), { unavailable: "The accounts could not be created.", readBody: true });
}
