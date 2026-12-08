import type { NextRequest } from "next/server";
import { adminRoute } from "../../../../lib/server/admin-route";
import { feedbackActionFlow, feedbackFlow } from "../../../../lib/server/admin-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?status=open|done|all */
export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  return adminRoute(request, "users.view", () => feedbackFlow(query), { unavailable: "The inbox could not be loaded." });
}

/** { id, done }: mark a message handled or reopen it (support actions). */
export function POST(request: NextRequest) {
  return adminRoute(request, "users.view", (user, body) => feedbackActionFlow(user, body), { unavailable: "Not saved.", readBody: true });
}
