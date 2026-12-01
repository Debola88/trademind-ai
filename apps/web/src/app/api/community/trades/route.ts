import type { NextRequest } from "next/server";
import { tradesFlow } from "@/lib/server/community-flows";
import { userRoute } from "@/lib/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The signed-in user's recent trades they could share in a message. */
export function GET(request: NextRequest) {
  return userRoute(request, (user) => tradesFlow(user), { unavailable: "Your trades could not be loaded." });
}
