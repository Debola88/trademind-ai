import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { staffActionFlow, staffFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Everyone with access to the console, and what each can open. Owner only. */
export function GET(request: NextRequest) {
  return adminRoute(request, "staff.manage", () => staffFlow(), { unavailable: "Staff could not be loaded." });
}

/** Give or change someone's access, or remove it. Owner only, with the authenticator code confirmed. */
export function POST(request: NextRequest) {
  return adminRoute(request, "staff.manage", (user, body) => staffActionFlow(user, body), { unavailable: "Access could not be changed.", readBody: true, stepUp: true });
}
